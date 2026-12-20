import {allocate} from './merchandise.mjs';

const totals=()=>({orders:0,refunds:0,refundCount:0,gross:0,discounts:0,rewards:0,collected:0,net:0,cost:0,tax:0,profit:0,units:0,signups:0});
const add=(target,row)=>{
 for(const k of Object.keys(totals()))target[k]+=row[k]||0;
 return target;
};
const finish=r=>({...r,units:+r.units.toFixed(3),margin:r.net?+(100*r.profit/r.net).toFixed(2):null,average:r.orders?Math.round(r.collected/r.orders):0});
const bucket=(map,key,label,extra={})=>{
 if(!map.has(key))map.set(key,{...totals(),label,...extra});
 return map.get(key);
};
export async function insights({q,need,admin,id,branchFor},u,query){
 if(!u.grants?.reports)admin(u);
 const w=u.workspace_id,br=await branchFor(u,query.get('branch'),true),staff=query.get('employee')?id(query.get('employee')):null;
 const date=k=>{
   const v=query.get(k);
   need(/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Invalid date');
   return v;
 };
 const from=date('from'),to=date('to'),start=query.get('start')||'00:00',end=query.get('end')||'23:59';
 need(from<=to&&[start,end].every(s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s)),'Check report dates or hours');
 const params=[w,br,staff,from,to,start,end];
 const bounds=col=>`${col} >= (($4::date-($5::date-$4::date+1))::timestamp AT TIME ZONE 'Asia/Manila')
   AND ${col} < (($5::date+1)::timestamp AT TIME ZONE 'Asia/Manila')`;
 const hours=col=>`(CASE WHEN $6::text<=$7::text THEN ${col} BETWEEN $6 AND $7 ELSE (${col}>=$6 OR ${col}<=$7) END)`;
 const scope='s.workspace_id=$1 AND ($2::uuid IS NULL OR s.branch_id=$2) AND ($3::uuid IS NULL OR s.cashier_id=$3)';
 const clock="to_char(at_time AT TIME ZONE 'Asia/Manila','HH24:MI')";
 const [events,employees,signups]=await Promise.all([
  q(`WITH ev AS (
    SELECT s.*,s.created_at at_time,false refund,true recover FROM ez_sales s WHERE ${scope} AND ${bounds('s.created_at')}
    UNION ALL
    SELECT s.*,r.created_at at_time,true refund,r.restocked recover FROM ez_returns r JOIN ez_sales s ON s.workspace_id=r.workspace_id AND s.id=r.sale_id
      WHERE ${scope} AND ${bounds('r.created_at')}
   ) SELECT e.id,e.cashier_id,e.branch_id,e.payment,e.reference,e.discount_reason,e.discount_id,e.total_cents,e.discount_cents,e.redeemed,
    e.cost_cents,e.included_tax,e.at_time,e.refund,e.recover,b.name branch,c.name cashier,m.name customer,
    to_char(at_time AT TIME ZONE 'Asia/Manila','YYYY-MM-DD') AS day,${clock} AS clock,
    CASE WHEN at_time>=($4::date::timestamp AT TIME ZONE 'Asia/Manila') THEN
      (SELECT json_agg(json_build_object('id',i.product_id,'name',i.name,'category',i.category_name,'qty',i.qty,
         'value',i.unit_cents*i.qty,'cost',i.cost_cents*i.qty,'snapshot',i.snapshot) ORDER BY i.product_id)
       FROM ez_sale_items i WHERE i.workspace_id=e.workspace_id AND i.sale_id=e.id) END lines
    FROM ev e JOIN ez_branches b ON b.workspace_id=e.workspace_id AND b.id=e.branch_id
     JOIN ez_users c ON c.workspace_id=e.workspace_id AND c.id=e.cashier_id
     LEFT JOIN ez_members m ON m.workspace_id=e.workspace_id AND m.id=e.member_id
     WHERE ${hours(clock)} ORDER BY at_time DESC`,params),
  q("SELECT id,name,branch_id FROM ez_users WHERE workspace_id=$1 AND role='CASHIER' AND ($2::uuid IS NULL OR branch_id=$2) ORDER BY name",[w,u.role==='CASHIER'?br:null]),
  q(`SELECT created_by id,count(*) n FROM ez_members WHERE workspace_id=$1 AND created_by IS NOT NULL
    AND ($2::uuid IS NULL OR signup_branch=$2) AND ($3::uuid IS NULL OR created_by=$3)
    AND created_at>=($4::date::timestamp AT TIME ZONE 'Asia/Manila') AND created_at<(($5::date+1)::timestamp AT TIME ZONE 'Asia/Manila')
    AND ${hours("to_char(created_at AT TIME ZONE 'Asia/Manila','HH24:MI')")} GROUP BY created_by`,params)
 ]);
 const groups={items:new Map(),categories:new Map(),employees:new Map(),payments:new Map(),branches:new Map(),modifiers:new Map(),discounts:new Map(),taxes:new Map(),daily:new Map(),hourly:new Map()};
 const receipts=[],total=totals(),previous=totals();
 for(const e of events.rows){
   const paid=+e.total_cents,off=+e.discount_cents,points=100*e.redeemed,gross=paid+off+points;
   const sign=e.refund?-1:1,net=paid*sign,cost=e.recover?sign*e.cost_cents:0,tax=sign*e.included_tax;
   const row={net,cost,tax,profit:net-cost-tax,...(e.refund?{refunds:paid,refundCount:1}:{orders:1,gross,discounts:off,rewards:points,collected:paid})};
   if(e.day<from){add(previous,row);continue}
   add(total,row);
   for(const [type,key,label] of [['daily',e.day],['hourly',e.clock.slice(0,2)+':00'],['branches',e.branch_id,e.branch],['employees',e.cashier_id,e.cashier],['payments',e.payment]]){
     add(bucket(groups[type],key,label||key),row);
   }
   receipts.push({id:e.id,label:e.id.slice(0,8),when:e.day+' '+e.clock,employee:e.cashier,branch:e.branch,customer:e.customer||'Walk-in',payment:e.payment,reference:e.reference||'',type:e.refund?'Refund':'Sale',net});
   if(off){
     const r=bucket(groups.discounts,e.discount_id||'manual:'+e.discount_reason,e.discount_reason||'Manual');
     add(r,e.refund?{refundCount:1,refunds:off,net:-off}:{orders:1,discounts:off,net:off});
   }
   const lines=e.lines||[];
   if(lines.length&&!lines[0].snapshot){
     for(const i of lines)i.snapshot={amount:i.value,cost:i.cost,rate:0,unit:'each',legacy:true,entries:[]};
     allocate(lines,gross,paid);
   }
   for(const i of lines){
     const s=i.snapshot,n=sign*s.net,tax=sign*s.tax,c=e.recover?sign*s.cost:0;
     const metrics={net:n,units:sign*i.qty,cost:c,tax,profit:n-tax-c,...(e.refund?{refundCount:1,refunds:s.net}:{gross:s.amount,orders:1,collected:s.net,discounts:s.amount-s.net})};
     const item=bucket(groups.items,JSON.stringify([i.id,i.name,s.unit]),i.name,{sku:s.sku||'—',unit:s.unit,trend:{}});
     add(item,metrics);
     const point=e.day+' '+e.clock.slice(0,2);
     item.trend[point]=(item.trend[point]||0)+n;
     add(bucket(groups.categories,i.category,i.category),metrics);
     const name=s.legacy?'Unclassified · legacy':s.taxName||'No tax assigned';
     add(bucket(groups.taxes,JSON.stringify([name,s.rate]),name,{rate:s.legacy?null:s.rate/100,legacy:!!s.legacy}),metrics);
     for(const z of s.entries)for(const m of z.mods){
       const value=Math.round(m.price*Math.round(z.qty*1000)/1000);
       const r=bucket(groups.modifiers,JSON.stringify([m.group,m.name,s.unit]),m.name,{group:m.group,unit:s.unit});
       add(r,{units:sign*z.qty,net:sign*value,...(e.refund?{refunds:value,refundCount:1}:{gross:value,orders:1})});
     }
   }
 }
 for(const s of signups.rows){
   const user=employees.rows.find(u=>u.id===s.id);
   if(user)bucket(groups.employees,s.id,user.name).signups=+s.n;
 }
 const out={total:finish(total),previous:finish(previous),receipts,staff:employees.rows};
 for(const [type,map] of Object.entries(groups))out[type]=[...map.values()].map(finish).sort((a,b)=>['daily','hourly'].includes(type)?a.label.localeCompare(b.label):b.net-a.net);
 return out;
}
