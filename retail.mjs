import {expiredQty,consume,changeLots,restoreSaleLots} from './lots.mjs';
import {settlePickup} from './pickup.mjs';
import {merchandise,allocate,inventoryRateSQL} from './merchandise.mjs';
import {insights} from './insights.mjs';
import {randomUUID} from 'node:crypto';

// Each write shares the checkout lock. A return, shift close or redemption
// can only see committed register events for this business.
export function retail({q,tx,need,id,str,integer,admin,branchFor,color}){
 const locked=(w,fn)=>tx(async db=>{
   const {rows}=await db('SELECT points_rate,preferences FROM ez_workspaces WHERE id=$1 FOR UPDATE',[w]);
   return fn(db,rows[0]);
 });
 const activeShift=async(db,w,who,br)=>(await db(
   'SELECT id FROM ez_shifts WHERE workspace_id=$1 AND cashier_id=$2 AND branch_id=$3 AND ended IS NULL',
   [w,who,br])).rows[0]?.id||null;
 const code=v=>str(v,48).toUpperCase();
 const note=v=>v?.trim()?str(v,250):'';
 const whole=v=>integer(v,0,100000000000);
 const merch=merchandise({need,id,str,integer,admin,color,locked,q});
 const {itemsOf}=merch;
 async function stock(db,u,br,product,delta,kind,remarks){
   const w=u.workspace_id;
   if(delta>0)await db('INSERT INTO ez_stock(workspace_id,branch_id,product_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[w,br,product]);
   const balance=await db(`UPDATE ez_stock SET qty=qty+$4 WHERE workspace_id=$1 AND branch_id=$2
     AND product_id=$3 AND qty+$4>=0 RETURNING qty`,[w,br,product,delta]);
   need(balance.rowCount,'Insufficient stock. Refresh inventory and try again.',409);
   const taken=delta<0&&kind!=='DISCARD'?await consume(db,u,br,product,-delta,balance.rows[0].qty,kind,remarks,need):[];
   await db(`INSERT INTO ez_movements(workspace_id,id,branch_id,product_id,user_id,delta,balance,kind,remarks)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[w,randomUUID(),br,product,u.id,delta,balance.rows[0].qty,kind,remarks]);
   return taken;
 }
 const shiftQuery=`SELECT h.*,b.name branch_name,u.name cashier,
   COALESCE((SELECT SUM(total_cents) FROM ez_sales WHERE workspace_id=h.workspace_id AND shift_id=h.id AND payment='CASH'),0) cash,
   COALESCE((SELECT SUM(total_cents) FROM ez_sales WHERE workspace_id=h.workspace_id AND shift_id=h.id AND payment<>'CASH'),0) digital,
   COALESCE((SELECT SUM(s.total_cents) FROM ez_returns r JOIN ez_sales s ON s.workspace_id=r.workspace_id AND s.id=r.sale_id
    WHERE r.workspace_id=h.workspace_id AND r.shift_id=h.id AND s.payment='CASH'),0) refunds,
   COALESCE((SELECT SUM(delta) FROM ez_cash_entries WHERE workspace_id=h.workspace_id AND shift_id=h.id),0) adjustments
   FROM ez_shifts h JOIN ez_users u ON u.workspace_id=h.workspace_id AND u.id=h.cashier_id
   JOIN ez_branches b ON b.workspace_id=h.workspace_id AND b.id=h.branch_id WHERE h.workspace_id=$1`;
 const expected=h=>Number(h.opening)+Number(h.cash)-Number(h.refunds)+Number(h.adjustments);

 async function checkout(u,b){
   need(u.role==='CASHIER','Only assigned cashiers can checkout',403);
   const w=u.workspace_id,br=await branchFor(u,b.branch),request=id(b.request),payment=str(b.payment);
   need(['CASH','GCASH','CARD','OTHER'].includes(payment),'Invalid payment');
   const reference=payment==='CASH'?null:str(b.reference),items=itemsOf(b.items);
   return locked(w,async(db,settings)=>{
     const prev=(await db('SELECT id,total_cents,tender_cents,payment,branch_id,cashier_id FROM ez_sales WHERE workspace_id=$1 AND request_id=$2',[w,request])).rows[0];
     if(prev){
       need(prev.cashier_id===u.id&&prev.branch_id===br,'Invalid retry',409);
       return {...prev,newSale:false};
     }
     need(!(await db('SELECT 1 FROM ez_cash_review WHERE workspace_id=$1 AND request_id=$2',[w,request])).rowCount,'Ticket already reconciled',409);
     if(b.queuedBy){
       need(b.queuedBy===u.id&&payment==='CASH'&&!b.held&&!b.member&&!b.deal&&!b.discount&&!b.redeem,'Check the original cashier and ticket',403);
       need(b.originalShift===await activeShift(db,w,u.id,br),'Shift changed. Check the original drawer with a manager.',409);
     }
     const prefs=settings.preferences;
     need(!prefs.payments||prefs.payments.includes(payment),'Payment method disabled. Reload your register.',409);
     const dining=prefs.dining?b.dining:null;
     if(prefs.dining)need(['Dine in','Takeout','Delivery'].includes(dining),'Select dining option. Reload if necessary.');
     const sale=randomUUID();
     const {lines,gross,cost,discount,reason,deductions}=await merch.prepare(db,w,items,b,u);
     for(const [product,n] of [...deductions].sort())await stock(db,u,br,product,-n/1000,'SALE',sale);
     const redeem=whole(b.redeem??0);
     need(!redeem||(b.member&&settings.points_rate>0&&redeem*100<=gross-discount),'Check points and ticket value',409);
     const total=gross-discount-redeem*100;
     if(b.expected!==undefined)need(total===b.expected,'Prices changed. Refresh and review the ticket.',409);
     const tax=allocate(lines,gross,total);
     const earned=b.member?Math.floor(total*settings.points_rate/10000):0;
     if(b.member){
       const result=await db(`UPDATE ez_members SET points=points+$3-$4 WHERE workspace_id=$1 AND id=$2
        AND ($4::bigint=0 OR points>=$4)`,[w,id(b.member),earned,redeem]);
       need(result.rowCount,'Member or points balance changed. Look up the customer again.',409);
     }
     if(b.held){
       const result=await db('DELETE FROM ez_held WHERE workspace_id=$1 AND id=$2 AND cashier_id=$3 AND branch_id=$4',[w,id(b.held),u.id,br]);
       need(result.rowCount,'Held ticket already closed',409);
     }
     const shift=await activeShift(db,w,u.id,br),tender=payment==='CASH'?integer(b.tender,total,100000000000):total;
     await db(`INSERT INTO ez_sales(workspace_id,id,branch_id,cashier_id,request_id,total_cents,cost_cents,payment,reference,tender_cents,
       shift_id,member_id,earned,redeemed,discount_cents,discount_reason,discount_id,included_tax,dining,kitchen) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
       [w,sale,br,u.id,request,total,cost,payment,reference,tender,shift,b.member||null,earned,redeem,discount,reason,b.deal||null,tax,dining,prefs.kitchen?'New':null]);
     for(const {p,qty,snapshot} of lines)await db(`INSERT INTO ez_sale_items(workspace_id,sale_id,product_id,name,category_name,qty,unit_cents,cost_cents,tracked,snapshot)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[w,sale,p.id,p.name,p.category_name,qty,p.price_cents,p.cost_cents,p.track_stock,snapshot]);
     if(b.pickup)await settlePickup(db,w,br,b,sale,total,need,id);
     return {id:sale,total_cents:total,tender_cents:tender,payment,newSale:true,earned};
   });
 }

 async function refund(u,b){
   const w=u.workspace_id,sale=id(b.sale),reason=str(b.reason,250),cashier=u.role==='CASHIER';
   need(!cashier||u.allow_returns,'Return permission required',403);
   need(b.confirmed===true,'Confirm return of payment');
   return locked(w,async db=>{
     const s=(await db('SELECT * FROM ez_sales WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[w,sale])).rows[0];
     need(s&&(!cashier||(s.cashier_id===u.id&&s.branch_id===u.branch_id)),'Receipt unavailable',404);
     const shift=await activeShift(db,w,s.cashier_id,s.branch_id);
     // For manager-recorded refunds, explicitly opt in to the selling cashier's open drawer.
     const target=cashier?shift:(b.shift?id(b.shift):null);
     need(!target||target===shift,'Shift changed. Reopen this receipt.',409);
     const result=await db(`INSERT INTO ez_returns(workspace_id,sale_id,user_id,shift_id,reason,restocked)
       VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,[w,sale,u.id,target,reason,b.restock===true]);
     need(result.rowCount,'This receipt was already refunded',409);
     if(b.restock===true){
       const items=(await db('SELECT product_id,qty,tracked,snapshot FROM ez_sale_items WHERE workspace_id=$1 AND sale_id=$2 ORDER BY product_id',[w,sale])).rows;
       for(const item of items){
         const usage=item.snapshot?.usage??(item.tracked?[{product:item.product_id,qty:1}]:(item.snapshot?.parts||[]))
           .map(x=>({product:x.product,qty:Number((item.qty*x.qty).toFixed(3))}));
         for(const part of usage)await stock(db,u,s.branch_id,part.product,part.qty,'RETURN',sale+' · '+reason);
       }
       await restoreSaleLots(db,u,s.branch_id,sale);
     }
     if(s.member_id)await db('UPDATE ez_members SET points=points-$3+$4 WHERE workspace_id=$1 AND id=$2',[w,s.member_id,s.earned,s.redeemed]);
     return {ok:true};
   });
 }

 async function route(u,path,method,b,query){
   const w=u.workspace_id,cashier=u.role==='CASHIER',action=method+' '+path;
   const own=cashier?u.id:null;
   if(action==='GET /insights')return insights({q,admin,id,need,branchFor},u,query);
   const handled=await merch.route(u,action,b);
   if(handled!==undefined)return handled;
   if(action==='GET /cash-review'){
     admin(u);
     const br=await branchFor(u,query.get('branch'),true);
     return (await q(`SELECT r.reviewed_at,r.request_id,r.amount_cents,r.note,b.name branch,u.name cashier
       FROM ez_cash_review r JOIN ez_branches b ON b.workspace_id=r.workspace_id AND b.id=r.branch_id
       JOIN ez_users u ON u.workspace_id=r.workspace_id AND u.id=r.cashier_id
       WHERE r.workspace_id=$1 AND ($2::uuid IS NULL OR r.branch_id=$2) ORDER BY r.reviewed_at DESC LIMIT 100`,[w,br])).rows;
   }
   if(action==='POST /cash-review'){
     need(cashier&&b.queuedBy===u.id&&b.confirmed===true,'Confirm with the original cashier',403);
     const request=id(b.request),br=await branchFor(u,b.branch);
     return locked(w,async db=>{
       const sale=(await db('SELECT id,cashier_id FROM ez_sales WHERE workspace_id=$1 AND request_id=$2',[w,request])).rows[0];
       if(sale){need(sale.cashier_id===u.id,'Wrong cashier',403);return {id:sale.id}}
       await db('INSERT INTO ez_cash_review(workspace_id,request_id,cashier_id,branch_id,note,amount_cents) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[w,request,u.id,br,str(b.note,250),whole(b.amount)]);
       return {reviewed:true};
     });
   }
   if(action==='POST /checkout')return checkout(u,b);
   if(action==='POST /returns')return refund(u,b);
   if(action==='PATCH /rights'){
     need(u.role==='OWNER','Owner access required',403);
     const result=await q(`UPDATE ez_users SET discount_limit=$3,allow_returns=$4,restricted=COALESCE($5,restricted)
       WHERE workspace_id=$1 AND id=$2 AND role='CASHIER'`,[w,id(b.user),integer(b.limit,0,100),b.returns===true,typeof b.restricted==='boolean'?b.restricted:null]);
     need(result.rowCount,'Cashier not found',404);
     return {ok:true};
   }
   if(action==='PATCH /points'){
     need(u.role==='OWNER','Owner access required',403);
     await q('UPDATE ez_workspaces SET points_rate=$2 WHERE id=$1',[w,integer(b.rate,0,100)]);
     return {ok:true};
   }
   const directory=()=>{if(!u.grants?.customers)admin(u)};
   function profile(x){
     const values={};
     for(const k of ['email','phone','address','city','province','postal','country','note'])values[k]=x[k]?.trim()?str(x[k],k==='note'?255:180):'';
     need(!values.email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email),'Invalid customer email');
     return values;
   }
   if(action==='POST /members/import'){
     directory();
     need(Array.isArray(b.rows)&&b.rows.length>0&&b.rows.length<=150,'Choose 1–150 customers');
     return locked(w,async db=>{
       for(const x of b.rows)await db('INSERT INTO ez_members(workspace_id,id,name,code,contact,profile,created_by,signup_branch) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[w,randomUUID(),str(x.name),code(x.code),note(x.phone||x.email),profile(x),u.id,u.branch_id]);
       return {ok:true};
     });
   }
   if(action==='GET /members'){
     if(query.get('code')){
       const r=await q('SELECT id,name,code,points FROM ez_members WHERE workspace_id=$1 AND code=$2',[w,code(query.get('code'))]);
       need(r.rowCount,'No member with that code',404);
       return r.rows[0];
     }
     directory();
     return (await q(`SELECT m.*,count(s.id) FILTER(WHERE r.sale_id IS NULL) visits,
       COALESCE(SUM(s.total_cents) FILTER(WHERE r.sale_id IS NULL),0) spent,MAX(s.created_at) FILTER(WHERE r.sale_id IS NULL) last_visit
       FROM ez_members m LEFT JOIN ez_sales s ON s.workspace_id=m.workspace_id AND s.member_id=m.id
       LEFT JOIN ez_returns r ON r.workspace_id=s.workspace_id AND r.sale_id=s.id
       WHERE m.workspace_id=$1 GROUP BY m.workspace_id,m.id ORDER BY m.name`,[w])).rows;
   }
   if(action==='GET /members/history'){
     directory();
     return (await q(`SELECT s.id,s.created_at,s.total_cents,s.earned,s.redeemed,s.payment,b.name branch,r.created_at returned_at
       FROM ez_sales s JOIN ez_branches b ON b.workspace_id=s.workspace_id AND b.id=s.branch_id
       LEFT JOIN ez_returns r ON r.workspace_id=s.workspace_id AND r.sale_id=s.id
       WHERE s.workspace_id=$1 AND s.member_id=$2 ORDER BY s.created_at DESC LIMIT 50`,[w,id(query.get('id'))])).rows;
   }
   if(action==='POST /members'||action==='PATCH /members'){
     const fields=[w,b.id?id(b.id):randomUUID(),str(b.name),code(b.code),note(b.contact||b.phone||b.email)];
     if(method==='PATCH'){
       directory();
       const r=await q('UPDATE ez_members SET name=$3,code=$4,contact=$5,profile=COALESCE($6,profile) WHERE workspace_id=$1 AND id=$2',[...fields,b.email===undefined?null:profile(b)]);
       need(r.rowCount,'Customer not found',404);return {ok:true};
     }
     return (await q('INSERT INTO ez_members(workspace_id,id,name,code,contact,created_by,signup_branch,profile) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,name,code,points',[...fields,u.id,u.branch_id,profile(b)])).rows[0];
   }
   if(action==='GET /shifts'){
     const br=await branchFor(u,query.get('branch'),true);
     const rows=(await q(shiftQuery+` AND ($2::uuid IS NULL OR h.branch_id=$2) AND ($3::uuid IS NULL OR h.cashier_id=$3)
      ORDER BY (h.ended IS NULL) DESC,h.started DESC LIMIT 100`,[w,br,own])).rows;
     const entries=(await q('SELECT * FROM ez_cash_entries WHERE workspace_id=$1 AND shift_id=ANY($2::uuid[]) ORDER BY created_at DESC',[w,rows.map(h=>h.id)])).rows;
     return rows.map(h=>({...h,expected:h.expected??expected(h),entries:entries.filter(x=>x.shift_id===h.id)}));
   }
   if(action==='POST /shifts'){
     need(cashier,'Only cashiers operate shifts',403);
     const br=await branchFor(u,u.branch_id);
     return locked(w,async(db,{preferences})=>{
       need(preferences.shifts!==false,'Shifts are disabled',403);
       const current=await activeShift(db,w,u.id,br);
       if(b.kind==='open'){
         need(!current,'Shift already open',409);
         await db('INSERT INTO ez_shifts(workspace_id,id,branch_id,cashier_id,opening) VALUES($1,$2,$3,$4,$5)',[w,id(b.request),br,u.id,whole(b.amount)]);
       }else{
         need(current&&current===b.shift,'Shift changed. Refresh and try again.',409);
         if(b.kind==='close'){
           const h=(await db(shiftQuery+' AND h.id=$2',[w,current])).rows[0];
           need(expected(h)===b.expected,'Cash activity changed. Review before closing.',409);
           await db('UPDATE ez_shifts SET ended=now(),counted=$3,expected=$4,note=$5 WHERE workspace_id=$1 AND id=$2',[w,current,whole(b.amount),expected(h),note(b.note)]);
         }else{
           need(['in','out'].includes(b.kind),'Choose pay in or pay out');
           await db('INSERT INTO ez_cash_entries(workspace_id,id,shift_id,delta,reason) VALUES($1,$2,$3,$4,$5)',[w,id(b.request),current,integer(b.amount,1)*(b.kind==='in'?1:-1),str(b.note,250)]);
         }
       }
       return {ok:true};
     });
   }
   if(action==='GET /held'||action==='POST /held'){
     need(cashier,'Cashier required',403);
     const br=await branchFor(u,u.branch_id);
     if(method==='GET')return (await q('SELECT id,label,items,created_at FROM ez_held WHERE workspace_id=$1 AND cashier_id=$2 AND branch_id=$3 ORDER BY created_at DESC',[w,u.id,br])).rows;
     return locked(w,async(db,{preferences})=>{
     need(preferences.held!==false,'Open tickets disabled',403);
     const key=id(b.request);
     if(b.discard===true){
       await db('DELETE FROM ez_held WHERE workspace_id=$1 AND id=$2 AND cashier_id=$3 AND branch_id=$4',[w,key,u.id,br]);
       return {ok:true};
     }
     const items=itemsOf(b.items);
     const active=await db(`SELECT id FROM ez_products WHERE workspace_id=$1 AND active AND NOT (details @> '{"ingredient":true}') AND id=ANY($2::uuid[])`,[w,items.map(i=>i.product)]);
     need(active.rowCount===items.length,'Item unavailable',409);
     const params=[w,key,u.id,br,str(b.label,80),JSON.stringify(items)];
     if(b.update){
       const updated=await db('UPDATE ez_held SET label=$5,items=$6 WHERE workspace_id=$1 AND id=$2 AND cashier_id=$3 AND branch_id=$4',params);
       need(updated.rowCount,'Ticket already closed',409);
     }else await db('INSERT INTO ez_held(workspace_id,id,cashier_id,branch_id,label,items) VALUES($1,$2,$3,$4,$5,$6)',params);
     return {ok:true};
     });
   }
   if(action==='POST /transfer'){
     admin(u);
     const source=await branchFor(u,b.source),dest=await branchFor(u,b.destination);
     need(source!==dest,'Choose a different destination');
     const product=id(b.product),qty=b.qty,request=id(b.request),reason=str(b.note,200);
     return locked(w,async db=>{
       const item=await db('SELECT details FROM ez_products WHERE workspace_id=$1 AND id=$2 AND track_stock AND active FOR UPDATE',[w,product]);
       need(item.rowCount,'Tracked item not found',404);validateStock(qty,item.rows[0].details,0.001);
       await db(`INSERT INTO ez_stock_transfers(workspace_id,id,user_id,source,destination,product_id,qty,note)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[w,request,u.id,source,dest,product,qty,reason]);
       const label=request.slice(0,8)+' · '+reason;
       const lots=await stock(db,u,source,product,-qty,'TRANSFER OUT',label);
       await stock(db,u,dest,product,qty,'TRANSFER IN',label);
       await changeLots(db,u,dest,product,lots,'TRANSFER IN',label);
       return {ok:true};
     });
   }
   if(action==='GET /balances'){
     admin(u);
     return (await q(`WITH demand AS (
        SELECT t.branch_id,COALESCE((part->>'product')::uuid,i.product_id) product_id,
          SUM(CASE WHEN i.snapshot ? 'usage' THEN (part->>'qty')::numeric ELSE i.qty*COALESCE((part->>'qty')::numeric,1) END) sold FROM ez_sales t
        JOIN ez_sale_items i ON i.workspace_id=t.workspace_id AND i.sale_id=t.id
        LEFT JOIN LATERAL jsonb_array_elements(COALESCE(i.snapshot->'usage',i.snapshot->'parts')) part ON true
        LEFT JOIN ez_returns r ON r.workspace_id=t.workspace_id AND r.sale_id=t.id
        WHERE t.workspace_id=$1 AND t.created_at>=now()-interval '28 days' AND r.sale_id IS NULL
        GROUP BY 1,2
      )
      SELECT b.id branch_id,b.name branch,p.id,p.sku,p.name,COALESCE(p.details->>'unit','each') AS unit,COALESCE(s.qty,0)-${expiredQty} stock,COALESCE(d.sold,0) sold,
      COALESCE(s.low_threshold,0) low_threshold,${inventoryRateSQL} AS cost_cents FROM ez_products p
      JOIN ez_branches b ON b.workspace_id=p.workspace_id AND b.active
      LEFT JOIN ez_stock s ON s.workspace_id=p.workspace_id AND s.branch_id=b.id AND s.product_id=p.id
      LEFT JOIN demand d ON d.branch_id=b.id AND d.product_id=p.id
      WHERE p.workspace_id=$1 AND p.track_stock AND p.active ORDER BY b.name,p.name`,[w])).rows;
   }
   if(action==='GET /reports')return reports(u,query);
 }

 async function reports(u,query){
   admin(u);
   const br=await branchFor(u,query.get('branch'),true),from=str(query.get('from'),10),to=str(query.get('to'),10);
   const valid=x=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
   need(valid(from)&&valid(to)&&from<=to,'Invalid dates');
   const args=[u.workspace_id,br,from,to];
   const period=col=>col+" >= ($3::date::timestamp AT TIME ZONE 'Asia/Manila') AND "+col+" < (($4::date+1)::timestamp AT TIME ZONE 'Asia/Manila')";
   const prior=col=>col+" >= (($3::date-($4::date-$3::date+1))::timestamp AT TIME ZONE 'Asia/Manila') AND "+col+" < ($3::date::timestamp AT TIME ZONE 'Asia/Manila')";
   const scope='s.workspace_id=$1 AND ($2::uuid IS NULL OR s.branch_id=$2)';
   const summary=await q(`WITH events AS (
     SELECT s.*,s.created_at at_time,1 sign,true recover FROM ez_sales s WHERE ${scope} AND ${period('s.created_at')}
     UNION ALL
     SELECT s.*,r.created_at at_time,-1 sign,r.restocked recover FROM ez_returns r JOIN ez_sales s ON s.workspace_id=r.workspace_id AND s.id=r.sale_id
       WHERE ${scope} AND ${period('r.created_at')}
   ), expanded AS (
     SELECT e.*,b.name branch_name,u.name cashier,
       to_char(at_time AT TIME ZONE 'Asia/Manila','YYYY-MM-DD') AS sale_day,
       to_char(at_time AT TIME ZONE 'Asia/Manila','HH24:00') AS sale_hour
     FROM events e JOIN ez_branches b ON b.workspace_id=e.workspace_id AND b.id=e.branch_id
       JOIN ez_users u ON u.workspace_id=e.workspace_id AND u.id=e.cashier_id
   ), groups AS (
     SELECT dim.kind,dim.label,dim.key,COUNT(*) FILTER(WHERE sign=1) orders,
       COALESCE(SUM(total_cents+discount_cents+redeemed*100) FILTER(WHERE sign=1),0) gross,
       COALESCE(SUM(discount_cents) FILTER(WHERE sign=1),0) discounts,
       COALESCE(SUM(redeemed*100) FILTER(WHERE sign=1),0) rewards,
       COALESCE(SUM(total_cents) FILTER(WHERE sign=-1),0) refunds,
       SUM(total_cents*sign) amount,COALESCE(SUM(total_cents) FILTER(WHERE sign=1),0) collected,
       SUM(included_tax*sign) tax, SUM(CASE WHEN recover THEN cost_cents*sign ELSE 0 END) cost
     FROM expanded e CROSS JOIN LATERAL (VALUES
       ('totals','',''),('daily',sale_day,sale_day),('hourly',sale_hour,sale_hour),('branches',branch_name,branch_id::text),
       ('payments',payment,payment),('staff',cashier,cashier_id::text)) AS dim(kind,label,key)
     GROUP BY dim.kind,dim.label,dim.key
   ), products AS (
     SELECT i.product_id,i.name,i.category_name,SUM(i.qty*sign) units,
       SUM(COALESCE((i.snapshot->>'amount')::bigint,i.qty*i.unit_cents)*sign) amount,
       COALESCE(SUM(COALESCE((i.snapshot->>'amount')::bigint,i.qty*i.unit_cents)) FILTER(WHERE sign=1),0) collected,
       SUM(CASE WHEN recover THEN COALESCE((i.snapshot->>'cost')::bigint,i.qty*i.cost_cents)*sign ELSE 0 END) cost
     FROM events e JOIN ez_sale_items i ON i.workspace_id=e.workspace_id AND i.sale_id=e.id
     GROUP BY i.product_id,i.name,i.category_name
   ) SELECT
     (SELECT COALESCE(sum(s.total_cents),0) FROM ez_sales s WHERE ${scope} AND ${prior('s.created_at')}) -
     (SELECT COALESCE(sum(s.total_cents),0) FROM ez_returns r JOIN ez_sales s ON s.workspace_id=r.workspace_id AND s.id=r.sale_id
       WHERE ${scope} AND ${prior('r.created_at')}) previous,
     (SELECT json_agg(g ORDER BY label) FROM groups g) buckets,
     (SELECT json_agg(p ORDER BY amount DESC) FROM products p) items,
     (SELECT COALESCE(sum(s.amount_cents),0) FROM ez_expenses s WHERE ${scope} AND ${period('s.created_at')}) expenses`,args);
   const {buckets=[],items=[],previous,expenses}=summary.rows[0];
   const groups=k=>(buckets||[]).filter(x=>x.kind===k);
   const totals=groups('totals')[0]||{tax:0,orders:0,gross:0,discounts:0,rewards:0,refunds:0,amount:0,cost:0,collected:0};
   const cats=new Map();
   for(const p of items||[]){
     const row=cats.get(p.category_name)||{category_name:p.category_name,amount:0,collected:0,units:0};
     for(const k of ['amount','collected','units'])row[k]+=p[k];
     cats.set(p.category_name,row);
   }
   const by=(k,key)=>groups(k).map(row=>({...row,[key]:row.label}));
   return {...totals,previous,revenue:totals.amount,expenses,items:items||[],categories:[...cats.values()],daily:by('daily','day'),
     hourly:by('hourly','hour'),branches:by('branches','branch_name'),payments:by('payments','payment'),staff:groups('staff')};
 }
 function validateStock(n,d,min){
   need(Number.isFinite(n)&&n>=min&&n<=1000000&&n===Number(n.toFixed(!d.unit||d.unit==='each'?0:3)),'Use whole pieces or up to three decimals for measured stock');
   return n;
 }
 return Object.assign(route,{saveProduct:merch.save,rules:merch.rules,validateStock,locked,stock,reports});
}
