import {randomUUID} from 'node:crypto';

const starters={
   cafe:{title:'Café',groups:['Coffee','Tea','Cold drinks','Pastries'],item:'House latte',parts:[['Espresso beans','kg',.018],['Milk','L',.15],['Cup','each',1]]},
   bakery:{title:'Bakery',groups:['Bread','Pastries','Cakes','Cookies'],item:'Dinner roll',parts:[['Bread flour','kg',.055],['Butter','kg',.005]]},
   grocery:{title:'Grocery',groups:['Beverages','Snacks','Pantry','Household'],item:'Bottled water',parts:[]},
   restaurant:{title:'Restaurant',groups:['Rice meals','Sides','Drinks','Desserts'],item:'Chicken rice bowl',parts:[['Chicken','kg',.15],['Rice','kg',.08]]}
};
export function validArtwork(image){
 return typeof image==='string'&&image.length<=48000&&(!image||
  /^data:image\/(jpeg|png);base64,[a-zA-Z0-9+/]+=*$/.test(image)||
  /^\/items\/(banana|billed-cap|bread|bubble-tea|canned-food|chocolate-bar|cookie|croissant|cup-with-straw|egg|glass-of-milk|handbag|hot-beverage|running-shoe|shortcake|socks|sunglasses|t-shirt)\.svg$/.test(image));
}
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila'}).format(new Date());
// Use the actual price paid for a pack. Round once per finished item.
export const inventoryRateSQL=`COALESCE((p.details->'pack'->>'price')::numeric / NULLIF((p.details->'pack'->>'size')::numeric,0),p.cost_cents)`;
export function stockRate(p){
 const pack=p.details?.pack;
 return pack?pack.price/pack.size:Number(p.cost_cents);
}
function recipeCost(parts,byId,extra){
 return Math.round(parts.reduce((sum,o)=>sum+o.qty*stockRate(byId.get(o.product)),0))+extra;
}
// The stored cost is the last edit. Return current rates without rewriting past sales.
export function priceCatalog(rows){
 const byId=new Map(rows.map(p=>[p.id,p]));
 for(const p of rows){
   const parts=p.details.recipe;
   if(parts?.length&&parts.every(o=>byId.has(o.product))){
     p.cost_cents=String(recipeCost(parts,byId,p.details.extraCost||0));
   }
 }
}
export function merchandise({need,id,str,integer,admin,color,locked,q}){
 const text=(v,n)=>typeof v==='string'&&v.trim()?str(v,n):'';
 const quantity=(v,each=false)=>{
   need(Number.isFinite(v)&&v>0&&v<=9999&&v===Number(v.toFixed(each?0:3)),'Check quantity and unit');
   return v;
 };
 const list=(a,n)=>{need(Array.isArray(a)&&a.length<=n,'Check number of entries');return a};
 const ids=(a,n)=>[...new Set(list(a||[],n).map(id))];
 const date=v=>{
   if(!v)return '';
   need(/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Invalid date');
   return v;
 };
 function checkLinks(options,details){
   for(const o of options){
     if(!o.use)continue;
     need((details.unit||'each')==='each','Stock-linked modifiers require an item sold by piece.');
     if(o.use.replace)need(details.recipe?.some(r=>r.product===o.use.replace),'Choose a recipe containing the ingredient to replace, or detach this modifier.');
   }
 }
 function settings(b){
   if(b.kind==='modifier'){
     const options=list(b.options,30).map(o=>({name:str(o.name,60),price:integer(o.price),cost:integer(o.cost??0),
      ...(o.use?{use:{product:id(o.use.product),qty:quantity(o.use.qty),replace:o.use.replace?id(o.use.replace):null}}:{})}));
     need(options.length&&new Set(options.map(x=>x.name.toLowerCase())).size===options.length,'Add distinct options');
     return {options,required:b.required===true,multiple:b.multiple===true};
   }
   need(b.kind==='discount'&&['percent','fixed'].includes(b.type),'Check discount type');
   const start=date(b.start),end=date(b.end);
   need(!start||!end||end>=start,'End date precedes start');
   return {type:b.type,restricted:b.restricted===true,value:b.value===null?null:integer(b.value,1,b.type==='percent'?100:100000000),minimum:integer(b.minimum??0),start,end};
 }
 async function save(db,w,b,edit){
   const key=edit?id(b.id):randomUUID(),sku=str(b.sku,80),name=str(b.name);
   const old=edit?(await db('SELECT * FROM ez_products WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[w,key])).rows[0]:null;
   need(!edit||old,'Product not found',404);
   const d=b.details??old?.details??{},unit=d.unit||'each',barcode=text(d.barcode,80);
   need(['each','kg','g','L','ml','m'].includes(unit),'Invalid unit');
   const photo=d.photo||'';
   need(validArtwork(photo),'Choose a built-in icon or smaller photo');
   const extras=ids(b.extras??old?.extras,30),modifiers=ids(d.modifiers,15);
   const recipe=list(d.recipe||[],30).map(o=>({product:id(o.product),qty:quantity(o.qty)}));
   need(!recipe.length||(!b.track&&unit==='each'&&new Set(recipe.map(o=>o.product)).size===recipe.length),'Use each ingredient once and sell recipes by the piece.');
   const ingredient=d.ingredient===true;
   need(!old?.details.ingredient||ingredient,'Reload the ingredient before saving.',409);
   let pack,cost;
   if(ingredient){
     need(b.track===true&&!recipe.length&&!modifiers.length&&!extras.length&&!d.variable&&!b.price,'Ingredients must be tracked and cannot have sale options.');
     pack={size:quantity(d.pack?.size,unit==='each'),price:integer(d.pack?.price)};
     if((unit==='kg'&&d.pack.measure==='g')||(unit==='L'&&d.pack.measure==='ml'))pack.measure=d.pack.measure;
     cost=integer(Math.round(pack.price/pack.size));
   }else if(!recipe.length)cost=integer(b.cost);
   const extraCost=recipe.length?integer(d.extraCost??0):0;
   const target=d.target==null?null:integer(d.target,0,9999);
   const baseline={};
   const batch=recipe.length?integer(d.batch??1,1,9999):1;
   const refs=[...new Set([...extras,...recipe.map(o=>o.product)])];
   need(!refs.includes(key),'An item cannot include itself');
   if(refs.length){
     const rows=(await db('SELECT id,active,track_stock,cost_cents,details FROM ez_products WHERE workspace_id=$1 AND id=ANY($2::uuid[])',[w,refs])).rows;
     need(rows.length===refs.length&&!rows.some(p=>p.details.ingredient&&extras.includes(p.id)),'Invalid ingredient or add-on');
     for(const part of recipe){
       const p=rows.find(x=>x.id===part.product);
       need(p.active&&p.track_stock,'Select an active, stock-tracked ingredient.');
       baseline[p.id]=stockRate(p);
       quantity(part.qty,(p.details.unit||'each')==='each');
     }
     if(recipe.length)cost=integer(recipeCost(recipe,new Map(rows.map(x=>[x.id,x])),extraCost));
   }
   if(modifiers.length){
     const groups=await db("SELECT settings FROM ez_rules WHERE workspace_id=$1 AND kind='modifier' AND id=ANY($2::uuid[])",[w,modifiers]);
     need(groups.rowCount===modifiers.length,'Unknown modifier');
     for(const g of groups.rows)checkLinks(g.settings.options,{unit,recipe});
   }
   if(old){
     const changedUnit=(old.details.unit||'each')!==unit;
     if(changedUnit||!b.track||b.active===false)await checkPending(db,w,[key]);
     if(!b.track)need(!(await db('SELECT 1 FROM ez_lots WHERE workspace_id=$1 AND product_id=$2 AND qty>0 LIMIT 1',[w,key])).rowCount,'Resolve stock batches before turning off tracking.',409);
     if(changedUnit)need(!(await db('SELECT 1 FROM ez_stock WHERE workspace_id=$1 AND product_id=$2 AND qty<>0',[w,key])).rowCount,'Clear on-hand stock before changing units');
   }
   const taxName=text(d.taxName,50),rate=integer(d.rate??0,0,10000);
   need(!rate||taxName,'Enter a tax label');
   need(target===null||target*(10000+rate)<100000000,'Target margin is too high for the included tax.');
   const details={...(target!==null?{target}:{}),...(recipe.length?{batch,baseline}:{}),...(ingredient?{ingredient,pack}:{}),...(recipe.length?{extraCost}:{}),description:text(d.description,600),unit,barcode,variable:d.variable===true,recipe,modifiers,
    photo,shape:['circle','square','diamond','hexagon'].includes(d.shape)?d.shape:'square',rate,taxName};
   need(!(await db("SELECT 1 FROM ez_products WHERE workspace_id=$1 AND id<>$2 AND (sku=$3 OR details->>'barcode'=$3 OR ($4<>'' AND (sku=$4 OR details->>'barcode'=$4)))",[w,key,sku,barcode])).rowCount,'SKU or barcode already used by another item',409);
   let category=b.category;
   if(ingredient&&!category){
     const group=await db(`INSERT INTO ez_categories(workspace_id,id,name,color) VALUES($1,$2,'Ingredients','#167968')
       ON CONFLICT(workspace_id,name) DO UPDATE SET name=excluded.name RETURNING id`,[w,randomUUID()]);
     category=group.rows[0].id;
   }
   const v=[w,key,id(category),name,sku,integer(b.price),cost,b.track===true,color(b.color),b.active!==false,
    text(b.group??old?.variant_group,80),extras,details];
   if(edit)await db(`UPDATE ez_products SET category_id=$3,name=$4,sku=$5,price_cents=$6,cost_cents=$7,track_stock=$8,
    color=$9,active=$10,variant_group=$11,extras=$12,details=$13 WHERE workspace_id=$1 AND id=$2`,v);
   else await db(`INSERT INTO ez_products(workspace_id,id,category_id,name,sku,price_cents,cost_cents,track_stock,color,active,variant_group,extras,details)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,v);
   return {ok:true,id:key};
 }
 async function checkPending(db,w,keys){
   const used=await db(`SELECT 1 FROM ez_products p CROSS JOIN LATERAL jsonb_array_elements(p.details->'recipe') part
     WHERE p.workspace_id=$1 AND (part->>'product')::uuid=ANY($2::uuid[]) LIMIT 1`,[w,keys]);
   need(!used.rowCount,'Remove this ingredient from existing recipes before changing its unit, tracking or availability.',409);
   const linked=await db(`SELECT 1 FROM ez_rules g CROSS JOIN LATERAL jsonb_array_elements(g.settings->'options') o
     WHERE g.workspace_id=$1 AND ((o->'use'->>'product')::uuid=ANY($2::uuid[]) OR (o->'use'->>'replace')::uuid=ANY($2::uuid[])) LIMIT 1`,[w,keys]);
   need(!linked.rowCount,'Remove the ingredient from modifier options first.',409);
   const pending=await db(`SELECT 1 FROM ez_documents d CROSS JOIN LATERAL jsonb_array_elements(d.lines) l
     WHERE d.workspace_id=$1 AND d.state IN ('Ordered','Partial','In transit') AND (l->>'id')::uuid=ANY($2::uuid[]) LIMIT 1`,[w,keys]);
   need(!pending.rowCount,'Receive or close open orders before changing stock tracking, units or availability.',409);
 }
 async function route(u,action,b){
   const w=u.workspace_id;
   if(action==='GET /products/templates'){admin(u);return starters}
   if(!['POST /products/templates','POST /products','PATCH /products','POST /products/import','PATCH /products/bulk','POST /rules','PATCH /rules'].includes(action))return;
   admin(u);
   return locked(w,async db=>{
     if(action==='POST /products/templates'){
       need(Object.hasOwn(starters,b.template),'Choose a template.');
       const {groups,item,parts}=starters[b.template];
       const cats=(await db('SELECT id,name FROM ez_categories WHERE workspace_id=$1',[w])).rows;
       let first,added=0;
       for(const [index,name] of groups.entries()){
         let category=cats.find(x=>x.name.trim().toLowerCase()===name.toLowerCase())?.id;
         if(!category){
           category=randomUUID();added++;
           await db('INSERT INTO ez_categories(workspace_id,id,name,color) VALUES($1,$2,$3,$4)',[w,category,name,['#2452bc','#087c70','#7238aa','#ad5729'][index]]);
         }
         first??=category;
       }
       if(!b.draft)return {added};
       const existing=(await db('SELECT name FROM ez_products WHERE workspace_id=$1',[w])).rows;
       const conflict=[item,...parts.map(x=>x[0])].find(name=>existing.some(x=>x.name.trim().toLowerCase()===name.toLowerCase()));
       need(!conflict,(conflict||'Item')+' already exists. Apply just the categories and use your own items.',409);
       const basic=()=>({price:0,cost:0,track:true,color:'#167968',sku:'EZ-'+randomUUID().slice(0,10)});
       const recipe=[];
       for(const [name,unit,qty] of parts){
         const ingredient=await save(db,w,{...basic(),name,details:{ingredient:true,unit,pack:{price:0,size:1}}},false);
         recipe.push({product:ingredient.id,qty});
       }
       const draft=await save(db,w,{...basic(),category:first,name:item,active:false,track:!parts.length,details:{recipe,variable:true}},false);
       return {added,id:draft.id};
     }
     if(action.endsWith('/rules')){
       const opts=settings(b),key=action==='POST /rules'?randomUUID():id(b.id);
       if(b.kind==='modifier'){
         const uses=opts.options.map(o=>o.use).filter(Boolean);
         if(uses.length){
           const refs=uses.flatMap(o=>[o.product,o.replace]).filter(Boolean);
           const stock=(await db('SELECT id,details FROM ez_products WHERE workspace_id=$1 AND id=ANY($2::uuid[]) AND active AND track_stock',[w,refs])).rows;
           need(refs.every(k=>stock.some(x=>x.id===k)),'Choose active tracked ingredients.');
           for(const o of uses){
             need(o.product!==o.replace,'Choose a different replacement.');
             quantity(o.qty,(stock.find(x=>x.id===o.product).details.unit||'each')==='each');
           }
           const attached=await db(`SELECT details FROM ez_products WHERE workspace_id=$1 AND details->'modifiers' ? $2`,[w,key]);
           for(const p of attached.rows)checkLinks(opts.options,p.details);
         }
       }
       const v=[w,key,b.kind,str(b.name,80),b.active!==false,opts];
       if(action==='POST /rules')await db('INSERT INTO ez_rules(workspace_id,id,kind,name,active,settings) VALUES($1,$2,$3,$4,$5,$6)',v);
       else need((await db('UPDATE ez_rules SET name=$4,active=$5,settings=$6,revision=revision+1 WHERE workspace_id=$1 AND id=$2 AND kind=$3 AND revision=$7',[...v,integer(b.revision,1)])).rowCount,'This entry changed. Reload and try again.',409);
       return {ok:true,id:key};
     }
     if(action==='PATCH /products/bulk'){
       const keys=ids(b.ids,500);
       need(keys.length&& (b.category||typeof b.active==='boolean'),'Choose items and an action');
       if(b.active===false)await checkPending(db,w,keys);
       const r=await db('UPDATE ez_products SET category_id=COALESCE($3,category_id),active=COALESCE($4,active) WHERE workspace_id=$1 AND id=ANY($2::uuid[])',[w,keys,b.category?id(b.category):null,typeof b.active==='boolean'?b.active:null]);
       need(r.rowCount===keys.length,'Check selected items',404);return {ok:true};
     }
     if(action==='POST /products/import'){
       const rows=list(b.rows,150);need(rows.length,'No items');
       for(const [i,row] of rows.entries())try{await save(db,w,row,false)}
       catch(e){if(e.status)e.message='Row '+(i+1)+' · '+e.message;throw e}
       return {ok:true,count:rows.length};
     }
     return save(db,w,b,action==='PATCH /products');
   });
 }
 async function rules(w,cashier){
   const rows=(await q('SELECT id,name,kind,settings,active,revision FROM ez_rules WHERE workspace_id=$1 ORDER BY name',[w])).rows;
   if(cashier)for(const r of rows)for(const o of r.settings.options||[])delete o.cost;
   return rows;
 }
 function itemsOf(items){
   need(list(items,100).length,'Choose at least one item');
   return items.map(x=>({product:id(x.product),qty:quantity(x.qty),...(x.price!=null?{price:integer(x.price)}:{}),
    choices:list(x.choices||[],100).map(o=>({id:id(o.id),revision:integer(o.revision,1),index:integer(o.index,0,29)}))}))
    .sort((a,b)=>a.product.localeCompare(b.product));
 }
 async function prepare(db,w,items,b,u){
   const products=(await db(`SELECT p.*,c.name category_name FROM ez_products p JOIN ez_categories c
      ON c.workspace_id=p.workspace_id AND c.id=p.category_id WHERE p.workspace_id=$1 AND p.id=ANY($2::uuid[]) AND p.active ORDER BY p.id FOR UPDATE OF p`,[w,items.map(i=>i.product)])).rows;
   const rules=(await db('SELECT * FROM ez_rules WHERE workspace_id=$1 AND active',[w])).rows;
   const lines=new Map(),deductions=new Map();
   let gross=0,cost=0;
   for(const i of items){
     const p=products.find(x=>x.id===i.product);
     need(p&&!p.details.ingredient,'Product unavailable',409);
     const d=p.details,unit=d.unit||'each',qty=quantity(i.qty,unit==='each');
     const price=d.variable?integer(i.price,1):Number(p.price_cents);
     const mods=[];
     let c=Number(p.cost_cents);
     for(const key of d.modifiers||[]){
       const g=rules.find(x=>x.id===key&&x.kind==='modifier');
       if(!g)continue;
       const chosen=i.choices.filter(o=>o.id===key);
       need(!g.settings.required||chosen.length,'Choose '+g.name,409);
       need((g.settings.multiple||chosen.length<=1)&&new Set(chosen.map(o=>o.index)).size===chosen.length,'Check modifier selection');
       for(const o of chosen){
         const opt=g.settings.options[o.index];
         need(opt&&o.revision===g.revision,'Options changed. Reload the item.',409);
         mods.push({group:g.name,...opt});
       }
     }
     need(mods.length===i.choices.length,'Check selected modifiers',409);
     // Resolve all swaps against the original recipe before adding extras.
     const usage=new Map((d.recipe||[]).map(o=>[o.product,o.qty]));
     checkLinks(mods,d);
     for(const {use} of mods)if(use?.replace)need(usage.delete(use.replace),'Choose only one substitution per ingredient.',409);
     for(const {use} of mods)if(use)usage.set(use.product,Number(((usage.get(use.product)||0)+use.qty).toFixed(3)));
     const parts=Array.from(usage,([product,qty])=>({product,qty}));
     if(parts.length){
       const rows=(await db('SELECT id,cost_cents,details FROM ez_products WHERE workspace_id=$1 AND id=ANY($2::uuid[]) AND track_stock AND active',[w,parts.map(x=>x.product)])).rows;
       need(rows.length===parts.length,'A component is unavailable',409);
       c=integer(recipeCost(parts,new Map(rows.map(x=>[x.id,x])),d.recipe?.length?d.extraCost||0:c));
     }
     if(p.track_stock)parts.push({product:p.id,qty:1});
     const unitPrice=price+mods.reduce((s,o)=>s+o.price,0),unitCost=c+mods.reduce((s,o)=>s+o.cost,0);
     const amount=Math.round(unitPrice*Math.round(qty*1000)/1000),lineCost=Math.round(unitCost*Math.round(qty*1000)/1000);
     gross+=amount;cost+=lineCost;
     const line=lines.get(p.id)||{p,qty:0,snapshot:{sku:p.sku,unit,rate:d.rate||0,taxName:d.taxName||'',amount:0,cost:0,usage:[],entries:[]}};
     line.qty=Number((line.qty+qty).toFixed(3));need(line.qty<=9999,'Item quantity too large');
     line.snapshot.amount+=amount;line.snapshot.cost+=lineCost;
     line.snapshot.entries.push({qty,unitPrice,amount,mods});
     lines.set(p.id,line);
     for(const part of parts){
       const used=Math.round(qty*part.qty*1000);
       const prior=line.snapshot.usage.find(x=>x.product===part.product);
       if(prior)prior.qty=(Math.round(prior.qty*1000)+used)/1000;
       else line.snapshot.usage.push({product:part.product,qty:used/1000});
       deductions.set(part.product,(deductions.get(part.product)||0)+used);
     }
   }
   need(Number.isSafeInteger(gross)&&gross<=100000000000&&Number.isSafeInteger(cost),'Order too large');
   let percent=integer(b.discount??0,0,100),reason=percent?str(b.reason,200):'',discount=Math.round(gross*percent/100);
   if(b.deal){
     const rule=rules.find(x=>x.kind==='discount'&&x.id===id(b.deal));
     need(rule&&rule.revision===b.revision,'Discount changed or unavailable',409);
     const {minimum,start,end,type}=rule.settings,t=today();
     need(!rule.settings.restricted||u.restricted,'Restricted offer requires permission',403);
     const value=rule.settings.value??integer(b.dealValue,1,type==='percent'?100:gross);
     need(type==='percent'||value<=gross,'Amount exceeds ticket total');
     need(gross>=minimum&&(!start||t>=start)&&(!end||t<=end),'Ticket does not qualify for this discount',409);
     reason=rule.name;percent=type==='percent'?value:0;
     discount=percent?Math.round(gross*percent/100):value;
   }
   need(percent<=u.discount_limit&&(percent||discount*100<=gross*u.discount_limit),'Discount exceeds your permission',403);
   return {lines:[...lines.values()],gross,cost,discount,reason,deductions};
 }
 return {route,rules,itemsOf,prepare,save};
}

// Allocate each cent exactly, using a cumulative share to avoid rounding drift.
export function allocate(lines,gross,total){
 let running=0,allocated=0,tax=0;
 for(const {snapshot:s} of lines){
   running+=s.amount;
   const next=gross?Number((BigInt(running)*BigInt(total)+BigInt(Math.floor(gross/2)))/BigInt(gross)):0;
   s.net=next-allocated;allocated=next;
   s.tax=Math.round(s.net*s.rate/(10000+s.rate));tax+=s.tax;
 }
 return tax;
}
export function receiptLines(rows){
 return rows.flatMap(i=>i.snapshot?i.snapshot.entries.map(e=>({name:i.name,qty:e.qty,unit_cents:e.unitPrice,unit:i.snapshot.unit,amount:e.amount,
  options:e.mods.map(o=>o.group+' · '+o.name)})):[i]);
}
