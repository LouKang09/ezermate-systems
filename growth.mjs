import {priceCatalog,stockRate} from './merchandise.mjs';
import {delivery} from './delivery.mjs';
import {pickup} from './pickup.mjs';
import {batches,postLot,expiredQty} from './lots.mjs';
const php=c=>new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(c/100);
const today=()=>new Date(Date.now()+28800000).toISOString().slice(0,10);
const shift=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const local="(now() AT TIME ZONE 'Asia/Manila')::date";
// Compare catalog costs to the product's last saved recipe, independently of paid sales.
async function productHealth(q,w,br,start){
 const products=(await q(`SELECT id,name,sku,cost_cents,price_cents,active,details-'photo' details FROM ez_products WHERE workspace_id=$1`,[w])).rows;
 const saved=new Map(products.map(p=>[p.id,+p.cost_cents]));
 const byId=new Map(products.map(p=>[p.id,p]));
 priceCatalog(products);
 const items=[];
 for(const p of products){
   const d=p.details,price=+p.price_cents,cost=+p.cost_cents;
   if(!p.active||d.ingredient||d.variable)continue;
   const net=1/(1+(d.rate||0)/10000),prior=saved.get(p.id);
   const profit=Math.round(price*net)-cost;
   const margin=price?100*(net-cost/price):null;
   const oldMargin=price?100*(net-prior/price):null;
   const target=d.target==null?null:d.target/100;
   const below=target!=null&&margin!=null&&margin+1e-8<target;
   const risen=(d.recipe||[]).map(x=>byId.get(x.product)).filter(x=>x&&d.baseline?.[x.id]>0&&stockRate(x)>d.baseline[x.id])
    .map(x=>x.name+' +'+(100*(stockRate(x)/d.baseline[x.id]-1)).toFixed(1)+'%');
   const aim=target==null?oldMargin:target;
   const suggested=aim!=null&&aim>=0&&net>aim/100&&cost?Math.ceil(cost/(net-aim/100)-1e-8):null;
   if(d.recipe?.length||target!=null||profit<0)items.push({id:p.id,name:p.name,sku:p.sku,cost,price,profit,margin,oldMargin,target,below,risen,
     alert:below||cost>prior||profit<0,suggested:suggested<=100000000?suggested:null});
 }
 items.sort((a,b)=>Number(b.alert)-Number(a.alert)||a.profit-b.profit);
 const waste=(await q(`SELECT line->>'reason' reason,sum((line->>'loss')::bigint) loss,count(*) entries
   FROM ez_documents d CROSS JOIN LATERAL jsonb_array_elements(d.lines) line WHERE d.workspace_id=$1
   AND d.kind='Waste' AND ($2::uuid IS NULL OR d.branch_id=$2)
   AND d.created_at>=$3::date::timestamp AT TIME ZONE 'Asia/Manila' GROUP BY 1 ORDER BY loss DESC`,[w,br,start])).rows;
 return {items,waste,loss:waste.reduce((s,x)=>s+Number(x.loss),0)};
}
export function growth(deps){
 const {q,admin,register,branchFor,need,integer}=deps;
 const mail=delivery(deps),shop=pickup(deps);
 const widgets=['metrics','deductions','trends','performance','comparison','health'];
 async function health(u,br){
   admin(u);
   const w=u.workspace_id,d=today(),month=d.slice(0,7),start=month+'-01',day=Number(d.slice(-2));
   const days=new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate();
   const report=(from,to)=>register.reports(u,new URLSearchParams({from,to,...(br?{branch:br}:{})}));
   const [sales,week,lots,stock]=await Promise.all([report(start,d),report(shift(d,-7),shift(d,-1)),batches(q,w,br),
     q(`WITH usage AS (SELECT branch_id,product_id,-sum(delta) units FROM ez_movements WHERE workspace_id=$1 AND kind='SALE'
       AND created_at>=(${local}-14)::timestamp AT TIME ZONE 'Asia/Manila' AND created_at<${local}::timestamp AT TIME ZONE 'Asia/Manila'
       GROUP BY branch_id,product_id)
       SELECT p.id,p.name,b.name branch,s.qty-${expiredQty} available,s.low_threshold,u.units
       FROM ez_stock s JOIN ez_products p ON p.id=s.product_id AND p.workspace_id=s.workspace_id
       JOIN ez_branches b ON b.id=s.branch_id AND b.workspace_id=s.workspace_id
       LEFT JOIN usage u ON u.branch_id=s.branch_id AND u.product_id=s.product_id
       WHERE s.workspace_id=$1 AND ($2::uuid IS NULL OR s.branch_id=$2) AND p.track_stock AND p.active AND b.active`,[w,br])]);
   const notes=[],add=(level,label,detail,view)=>notes.push({level,label,detail,view});
   const expired=lots.filter(l=>l.days<0),soon=lots.filter(l=>l.days>=0&&l.days<=7);
   const value=a=>php(a.reduce((s,x)=>s+Number(x.value),0));
   if(expired.length)add('Review','Expired stock · '+value(expired),expired.length+(expired.length===1?' batch':' batches')+' blocked from sale. Check and discard affected units.','lots');
   if(soon.length)add('Soon','Expires within 7 days · '+value(soon),soon[0].name+' at '+soon[0].branch+' expires '+soon[0].expires+'. Rotate stock before replenishing.','lots');
   const risk=stock.rows.map(x=>({...x,days:x.units>0?Math.floor(14*x.available/x.units):null})).filter(x=>+x.available<=+x.low_threshold||x.days!==null&&x.days<=7).sort((a,b)=>(a.days??999)-(b.days??999));
   if(risk.length){
     const r=risk[0];
     add('Soon',risk.length+(risk.length===1?' stock alert':' stock alerts'),r.name+' at '+r.branch+' has '+Number(r.available)+' available.'+(r.days!==null?' About '+r.days+' full days left at the past 14 days’ sales pace.':' Check your reorder level.'),'inventory');
   }
   // Only suggest a transfer when the source can keep its own two-week demand and low threshold.
   if(!br&&u.tier==='Business'){
     const donors=new Map();
     for(const row of stock.rows){
       const spare=Math.floor(Number(row.available)-Number(row.low_threshold)-Number(row.units||0));
       if(spare>(donors.get(row.id)?.spare||0))donors.set(row.id,{spare,branch:row.branch});
     }
     for(const row of risk){
       const source=donors.get(row.id);
       const shortage=Math.ceil(Math.max(Number(row.low_threshold),Number(row.units||0)/2)-Number(row.available));
       if(!source||source.branch===row.branch||shortage<=0)continue;
       add('Overview','Check a transfer before reordering','Consider moving '+Math.min(shortage,source.spare)+' units of '+row.name+' from '+source.branch+' to '+row.branch+'. Verify expiry and incoming deliveries first.','inventory');
       break;
     }
   }
   if(week.previous>0&&week.revenue<week.previous*.9)add('Review','Sales down '+Math.round((1-week.revenue/week.previous)*100)+'%',php(week.revenue)+' over the last 7 complete days versus '+php(week.previous)+' over the prior 7. Review items and payment mix.','reports');
   // Compare realized margins on paid, non-returned lines across two complete weeks.
   const margins=(await q(`WITH lines AS (
     SELECT i.product_id,i.name,s.created_at>=(${local}-7)::timestamp AT TIME ZONE 'Asia/Manila' recent,
       (i.snapshot->>'net')::numeric revenue,(i.snapshot->>'tax')::numeric tax,(i.snapshot->>'cost')::numeric cost
     FROM ez_sales s JOIN ez_sale_items i ON (s.workspace_id,s.id)=(i.workspace_id,i.sale_id)
     LEFT JOIN ez_returns r ON r.workspace_id=s.workspace_id AND r.sale_id=s.id
     WHERE s.workspace_id=$1 AND ($2::uuid IS NULL OR s.branch_id=$2) AND r.sale_id IS NULL
      AND i.snapshot->>'net' IS NOT NULL AND s.created_at>=(${local}-14)::timestamp AT TIME ZONE 'Asia/Manila'
      AND s.created_at<${local}::timestamp AT TIME ZONE 'Asia/Manila'),
    rates AS (SELECT product_id,max(name) name,recent,100*sum(revenue-tax-cost)/nullif(sum(revenue),0) margin
      FROM lines GROUP BY product_id,recent)
    SELECT a.name,round(b.margin-a.margin,1) drop_points FROM rates a JOIN rates b USING(product_id)
    WHERE a.recent AND NOT b.recent AND b.margin-a.margin>=5 ORDER BY drop_points DESC`,[w,br])).rows;
   if(margins.length)add('Review','Falling margins · '+margins.length+(margins.length===1?' item':' items'),margins[0].name+' lost '+margins[0].drop_points+' percentage points versus the prior week. Review cost and discounts on non-returned sales.','reports');
   if(sales.gross&&sales.discounts/sales.gross>=.1)add('Review','Discounts reached '+(100*sales.discounts/sales.gross).toFixed(1)+'%','Review offers and cashier limits for the current month.','reports');
   const result={notes,month,day,days,net:sales.revenue-sales.cost-sales.tax-sales.expenses,expenses:+sales.expenses,orders:sales.orders,week:+week.revenue,previous:+week.previous};
   result.products=await productHealth(q,w,br,start);
   const alerts=result.products.items.filter(x=>x.alert);
   if(alerts.length){
     const a=alerts[0],drop=a.margin!=null&&a.margin<a.oldMargin;
     const cause=a.risen.length?a.risen.join(', ')+'. ':'';
     const detail=drop?'Margin fell from '+a.oldMargin.toFixed(1)+'% to '+a.margin.toFixed(1)+'%. ':a.profit<0?'Loss of '+php(-a.profit)+' per item. ':'Below target. ';
     const action=a.suggested>a.price?'Review a price of '+php(a.suggested)+'.':'Review ingredient costs and selling price.';
     notes.unshift({level:'Review',label:'Check pricing · '+a.name,detail:cause+detail+action,view:'catalog'});
   }
   if(result.products.loss)add('Review','Waste this month · '+php(result.products.loss),'Largest loss category · '+result.products.waste[0].reason+'. Review Stock work for affected items.','inventory');
   if(u.tier==='Business'){
     const budget=(await q(`SELECT SUM(m.amount) amount,COUNT(m.amount) branches,COUNT(*) total
       FROM ez_branches b LEFT JOIN ez_budgets m ON m.workspace_id=b.workspace_id AND m.branch_id=b.id AND m.month=$3
       WHERE b.workspace_id=$1 AND ($2::uuid IS NULL OR b.id=$2) AND b.active`,[w,br,month])).rows[0];
     const shifts=(await q(`SELECT u.name,b.name branch,count(*) shifts,sum(h.counted-h.expected) difference,sum(abs(h.counted-h.expected)) variance,
       count(*) FILTER(WHERE h.counted<>h.expected) flags,h.cashier_id,h.branch_id
       FROM ez_shifts h JOIN ez_users u ON u.id=h.cashier_id AND u.workspace_id=h.workspace_id
       JOIN ez_branches b ON b.workspace_id=h.workspace_id AND b.id=h.branch_id
       WHERE h.workspace_id=$1 AND ($2::uuid IS NULL OR h.branch_id=$2) AND h.ended>=$3::date::timestamp AT TIME ZONE 'Asia/Manila'
       GROUP BY h.cashier_id,h.branch_id,u.name,b.name`,[w,br,start])).rows;
     const staff=(await q(`WITH events AS (
       SELECT cashier_id,branch_id,total_cents amount,discount_cents discount,1 sale FROM ez_sales WHERE workspace_id=$1 AND ($2::uuid IS NULL OR branch_id=$2) AND created_at>=$3::date::timestamp AT TIME ZONE 'Asia/Manila'
       UNION ALL SELECT s.cashier_id,s.branch_id,-s.total_cents,0,0 FROM ez_returns r JOIN ez_sales s ON s.workspace_id=r.workspace_id AND s.id=r.sale_id
       WHERE r.workspace_id=$1 AND ($2::uuid IS NULL OR s.branch_id=$2) AND r.created_at>=$3::date::timestamp AT TIME ZONE 'Asia/Manila')
       SELECT cashier_id,e.branch_id,u.name,b.name branch,sum(amount) revenue,sum(discount) discounts,sum(sale) orders,count(*)-sum(sale) refunds
       FROM events e JOIN ez_users u ON u.id=e.cashier_id AND u.workspace_id=$1 JOIN ez_branches b ON b.id=e.branch_id AND b.workspace_id=$1
       GROUP BY cashier_id,e.branch_id,u.name,b.name ORDER BY revenue DESC`,[w,br,start])).rows;
     for(const x of shifts){
       const row=staff.find(r=>r.cashier_id===x.cashier_id&&r.branch_id===x.branch_id);
       if(row)Object.assign(row,x);else staff.push(x);
     }
     const flags=shifts.reduce((n,x)=>n+Number(x.flags),0);
     result.staff=staff;
     result.budget=budget.amount===null||budget.total!==budget.branches?null:Number(budget.amount);
     if(budget.amount!==null&&budget.total!==budget.branches)add('Overview','Incomplete branch budgets','Set limits for all active branches before comparing business-wide expenses. Select a branch to see its own budget.','health');
     result.coverage=Number(budget.branches);
     if(flags)add('Review',flags+(flags===1?' closed shift with a cash difference':' closed shifts with cash differences'),'Compare counted cash with expected cash and check pay-ins, payouts and refunds.','shifts');
     if(result.budget!==null&&result.expenses>result.budget)add('Review','Over budget by '+php(result.expenses-result.budget),'Check operating expenses against the monthly budget.','expenses');
     if(day>1){
       const closed=await report(start,shift(d,-1));
       if(+closed.orders||+closed.expenses||+closed.refunds){
         result.forecast=Math.round((closed.revenue-closed.cost-closed.tax-closed.expenses)*days/(day-1));
         result.spend=Math.round(closed.expenses*days/(day-1));
         if(result.budget!==null&&result.expenses<=result.budget&&result.spend>result.budget)add('Soon','Expense forecast above budget','At the current pace, spending could exceed the budget by '+php(result.spend-result.budget)+'. Check upcoming costs.','expenses');
         if(result.forecast<0)add('Review','Projected loss of '+php(-result.forecast),'Review pricing, product costs and expenses. This estimate uses complete days only.','expenses');
       }
     }
   }
   if(!notes.length)add('Overview',sales.orders?'No current alerts':'No orders this month',sales.orders?'Review weekly sales and update stock thresholds as demand changes.':'Check your catalog and branch setup. Forecasts need sales or expense history.','dashboard');
   return result;
 }
 async function localAnswer(u,br,s){
   if(u.role==='CASHIER')return;
   if(/\b(expiry|expired|expiring|expires|expire|expiration)\b/.test(s)){
     const list=(await batches(q,u.workspace_id,br)).filter(l=>l.days<=30);
     return list.length?'Expired or due in 30 days\n'+list.slice(0,12).map(l=>[l.branch,l.name,l.code,+l.qty,l.expires].join(' · ')).join('\n'):'No labelled stock due in the next 30 days.';
   }
   if(/\b(health|recommendations?|forecast|budget)\b/.test(s)){
     const r=await health(u,br);
     return r.notes.map(n=>n.label+' · '+n.detail).join('\n')+(u.tier==='Business'?'\nMonth-end estimate '+(r.forecast==null?'needs more history':php(r.forecast))+' · Budget '+(r.budget==null?'unset':php(r.budget)):'');
   }
 }
 async function route(u,path,method,b,params){
   const w=u.workspace_id;
   need(u.tier!=='Free','Pro required',403);
   if(path==='/growth/orders'){
     need(u.tier==='Business','Business required',403);
     return shop.orders(u,method,b,params);
   }
   admin(u);
   if(path==='/growth/health'&&method==='GET')return health(u,await branchFor(u,params.get('branch'),true));
   if(path==='/growth/lots'){
     if(method==='GET')return batches(q,w,await branchFor(u,params.get('branch'),true));
     if(method==='POST')return postLot(deps,u,b);
   }
   if(path==='/growth/mail')return mail.schedule(u,method,b);
   need(u.tier==='Business','Business required',403);
   if(path==='/growth/widgets'&&method==='GET')return (await q('SELECT dashboard_widgets FROM ez_workspaces WHERE id=$1',[w])).rows[0].dashboard_widgets||widgets;
   need(u.role==='OWNER','Owner access required',403);
   if(path==='/growth/shop')return shop.settings(u,method,b);
   if(path==='/growth/widgets'&&method==='POST'){
     need(Array.isArray(b.widgets)&&b.widgets.length&&b.widgets.every(k=>widgets.includes(k))&&new Set(b.widgets).size===b.widgets.length,'Choose at least one widget');
     await q('UPDATE ez_workspaces SET dashboard_widgets=$2 WHERE id=$1',[w,b.widgets]);return {ok:true};
   }
   if(path==='/growth/budget'&&method==='POST'){
     const br=await branchFor(u,b.branch),month=today().slice(0,7);
     need(month===b.month,'Refresh for the new month.',409);
     await q('INSERT INTO ez_budgets VALUES($1,$2,$3,$4) ON CONFLICT(workspace_id,branch_id,month) DO UPDATE SET amount=excluded.amount',[w,br,month,integer(b.amount,0,100000000000)]);
     return {ok:true};
   }
   need(false,'Unknown tool',404);
 }
 return {route,localAnswer,...mail,store:shop.store};
}
