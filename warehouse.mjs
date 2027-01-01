import {stockRate} from './merchandise.mjs';
import {changeLots} from './lots.mjs';
import {randomUUID} from 'node:crypto';

export function warehouse({q,need,admin,str,integer,id,branchFor,register}){
 return async function documents(u,action,b){
  admin(u);
  const w=u.workspace_id;
  if(action==='GET /warehouse'){
   const vendors=(await q('SELECT id,name,contact FROM ez_vendors WHERE workspace_id=$1 ORDER BY name',[w])).rows;
   const docs=(await q(`SELECT d.*,u.name creator FROM ez_documents d JOIN ez_users u ON u.id=d.author AND u.workspace_id=d.workspace_id
    WHERE d.workspace_id=$1 ORDER BY created_at DESC`,[w])).rows;
   return {vendors,docs};
  }
  if(action==='POST /warehouse/vendors'){
   await q('INSERT INTO ez_vendors VALUES($1,$2,$3,$4)',[w,randomUUID(),str(b.name),b.contact?str(b.contact,240):'']);
   return {ok:true};
  }
  need(['POST /warehouse','PATCH /warehouse'].includes(action));
  return register.locked(w,async db=>{
   const key=id(b.id),old=(await db('SELECT * FROM ez_documents WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[w,key])).rows[0];
   const move=(br,item,qty,kind,note)=>register.stock(db,u,br,item,qty,kind,key+' '+note);
   const product=async(productId,br)=>{
    const p=(await db(`SELECT p.id,p.name,p.sku,p.details,p.cost_cents,coalesce(s.qty,0) qty FROM ez_products p
     LEFT JOIN ez_stock s ON s.workspace_id=p.workspace_id AND s.product_id=p.id AND s.branch_id=$3
     WHERE p.workspace_id=$1 AND p.id=$2 AND p.track_stock FOR UPDATE OF p`,[w,id(productId),br])).rows[0];
    need(p,'Choose a tracked stock item');
    return p;
   };
   if(action==='PATCH /warehouse'){
    need(old&&old.revision===b.revision&&['Ordered','Partial','In transit'].includes(old.state),'Document changed. Refresh inventory.',409);
    const {kind,lines,branch_id:br,destination,note}=old;
    const cancel=b.cancel===true,event={by:u.name,at:new Date(),cancel,received:[]};
    let state=cancel?'Closed':'Received';
    if(kind==='Transfer'){
     for(const l of lines){
       const target=cancel?br:destination,reason=cancel?'RECALL':'RECEIVE';
       await move(target,l.id,l.qty,reason,note);
       await changeLots(db,u,target,l.id,l.lots||[],reason,key);
     }
    }else if(!cancel){
     need(kind==='Purchase'&&Array.isArray(b.received)&&b.received.length===lines.length);
     for(const [i,l] of lines.entries()){
      const n=b.received[i],p=await product(l.id,br);
      register.validateStock(n,p.details,0);
      l.received=+(l.received+n).toFixed(3);
      need(l.received<=l.qty,'Cannot receive more than ordered');
      if(n){
        await move(br,l.id,n,'PURCHASE',note);
        // A receipt, not an order or cancellation, is the pricing event.
        if(b.updateCosts!==false&&p.details.ingredient&&l.cost>0&&l.cost!==Number(p.cost_cents)){
          const pack=p.details.pack,scaled=pack.size*l.cost;
          p.details.pack=Number.isSafeInteger(scaled)&&scaled<=100000000?{...pack,price:scaled}:{size:1,price:l.cost};
          await db('UPDATE ez_products SET cost_cents=$3,details=$4 WHERE workspace_id=$1 AND id=$2',[w,l.id,l.cost,p.details]);
          (event.updates??=[]).push({name:l.name,from:stockRate({cost_cents:p.cost_cents,details:{pack}}),to:l.cost,unit:l.unit});
        }
      }
      if(l.received<l.qty)state='Partial';
      event.received.push(n);
     }
     need(event.received.some(Boolean),'Enter the quantities received');
    }
    await db(`UPDATE ez_documents SET state=$3,lines=$4,revision=revision+1,events=events||$5::jsonb WHERE workspace_id=$1 AND id=$2`,
     [w,key,state,JSON.stringify(lines),JSON.stringify([event])]);
    return {ok:true};
   }
   need(!old,'Already posted. Refresh inventory.',409);
   const kind=b.kind,br=await branchFor(u,b.branch,false,db),note=b.note?str(b.note,180):'';
   need(['Count','Adjustment','Production','Transfer','Purchase','Waste'].includes(kind));
   need(Array.isArray(b.lines)&&b.lines.length>0&&b.lines.length<=500,'Choose 1–500 stock lines');
   need(kind!=='Adjustment'||note,'Include a reason for the adjustment');
   need(kind!=='Production'||b.lines.length>1,'List the finished product first, then its ingredients');
   if(kind==='Waste')need(['Spill','Spoilage','Damage','Other'].includes(b.reason)&&note,'Choose the reason and add a note.');
   const destination=kind==='Transfer'?await branchFor(u,b.destination,false,db):null;
   need(destination!==br,'Choose another destination');
   const vendor=kind==='Purchase'?id(b.supplier):null;
   if(vendor)need((await db('SELECT 1 FROM ez_vendors WHERE workspace_id=$1 AND id=$2',[w,vendor])).rowCount,'Unknown supplier');
   const lines=[];
   for(const l of b.lines){
    const p=await product(l.id,br);
    need(!lines.some(x=>x.id===p.id),'Combine duplicate items first');
    const qty=register.validateStock(l.qty,p.details,kind==='Adjustment'?-1000000:kind==='Count'?0:0.001);
    const before=Number(p.qty);
    let delta=qty;
    if(kind==='Count'){
     need(before===l.expected,'Stock changed for '+p.name+'. Refresh and recount.',409);
     delta=+(qty-before).toFixed(3);
    }
    if(kind==='Adjustment')need(qty!==0,'Enter a nonzero change');
    if(kind==='Waste'||kind==='Transfer'||(kind==='Production'&&lines.length))delta=-qty;
    if(kind==='Purchase')delta=0;
    const lots=delta?await move(br,p.id,delta,kind.toUpperCase(),kind==='Waste'?b.reason+' · '+note:note):[];
    lines.push({...(kind==='Waste'?{reason:b.reason,loss:Math.round(stockRate(p)*qty)}:{}),...(kind==='Transfer'?{lots}:{}),id:p.id,sku:p.sku,name:p.name,unit:p.details.unit||'each',qty,before,delta,received:0,cost:kind==='Purchase'?integer(l.cost):stockRate(p)});
   }
   const state=kind==='Transfer'?'In transit':kind==='Purchase'?'Ordered':'Posted';
   await db(`INSERT INTO ez_documents(workspace_id,id,branch_id,destination,supplier,kind,state,lines,note,author)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[w,key,br,destination,vendor,kind,state,JSON.stringify(lines),note,u.id]);
   return {ok:true};
  });
 };
}
