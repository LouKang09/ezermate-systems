import {randomUUID} from 'node:crypto';
import {inventoryRateSQL,stockRate} from './merchandise.mjs';
const local="(now() AT TIME ZONE 'Asia/Manila')::date";
export const expiredQty=`COALESCE((SELECT sum(l.qty) FROM ez_lots l WHERE l.workspace_id=s.workspace_id AND l.branch_id=s.branch_id AND l.product_id=s.product_id AND l.expires<${local}),0)`;

export async function changeLots(db,u,br,product,lots,kind,ref,sign=1){
 for(const l of lots){
   const args=[u.workspace_id,br,product,l.code,l.expires,sign*l.qty];
   if(sign>0)await db(`INSERT INTO ez_lots VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT(workspace_id,branch_id,product_id,expires,code)
     DO UPDATE SET qty=ez_lots.qty+excluded.qty`,args);
   else await db('UPDATE ez_lots SET qty=qty+$6 WHERE workspace_id=$1 AND branch_id=$2 AND product_id=$3 AND code=$4 AND expires=$5',args);
   await db('INSERT INTO ez_lot_log(workspace_id,branch_id,product_id,code,expires,delta,actor,kind,ref) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[...args,u.id,kind,ref]);
 }
}

// All writers hold the same workspace lock. Consume dated units first, then unlabelled stock.
export async function consume(db,u,br,product,n,balance,kind,ref,need){
 const lots=(await db(`SELECT code,expires::text,qty,expires<${local} expired FROM ez_lots
  WHERE workspace_id=$1 AND branch_id=$2 AND product_id=$3 AND qty>0 ORDER BY expires,code`,[u.workspace_id,br,product])).rows;
 const taken=[];
 let pending=Math.round(n*1000),blocked=0;
 for(const l of lots){
   const units=Math.round(l.qty*1000);
   if(l.expired&&!['ADJUST','ADJUSTMENT','COUNT'].includes(kind)){blocked+=units;continue}
   if(!pending)break;
   const amount=Math.min(units,pending);
   taken.push({code:l.code,expires:l.expires,qty:amount/1000});
   pending-=amount;
 }
 need(Math.round(balance*1000)>=blocked,'Expired stock cannot be sold, used or transferred. Check Batches.',409);
 await changeLots(db,u,br,product,taken,kind,ref,-1);
 return taken;
}

export async function restoreSaleLots(db,u,br,sale){
 const rows=(await db(`SELECT product_id,code,expires::text,-delta qty FROM ez_lot_log WHERE workspace_id=$1 AND branch_id=$2 AND ref=$3 AND kind='SALE'`,[u.workspace_id,br,sale])).rows;
 for(const l of rows)await changeLots(db,u,br,l.product_id,[l],'RETURN',sale);
}

export async function batches(q,w,br){
 return (await q(`SELECT l.branch_id,l.product_id,b.name branch,p.name,p.sku,l.code,l.expires::text,
  l.expires-${local} days,l.qty,p.details->>'unit' unit,round(l.qty*${inventoryRateSQL}) value
  FROM ez_lots l JOIN ez_products p ON (p.workspace_id,p.id)=(l.workspace_id,l.product_id)
  JOIN ez_branches b ON (b.workspace_id,b.id)=(l.workspace_id,l.branch_id)
  WHERE l.workspace_id=$1 AND ($2::uuid IS NULL OR l.branch_id=$2) AND l.qty>0 ORDER BY l.expires,p.name,l.code`,[w,br])).rows;
}
export async function postLot({register,branchFor,id,str,need},u,b){
 const br=await branchFor(u,b.branch),w=u.workspace_id,p=id(b.product);
 const code=str(b.code,64),expires=str(b.expires,10);
 need(/^\d{4}-\d\d-\d\d$/.test(expires)&&expires>='1900-01-01'&&Number.isFinite(Date.parse(expires))&&new Date(expires).toISOString().startsWith(expires),'Check the expiration date');
 need(['label','receive','discard','release'].includes(b.mode));
 return register.locked(w,async db=>{
   const args=[w,br,p];
   const row=(await db(`SELECT name,sku,cost_cents,details FROM ez_products WHERE workspace_id=$1 AND id=$3 AND track_stock AND $2::uuid IS NOT NULL`,args)).rows[0];
   need(row,'Choose a tracked item');
   const qty=register.validateStock(b.qty,row.details,0.001);
   const lots=[{code,expires,qty}],ref=code+' · '+expires;
   if(['discard','release'].includes(b.mode)){
     const lot=(await db(`SELECT qty FROM ez_lots WHERE workspace_id=$1 AND branch_id=$2 AND product_id=$3 AND code=$4 AND expires=$5`,[...args,code,expires])).rows[0];
     need(lot&&Number(lot.qty)>=qty,'Check remaining batch quantity',409);
     const reason=str(b.reason,140);
     await changeLots(db,u,br,p,lots,b.mode.toUpperCase(),reason,-1);
     if(b.mode==='discard'){
       await register.stock(db,u,br,p,-qty,'DISCARD',ref+' · '+reason);
       const after=Number((await db('SELECT qty FROM ez_stock WHERE workspace_id=$1 AND branch_id=$2 AND product_id=$3',args)).rows[0].qty);
       const line={id:p,sku:row.sku,name:row.name,unit:row.details.unit||'each',qty,before:+(after+qty).toFixed(3),delta:-qty,
         cost:stockRate(row),loss:Math.round(qty*stockRate(row)),reason:'Batch discard'};
       await db(`INSERT INTO ez_documents(workspace_id,id,branch_id,kind,state,lines,note,author)
        VALUES($1,$2,$3,'Waste','Posted',$4,$5,$6)`,[w,randomUUID(),br,JSON.stringify([line]),ref+' · '+reason,u.id]);
     }
   }else{
     if(b.mode==='receive')await register.stock(db,u,br,p,qty,'REPLENISH',ref);
     const available=(await db(`SELECT qty-COALESCE((SELECT sum(qty) FROM ez_lots WHERE workspace_id=$1 AND branch_id=$2 AND product_id=$3),0) remaining
       FROM ez_stock WHERE workspace_id=$1 AND branch_id=$2 AND product_id=$3`,args)).rows[0];
     need(available&&Number(available.remaining)>=qty,'Quantity exceeds unlabelled stock. Check balances.',409);
     await changeLots(db,u,br,p,lots,b.mode.toUpperCase(),ref);
   }
   return {ok:true};
 });
}
