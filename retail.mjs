import {randomUUID} from 'node:crypto';

// Each write shares the checkout lock. A return, shift close or redemption
// can only see committed register events for this business.
export function retail({q,tx,need,id,str,integer,admin,branchFor,color}){
 const locked=(w,fn)=>tx(async db=>{
   const {rows}=await db('SELECT points_rate FROM ez_workspaces WHERE id=$1 FOR UPDATE',[w]);
   return fn(db,rows[0]);
 });
 const activeShift=async(db,w,who,br)=>(await db(
   'SELECT id FROM ez_shifts WHERE workspace_id=$1 AND cashier_id=$2 AND branch_id=$3 AND ended IS NULL',
   [w,who,br])).rows[0]?.id||null;
 const code=v=>str(v,48).toUpperCase();
 const note=v=>v?.trim()?str(v,250):'';
 const whole=v=>integer(v,0,100000000000);
 const itemsOf=items=>{
   need(Array.isArray(items)&&items.length>0&&items.length<=100,'Select 1 to 100 different products');
   const result=items.map(x=>({product:id(x.product),qty:integer(x.qty,1,9999)})).sort((a,b)=>a.product.localeCompare(b.product));
   need(new Set(result.map(x=>x.product)).size===result.length,'Duplicate products');
   return result;
 };
 async function stock(db,u,br,product,delta,kind,remarks){
   const w=u.workspace_id;
   if(delta>0)await db('INSERT INTO ez_stock(workspace_id,branch_id,product_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[w,br,product]);
   const balance=await db(`UPDATE ez_stock SET qty=qty+$4 WHERE workspace_id=$1 AND branch_id=$2
     AND product_id=$3 AND qty+$4>=0 RETURNING qty`,[w,br,product,delta]);
   need(balance.rowCount,'Insufficient stock. Refresh inventory and try again.',409);
   await db(`INSERT INTO ez_movements(workspace_id,id,branch_id,product_id,user_id,delta,balance,kind,remarks)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[w,randomUUID(),br,product,u.id,delta,balance.rows[0].qty,kind,remarks]);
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
     const sale=randomUUID(),lines=[];
     let gross=0,cost=0;
     for(const item of items){
       const p=(await db(`SELECT p.*,c.name category_name FROM ez_products p JOIN ez_categories c
        ON c.workspace_id=p.workspace_id AND c.id=p.category_id WHERE p.workspace_id=$1 AND p.id=$2 AND p.active FOR UPDATE OF p`,[w,item.product])).rows[0];
       need(p,'Product unavailable',409);
       if(p.track_stock)await stock(db,u,br,p.id,-item.qty,'SALE',sale);
       gross+=Number(p.price_cents)*item.qty;
       cost+=Number(p.cost_cents)*item.qty;
       lines.push({p,qty:item.qty});
     }
     need(Number.isSafeInteger(gross)&&gross<=100000000000,'Order too large');
     const percent=integer(b.discount??0,0,100);
     need(percent<=u.discount_limit,'Discount exceeds your permission',403);
     const reason=percent?str(b.reason,200):'',discount=Math.round(gross*percent/100);
     const redeem=whole(b.redeem??0);
     need(!redeem||(b.member&&settings.points_rate>0&&redeem*100<=gross-discount),'Check points and ticket value',409);
     const total=gross-discount-redeem*100;
     if(b.expected!==undefined)need(total===b.expected,'Prices changed. Refresh and review the ticket.',409);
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
       shift_id,member_id,earned,redeemed,discount_cents,discount_reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
       [w,sale,br,u.id,request,total,cost,payment,reference,tender,shift,b.member||null,earned,redeem,discount,reason]);
     for(const {p,qty} of lines)await db(`INSERT INTO ez_sale_items(workspace_id,sale_id,product_id,name,category_name,qty,unit_cents,cost_cents,tracked)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[w,sale,p.id,p.name,p.category_name,qty,p.price_cents,p.cost_cents,p.track_stock]);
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
       const items=(await db('SELECT product_id,qty,tracked FROM ez_sale_items WHERE workspace_id=$1 AND sale_id=$2 ORDER BY product_id',[w,sale])).rows;
       for(const item of items)if(item.tracked)await stock(db,u,s.branch_id,item.product_id,Number(item.qty),'RETURN',sale+' · '+reason);
     }
     if(s.member_id)await db('UPDATE ez_members SET points=points-$3+$4 WHERE workspace_id=$1 AND id=$2',[w,s.member_id,s.earned,s.redeemed]);
     return {ok:true};
   });
 }

 async function route(u,path,method,b,query){
   const w=u.workspace_id,cashier=u.role==='CASHIER',action=method+' '+path;
   const own=cashier?u.id:null;
   if(action==='POST /checkout')return checkout(u,b);
   if(action==='POST /returns')return refund(u,b);
   if(action==='PATCH /rights'){
     need(u.role==='OWNER','Owner access required',403);
     const result=await q(`UPDATE ez_users SET discount_limit=$3,allow_returns=$4
       WHERE workspace_id=$1 AND id=$2 AND role='CASHIER'`,[w,id(b.user),integer(b.limit,0,100),b.returns===true]);
     need(result.rowCount,'Cashier not found',404);
     return {ok:true};
   }
   if(action==='PATCH /points'){
     need(u.role==='OWNER','Owner access required',403);
     await q('UPDATE ez_workspaces SET points_rate=$2 WHERE id=$1',[w,integer(b.rate,0,100)]);
     return {ok:true};
   }
   if(action==='GET /members'){
     if(query.get('code')){
       const r=await q('SELECT id,name,code,points FROM ez_members WHERE workspace_id=$1 AND code=$2',[w,code(query.get('code'))]);
       need(r.rowCount,'No member with that code',404);
       return r.rows[0];
     }
     admin(u);
     return (await q(`SELECT m.*,count(s.id) FILTER(WHERE r.sale_id IS NULL) visits,
       COALESCE(SUM(s.total_cents) FILTER(WHERE r.sale_id IS NULL),0) spent,MAX(s.created_at) FILTER(WHERE r.sale_id IS NULL) last_visit
       FROM ez_members m LEFT JOIN ez_sales s ON s.workspace_id=m.workspace_id AND s.member_id=m.id
       LEFT JOIN ez_returns r ON r.workspace_id=s.workspace_id AND r.sale_id=s.id
       WHERE m.workspace_id=$1 GROUP BY m.workspace_id,m.id ORDER BY m.name`,[w])).rows;
   }
   if(action==='GET /members/history'){
     admin(u);
     return (await q(`SELECT s.id,s.created_at,s.total_cents,s.earned,s.redeemed,s.payment,b.name branch,r.created_at returned_at
       FROM ez_sales s JOIN ez_branches b ON b.workspace_id=s.workspace_id AND b.id=s.branch_id
       LEFT JOIN ez_returns r ON r.workspace_id=s.workspace_id AND r.sale_id=s.id
       WHERE s.workspace_id=$1 AND s.member_id=$2 ORDER BY s.created_at DESC LIMIT 50`,[w,id(query.get('id'))])).rows;
   }
   if(action==='POST /members'||action==='PATCH /members'){
     const fields=[w,b.id?id(b.id):randomUUID(),str(b.name),code(b.code),note(b.contact)];
     if(method==='PATCH'){
       admin(u);
       const r=await q('UPDATE ez_members SET name=$3,code=$4,contact=$5 WHERE workspace_id=$1 AND id=$2',fields);
       need(r.rowCount,'Customer not found',404);return {ok:true};
     }
     return (await q('INSERT INTO ez_members(workspace_id,id,name,code,contact) VALUES($1,$2,$3,$4,$5) RETURNING id,name,code,points',fields)).rows[0];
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
     return locked(w,async db=>{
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
     const key=id(b.request);
     if(b.discard===true){
       await q('DELETE FROM ez_held WHERE workspace_id=$1 AND id=$2 AND cashier_id=$3 AND branch_id=$4',[w,key,u.id,br]);
       return {ok:true};
     }
     const items=itemsOf(b.items);
     const active=await q('SELECT id FROM ez_products WHERE workspace_id=$1 AND active AND id=ANY($2::uuid[])',[w,items.map(i=>i.product)]);
     need(active.rowCount===items.length,'Item unavailable',409);
     const params=[w,key,u.id,br,str(b.label,80),JSON.stringify(items)];
     if(b.update){
       const updated=await q('UPDATE ez_held SET label=$5,items=$6 WHERE workspace_id=$1 AND id=$2 AND cashier_id=$3 AND branch_id=$4',params);
       need(updated.rowCount,'Ticket already closed',409);
     }else await q('INSERT INTO ez_held(workspace_id,id,cashier_id,branch_id,label,items) VALUES($1,$2,$3,$4,$5,$6)',params);
     return {ok:true};
   }
   if(action==='POST /transfer'){
     admin(u);
     const source=await branchFor(u,b.source),dest=await branchFor(u,b.destination);
     need(source!==dest,'Choose a different destination');
     const product=id(b.product),qty=integer(b.qty,1,1000000),request=id(b.request),reason=str(b.note,200);
     return locked(w,async db=>{
       const item=await db('SELECT id FROM ez_products WHERE workspace_id=$1 AND id=$2 AND track_stock AND active FOR UPDATE',[w,product]);
       need(item.rowCount,'Tracked item not found',404);
       await db(`INSERT INTO ez_stock_transfers(workspace_id,id,user_id,source,destination,product_id,qty,note)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[w,request,u.id,source,dest,product,qty,reason]);
       const label=request.slice(0,8)+' · '+reason;
       await stock(db,u,source,product,-qty,'TRANSFER OUT',label);
       await stock(db,u,dest,product,qty,'TRANSFER IN',label);
       return {ok:true};
     });
   }
   if(action==='GET /balances'){
     admin(u);
     return (await q(`WITH demand AS (
        SELECT t.branch_id,i.product_id,SUM(i.qty) sold FROM ez_sales t
        JOIN ez_sale_items i ON i.workspace_id=t.workspace_id AND i.sale_id=t.id
        LEFT JOIN ez_returns r ON r.workspace_id=t.workspace_id AND r.sale_id=t.id
        WHERE t.workspace_id=$1 AND t.created_at>=now()-interval '28 days' AND r.sale_id IS NULL
        GROUP BY t.branch_id,i.product_id
      )
      SELECT b.id branch_id,b.name branch,p.id,p.sku,p.name,COALESCE(s.qty,0) stock,COALESCE(d.sold,0) sold,
      COALESCE(s.low_threshold,0) low_threshold,p.cost_cents FROM ez_products p
      JOIN ez_branches b ON b.workspace_id=p.workspace_id AND b.active
      LEFT JOIN ez_stock s ON s.workspace_id=p.workspace_id AND s.branch_id=b.id AND s.product_id=p.id
      LEFT JOIN demand d ON d.branch_id=b.id AND d.product_id=p.id
      WHERE p.workspace_id=$1 AND p.track_stock AND p.active ORDER BY b.name,p.name`,[w])).rows;
   }
   if(action==='POST /products'||action==='PATCH /products'){
     admin(u);
     const key=method==='POST'?randomUUID():id(b.id);
     const extras=Array.isArray(b.extras)?[...new Set(b.extras.map(id))]:[];
     need(!extras.includes(key)&&extras.length<=30,'Select up to 30 other products as add-ons');
     if(extras.length){
       const valid=await q('SELECT id FROM ez_products WHERE workspace_id=$1 AND id=ANY($2::uuid[])',[w,extras]);
       need(valid.rowCount===extras.length,'Invalid add-on');
     }
     const values=[w,key,id(b.category),str(b.name),str(b.sku,80),integer(b.price),integer(b.cost),b.track===true,color(b.color),b.active!==false,
        b.group?.trim()?str(b.group,80):'',extras];
     if(method==='POST')await q(`INSERT INTO ez_products(workspace_id,id,category_id,name,sku,price_cents,cost_cents,track_stock,color,active,variant_group,extras)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,values);
     else {
       const result=await q(`UPDATE ez_products SET category_id=$3,name=$4,sku=$5,price_cents=$6,cost_cents=$7,track_stock=$8,
         color=$9,active=$10,variant_group=COALESCE($11,variant_group),extras=COALESCE($12,extras) WHERE workspace_id=$1 AND id=$2`,
         [...values.slice(0,10),b.group===undefined?null:values[10],b.extras===undefined?null:extras]);
       need(result.rowCount,'Product not found',404);
     }
     return {ok:true};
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
       SUM(CASE WHEN recover THEN cost_cents*sign ELSE 0 END) cost
     FROM expanded e CROSS JOIN LATERAL (VALUES
       ('totals','',''),('daily',sale_day,sale_day),('hourly',sale_hour,sale_hour),('branches',branch_name,branch_id::text),
       ('payments',payment,payment),('staff',cashier,cashier_id::text)) AS dim(kind,label,key)
     GROUP BY dim.kind,dim.label,dim.key
   ), products AS (
     SELECT i.product_id,i.name,i.category_name,SUM(i.qty*sign) units,
       SUM(i.qty*i.unit_cents*sign) amount,
       COALESCE(SUM(i.qty*i.unit_cents) FILTER(WHERE sign=1),0) collected,
       SUM(CASE WHEN recover THEN i.qty*i.cost_cents*sign ELSE 0 END) cost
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
   const totals=groups('totals')[0]||{orders:0,gross:0,discounts:0,rewards:0,refunds:0,amount:0,cost:0,collected:0};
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
 return route;
}
