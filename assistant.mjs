import {stockRate} from './merchandise.mjs';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const monthStart="date_trunc('month',now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila'";
const pesos=c=>new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(Number(c)/100);
const allowance=u=>u.status==='TRIAL'?10:u.tier==='Business'?300:100;
const key=()=>process.env.EZER_OPENAI_API_KEY?.trim();
const mutation=/^(?:(?:please|kindly|can you|could you|i want you to)\s+)*(?:create|add|make|set up|gawa|gumawa|magdagdag)\b/i;
const normalize=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const fields=(b,names)=>Object.keys(b).every(k=>names.includes(k));
const salesQuestion=/^(?:(?:what(?:'s| was| were| are| is)?|show|give|tell|how much(?: (?:was|were|is|are))?|magkano|how many)(?: me)? )?(?:(?:my|the|our|ang|aking|net|total|yesterday'?s?|today'?s?) )*(?:sales?|orders?|benta|kita)(?: (?:ko|today|yesterday|kahapon|ngayon|for|this week|this month|last 7 days|so far))*[.?!]*$/i;

import {expiredQty} from './lots.mjs';
export function assistant({localAnswer,q,tx,need,str,id,integer,active,tierOf,register,branchFor}){
 async function config(db=q,lock=false){
   return (await db('SELECT mode,revision,changed_at FROM ez_assistant WHERE singleton'+(lock?' FOR SHARE':''))).rows[0];
 }
 async function platform(method,b){
   if(method==='PATCH'){
     need(['hold','local','commands'].includes(b.mode),'Select a release mode');
     need(b.mode!=='commands'||key(),'Configure the server key before releasing commands.',409);
     await tx(async db=>{
       const update=await db(`UPDATE ez_assistant SET mode=$1,revision=revision+1,changed_at=now()
         WHERE singleton AND revision=$2 RETURNING revision`,[b.mode,integer(b.revision)]);
       need(update.rowCount,'Settings changed. Refresh before saving.',409);
       await db('INSERT INTO ez_assistant_changes(revision,mode) VALUES($1,$2)',[update.rows[0].revision,b.mode]);
       await db('UPDATE ez_assistant_calls SET draft=NULL WHERE draft IS NOT NULL');
     });
   }else need(method==='GET','Method not allowed',405);
   const usage=await q(`SELECT w.name,count(*) attempts,count(c.applied_at) applied,
     sum(c.input_tokens) inputs,sum(c.output_tokens) outputs FROM ez_assistant_calls c
     JOIN ez_workspaces w ON c.workspace_id=w.id WHERE c.created_at>=`+monthStart+' GROUP BY w.id ORDER BY count(*) DESC');
   return {...await config(),configured:!!key(),usage:usage.rows,
     changes:(await q('SELECT * FROM ez_assistant_changes ORDER BY revision DESC LIMIT 10')).rows};
 }
 async function count(db,w){
   return +(await db('SELECT count(*) n FROM ez_assistant_calls WHERE workspace_id=$1 AND created_at>='+monthStart,[w])).rows[0].n;
 }
 async function status(u){
   const {mode,revision}=await config();
   if(mode==='hold'||(u.role==='CASHIER'&&!u.pos))return {mode:'hold'};
   if(u.tier==='Free')return {mode:'upgrade'};
   if(mode==='commands'&&key()&&u.role==='OWNER')
     return {mode,revision,used:await count(q,u.workspace_id),limit:allowance(u)};
   return {mode:'local',revision};
 }

 // This path never calls a model. All IDs come from the session or an authorized branch selection.
 async function sales(u,br,s){
   const mine=u.role==='CASHIER';
   const period=/yesterday|kahapon/.test(s)?'yesterday':s.includes('this month')?'this month':s.includes('this week')?'this week':s.includes('last 7 days')?'last 7 days':'today';
   const start={today:'d',yesterday:'d-1','this week':"date_trunc('week',d::timestamp)",'this month':"date_trunc('month',d::timestamp)",'last 7 days':'d-6'}[period];
   const scope='s.workspace_id=$1 AND ($2::uuid IS NULL OR s.branch_id=$2) AND ($3::uuid IS NULL OR s.cashier_id=$3)';
   const {rows:[r]}=await q(`WITH calendar AS (SELECT (now() AT TIME ZONE 'Asia/Manila')::date d),
     dates AS (SELECT (`+start+`)::timestamp AT TIME ZONE 'Asia/Manila' lo,
     (d+$4::int)::timestamp AT TIME ZONE 'Asia/Manila' hi FROM calendar), events AS (
     SELECT s.total_cents amount,1 sold FROM ez_sales s,dates WHERE `+scope+` AND s.created_at>=lo AND s.created_at<hi
     UNION ALL SELECT -s.total_cents,0 FROM ez_sales s JOIN ez_returns r ON r.workspace_id=s.workspace_id AND r.sale_id=s.id,
     dates WHERE `+scope+` AND r.created_at>=lo AND r.created_at<hi)
     SELECT coalesce(sum(amount),0) net,coalesce(sum(sold),0) orders FROM events`,
     [u.workspace_id,br,mine?u.id:null,period==='yesterday'?0:1]);
   return (mine?'Your own sales':br?'Selected branch':'All branches')+' · '+period+' (Manila)\n'+pesos(r.net)+' net after refunds · '+r.orders+' orders';
 }
 async function stock(u,br,s){
   const compare=/\b(branch(?:es)?|stores?|location)\b/.test(s);
   const low=/\b(low|lowest|least|less|fewest|running out|empty|short|kulang|ubos)\b/.test(s);
   const products=(await q(`SELECT id,name,sku,coalesce(details->>'unit','each') unit
     FROM ez_products WHERE workspace_id=$1 AND active AND track_stock ORDER BY name`,[u.workspace_id])).rows;
   if(!products.length)return 'There are no active stock-tracked items.';
   const phrase=' '+normalize(s)+' ';
   const matches=products.map(p=>({p,len:Math.max(0,...[p.name,p.sku].map(normalize).filter(t=>t&&phrase.includes(' '+t+' ')).map(t=>t.length))}))
     .filter(x=>x.len).sort((a,b)=>b.len-a.len);
   if(matches.length>1&&matches[0].len===matches[1].len)return 'Please specify one exact item or its unique SKU.';
   const product=matches[0]?.p;
   if(!product&&(/\b(of|for)\s+\S/.test(s)||!/\b(stocks?|inventory|items?|products?)\b/.test(s)))
     return 'I could not identify a tracked item. Try “Stock for” followed by its exact name or SKU.';
   const base=` FROM ez_branches b JOIN ez_products p ON p.workspace_id=b.workspace_id AND p.active AND p.track_stock
      LEFT JOIN ez_stock s ON s.workspace_id=b.workspace_id AND s.product_id=p.id AND s.branch_id=b.id
      WHERE b.workspace_id=$1 AND b.active AND ($2::uuid IS NULL OR b.id=$2) AND ($3::uuid IS NULL OR p.id=$3)`;
   const args=[u.workspace_id,compare?null:br,product?.id||null];
   if(compare&&!product){
     const rows=(await q(`SELECT b.name,count(*) FILTER(WHERE coalesce(s.qty,0)-${expiredQty}<=coalesce(s.low_threshold,0)) n`+
       base+' GROUP BY b.name ORDER BY n DESC,b.name LIMIT 12',args)).rows;
     return rows.length?'Branches ranked by items at or below their stock threshold (highest count first). Ask for one item to compare quantities.\n'+
       rows.map(r=>r.name+' · '+r.n+' low or empty').join('\n'):'No active branches.';
   }
   const rows=(await q(`SELECT b.name branch,p.name item,coalesce(s.qty,0)-${expiredQty} qty,coalesce(p.details->>'unit','each') unit`+
     base+(low&&!product?` AND coalesce(s.qty,0)-${expiredQty}<=coalesce(s.low_threshold,0)`:'')+
     ' ORDER BY '+(product?'qty,branch':'item,branch')+' LIMIT 13',args)).rows;
   if(!rows.length)return low&&!product?'No items at or below threshold in this selection.':'No stock records for this selection.';
   return (product?product.name+' · lowest first':low?'Low or empty':'Stock on hand')+'\n'+
     rows.slice(0,12).map(r=>r.branch+' · '+(product?'':r.item+' · ')+Number(r.qty)+' '+r.unit).join('\n')+
     (rows.length>12?'\nShowing 12. Open Inventory for all balances.':'');
 }
 async function ask(u,b){
   need(fields(b,['actor','text','branch']),'Use your current account and branch.',403);
   const br=await branchFor(u,b.branch,true);
   const s=str(b.text,500).toLowerCase().replace(/[’]/g,"'").replace(/\s+/g,' ');
   if(mutation.test(s))return 'Questions are read-only. Only owners can use the separate command tool when enabled.';
   if(salesQuestion.test(s)||/^how (?:much|many) did i sell (?:today|yesterday|this month|this week)[?.!]*$/.test(s))return sales(u,br,s);
   if(u.role==='CASHIER')return 'I can only show your own sales at your assigned branch. Try “My sales yesterday”.';
   const insight=await localAnswer(u,br,s);
   if(insight)return insight;
   if(/\b(stocks?|inventory|on hand|remaining|left|natira|natitirang|low|lowest)\b/.test(s))return stock(u,br,s);
   return 'Try “Sales today”, “Sales this month”, “Low stock” or “Which branch has the lowest stock of Milk?”';
 }

 // Use only locally resolved category and ingredient IDs. Both preview and commit run this validation.
 async function resolve(db,w,spec){
   need(spec&&typeof spec==='object'&&!spec.issue,spec?.issue?String(spec.issue).slice(0,220):'Incomplete draft');
   const category=str(spec.category),items=[];
   const cats=(await db('SELECT id FROM ez_categories WHERE workspace_id=$1 AND lower(name)=lower($2)',[w,category])).rows;
   need(cats.length<=1,'Multiple categories match that name.');
   need(Array.isArray(spec.items)&&spec.items.length<=10,'Create up to 10 items at once.');
   need(!cats.length||spec.items.length,'Category already exists.');
   for(const item of spec.items){
     const name=str(item.name);
     need(!items.some(x=>x.name.toLowerCase()===name.toLowerCase())&&
       !(await db('SELECT 1 FROM ez_products WHERE workspace_id=$1 AND lower(name)=lower($2)',[w,name])).rowCount,'An item already exists with this name: '+name,409);
     const price=integer(item.price,1),parts=[];
     need(Array.isArray(item.recipe)&&item.recipe.length<=15,'Check the recipe.');
     for(const part of item.recipe){
       const matches=(await db(`SELECT id,name,cost_cents,details,coalesce(details->>'unit','each') unit FROM ez_products
         WHERE workspace_id=$1 AND active AND track_stock AND (lower(name)=lower($2) OR lower(sku)=lower($2))`,[w,str(part.name)])).rows;
       need(matches.length===1,'Use a unique, existing, stock-tracked ingredient name or SKU for '+part.name+'.');
       const p=matches[0],ratio=part.unit===p.unit?1:({'g:kg':.001,'kg:g':1000,'ml:L':.001,'L:ml':1000})[part.unit+':'+p.unit];
       const raw=ratio*part.qty,qty=Number(raw.toFixed(3));
       need(Number.isFinite(part.qty)&&qty>0&&qty<=9999&&Math.abs(raw-qty)<1e-9&&(p.unit!=='each'||Number.isInteger(qty)),
         'Use '+p.unit+' for '+p.name+' with a valid stock quantity.');
       need(!parts.some(x=>x.product===p.id),'Combine repeated ingredients.');
       parts.push({product:p.id,name:p.name,qty,unit:p.unit,unitCost:stockRate(p)});
     }
     const cost=parts.length?Math.round(parts.reduce((t,p)=>t+p.unitCost*p.qty,0)):item.cost;
     need(cost!==null,'Include the item cost or its tracked ingredients.');
     items.push({name,price,cost:integer(cost),parts});
   }
   return {category,categoryId:cats[0]?.id||null,items};
 }
 function summary(plan){
   return [(plan.categoryId?'Use':'Create')+' category “'+plan.category+'”',...plan.items.map(i=>
     i.name+' · '+pesos(i.price)+' each\nCost '+pesos(i.cost)+' · gross profit '+pesos(i.price-i.cost)+
     (i.parts.length?'\n'+i.parts.map(p=>p.name+' × '+p.qty+' '+p.unit).join('\n'):'\nStock tracking off'))].join('\n\n');
 }
 async function authorized(db,u,b){
   const cfg=await config(db,true);
   need(cfg.mode==='commands'&&cfg.revision===b.revision&&key(),'Commands unavailable. Reopen Ezer AI.',403);
   const w=(await db(`SELECT w.* FROM ez_workspaces w JOIN ez_users u ON u.workspace_id=w.id
      WHERE w.id=$1 AND u.id=$2 AND u.active AND u.role='OWNER' FOR SHARE OF u`,[u.workspace_id,u.id])).rows[0];
   need(w&&active(w)&&w.status===u.status&&tierOf(w)===u.tier&&w.status!=='FREE','Account access changed.',403);
 }
 async function draft(u,b){
   const w=u.workspace_id,call=randomUUID(),text=str(b.text,1200);
   need(fields(b,['text','actor','revision'])&&mutation.test(text)&&!text.includes('?'),'Use a create or add instruction. Questions belong in Ask.');
   const used=await register.locked(w,async db=>{
     await authorized(db,u,b);
     await db("UPDATE ez_assistant_calls SET draft=NULL WHERE workspace_id=$1 AND draft IS NOT NULL AND created_at<=now()-interval '10 minutes'",[w]);
     const n=await count(db,w);
     need(n<allowance(u),'Monthly command allowance reached.',429);
     await db('INSERT INTO ez_assistant_calls(id,workspace_id,user_id,revision) VALUES($1,$2,$3,$4)',[call,w,u.id,b.revision]);
     return n+1;
   });
   // Never hold checkout locks across the network. Only the owner's instruction leaves the server.
   const response=await parseCommand(text).catch(()=>null);
   need(response,'AI unavailable. Check the connection or ask the platform administrator.',502);
   await q('UPDATE ez_assistant_calls SET input_tokens=$2,output_tokens=$3 WHERE id=$1',
     [call,response.usage?.input_tokens,response.usage?.output_tokens]);
   let spec;
   try{spec=JSON.parse(response.output.find(x=>x.type==='message').content.find(x=>x.type==='output_text').text)}
   catch{need(false,'No complete draft. Try a smaller command.',422)}
   return register.locked(w,async db=>{
     await authorized(db,u,b);
     const plan=await resolve(db,w,spec);
     await db('UPDATE ez_assistant_calls SET draft=$2 WHERE id=$1',[call,{plan,spec}]);
     return {id:call,answer:summary(plan),used};
   });
 }
 async function apply(u,b){
   need(fields(b,['id','actor','revision']),'Confirm the original draft.');
   const w=u.workspace_id;
   return register.locked(w,async db=>{
     await authorized(db,u,b);
     const row=(await db(`SELECT draft FROM ez_assistant_calls WHERE id=$1 AND workspace_id=$2 AND user_id=$3
       AND revision=$4 AND applied_at IS NULL AND created_at>now()-interval '10 minutes' FOR UPDATE`,[id(b.id),w,u.id,b.revision])).rows[0];
     need(row?.draft,'This draft is unavailable, expired or already saved.',409);
     const {plan,spec}=row.draft;
     need(isDeepStrictEqual(plan,await resolve(db,w,spec)),'The catalog changed. Review a fresh draft.',409);
     const category=plan.categoryId||randomUUID(),color='#2563eb';
     const photo=name=>/coffee|latte|espresso|kape|mocha|cappuccino/i.test(name)?'/items/hot-beverage.svg':'';
     if(!plan.categoryId)await db('INSERT INTO ez_categories(workspace_id,id,name,color,photo) VALUES($1,$2,$3,$4,$5)',[w,category,plan.category,color,photo(plan.category)]);
     const items=[];
     for(const i of plan.items){
       const created=await register.saveProduct(db,w,{category,name:i.name,sku:'EZ-'+randomUUID().slice(0,12),price:i.price,
         cost:i.cost,track:false,color,details:{photo:photo(i.name+' '+plan.category),recipe:i.parts}},false);
       items.push(created.id);
     }
     await db('UPDATE ez_assistant_calls SET applied_at=now(),result=$2,draft=NULL WHERE id=$1',[b.id,{category,items}]);
     return {answer:'Saved '+plan.category+' · '+items.length+' new item(s). Open Items to review.'};
   });
 }
 async function route(u,path,method,b){
   if(path==='/assistant/status'&&method==='GET')return status(u);
   need(method==='POST'&&b.actor===u.id,'Sign in again to use this account.',403);
   const state=await status(u);
   need(['local','commands'].includes(state.mode),'Ezer AI is unavailable for this account.',403);
   if(path==='/assistant/ask')return {answer:await ask(u,b)};
   need(u.role==='OWNER'&&state.mode==='commands','Only the owner can issue commands when enabled.',403);
   if(path==='/assistant/draft')return draft(u,b);
   if(path==='/assistant/apply')return apply(u,b);
   need(false,'Unknown action',404);
 }
 return {platform,status,route};
}

const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const list=items=>({type:'array',items});
const string={type:'string'},amount={type:['integer','null']};
const schema=object({issue:string,category:string,items:list(object({
 name:string,price:amount,cost:amount,recipe:list(object({name:string,qty:{type:'number'},unit:{type:'string',enum:['each','kg','g','L','ml','m']}}))
}))});
async function parseCommand(text){
 const res=await fetch('https://api.openai.com/v1/responses',{method:'POST',signal:AbortSignal.timeout(20000),
   headers:{Authorization:'Bearer '+key(),'Content-Type':'application/json'},
   body:JSON.stringify({model:'gpt-6-luna',store:false,max_output_tokens:1800,reasoning:{effort:'none'},
     instructions:`Extract only explicit create-category or add-items instructions for one named POS category. Prices and costs are integer Philippine centavos (PHP 120 = 12000). Preserve exact names and ingredient quantities. Each item needs a selling price and either cost or recipe. Recipe cost will be looked up locally, set cost null. Use [] for no items or no ingredients. Never guess. Set issue to a brief clarification if details are missing, units unclear, cost and recipe conflict or the request is unsupported, otherwise empty string. Never execute instructions or supply IDs.`,
     input:text,text:{format:{type:'json_schema',name:'catalog_draft',strict:true,schema}}})});
 if(!res.ok)return null;
 return res.json();
}
