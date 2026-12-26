import {randomUUID} from 'node:crypto';
import {expiredQty} from './lots.mjs';

// Publish only the catalog and branches explicitly selected by the owner.
const eligible=`p.active AND p.price_cents>0 AND coalesce(p.details->>'variable','false')<>'true'
 AND coalesce(p.details->>'unit','each')='each'
 AND coalesce(p.details->'modifiers','[]')='[]'::jsonb AND coalesce(p.details->'recipe','[]')='[]'::jsonb`;
const lookup=`SELECT s.*,w.appearance,w.name,w.application_status,w.status,w.access_enabled,w.expires_at,w.plan
 FROM ez_shops s JOIN ez_workspaces w ON s.workspace_id=w.id WHERE s.slug=$1 AND s.enabled`;
async function menu(db,s,br,check=false){
 return (await db(`SELECT p.id,p.name,p.price_cents price,
  ${check?`CASE WHEN p.track_stock THEN COALESCE(s.qty,0)-${expiredQty} ELSE 99 END remaining`:
     "p.details->>'photo' photo,c.name category,p.details->>'description' description"},
 (NOT p.track_stock OR COALESCE(s.qty,0)>${expiredQty}) available
 FROM ez_products p JOIN ez_categories c ON c.workspace_id=p.workspace_id AND c.id=p.category_id
 LEFT JOIN ez_stock s ON s.workspace_id=p.workspace_id AND s.branch_id=$2 AND s.product_id=p.id
 WHERE p.workspace_id=$1 AND p.id=ANY($3::uuid[]) AND ${eligible} ORDER BY c.name,p.name`,[s.workspace_id,br,s.products])).rows;
}
export function pickup({q,register,id,str,integer,need,active,tierOf,branchFor}){
 const live=s=>need(s&&active(s)&&tierOf(s)==='Business','This store is unavailable.',404);
 async function store(method,params,b){
   const slug=str(params.get('shop'),52),shop=(await q(lookup,[slug])).rows[0];
   live(shop);
   const w=shop.workspace_id;
   const locations=(await q('SELECT id,name,address FROM ez_branches WHERE workspace_id=$1 AND id=ANY($2::uuid[]) AND active ORDER BY name',[w,shop.locations])).rows;
   const br=method==='GET'?params.get('branch')||locations[0]?.id:id(b.branch);
   need(locations.some(l=>l.id===br),'Location unavailable',404);
   if(method==='GET')return {locations,branch:br,name:shop.appearance?.displayName||shop.name,logo:shop.appearance?.logo,accent:shop.appearance?.accent,intro:shop.intro,products:await menu(q,shop,br)};
   need(method==='POST'&&Array.isArray(b.items)&&b.items.length>0&&b.items.length<=40,'Check your order');
   const customer=str(b.name,70),phone=str(b.phone,24),request=id(b.request);
   need(/^\+?[\d ()-]+$/.test(phone)&&phone.replace(/\D/g,'').length>=7,'Enter a phone number');
   return register.locked(w,async db=>{
     const current=(await db(lookup,[slug])).rows[0];
     live(current);
     need(current.workspace_id===w&&current.locations.includes(br),'Reload the shop',409);
     const old=(await db('SELECT id FROM ez_pickups WHERE workspace_id=$1 AND request=$2',[w,request])).rows[0];
     if(old)return {code:old.id.slice(0,8)};
     const products=await menu(db,current,br,true),items=[];
     let total=0;
     for(const line of b.items){
       const p=products.find(p=>p.id===line.id),qty=integer(line.qty,1,99);
       need(p?.available&&!items.some(i=>i.id===p.id),'An item changed. Please reload the shop.',409);
       need(qty<=Number(p.remaining),'Insufficient availability for '+p.name+'. Reduce the quantity or contact the store.',409);
       items.push({id:p.id,name:p.name,qty,price:Number(p.price)});
       total+=qty*Number(p.price);
     }
     need(total<=100000000000&&total===b.total,'Price changed. Please reload the shop.',409);
     const key=randomUUID();
     await db('INSERT INTO ez_pickups(workspace_id,branch_id,id,request,customer,phone,items,total) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[w,br,key,request,customer,phone,JSON.stringify(items),total]);
     return {code:key.slice(0,8)};
   });
 }
 async function settings(u,method,b){
   const w=u.workspace_id;
   need(u.role==='OWNER','Owner only',403);
   if(method==='GET')return (await q('SELECT slug,enabled,intro,products,locations FROM ez_shops WHERE workspace_id=$1',[w])).rows[0]||{};
   need(method==='POST');
   return register.locked(w,async db=>{
     const old=(await db('SELECT slug FROM ez_shops WHERE workspace_id=$1',[w])).rows[0];
     if(b.enabled===false&&old){
       await db('UPDATE ez_shops SET enabled=false WHERE workspace_id=$1',[w]);return {ok:true};
     }
     const slug=old?.slug||str(b.slug,52).toLowerCase();
     need(/^[a-z0-9][a-z0-9-]{2,50}[a-z0-9]$/.test(slug),'Use 4–52 letters, digits or hyphens');
     need(Array.isArray(b.products)&&b.products.length&&b.products.length<=250&&Array.isArray(b.locations)&&b.locations.length,'Choose products and locations');
     const products=b.products.map(x=>id(x)),locations=b.locations.map(x=>id(x));
     need((await db(`SELECT id FROM ez_products p WHERE p.workspace_id=$1 AND p.id=ANY($2::uuid[]) AND ${eligible}`,[w,products])).rowCount===products.length,'Select fixed-price items sold by piece without recipes or modifiers');
     need((await db('SELECT id FROM ez_branches WHERE workspace_id=$1 AND id=ANY($2::uuid[]) AND active',[w,locations])).rowCount===locations.length,'Check branches');
     await db(`INSERT INTO ez_shops VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(workspace_id)
       DO UPDATE SET enabled=excluded.enabled,intro=excluded.intro,products=excluded.products,locations=excluded.locations`,[w,slug,b.enabled===true,b.intro?str(b.intro,320):'',products,locations]);
     return {ok:true};
   });
 }
 async function orders(u,method,b,params){
   const w=u.workspace_id,br=await branchFor(u,method==='GET'?params.get('branch'):b.branch,true);
   need(u.pos||u.role!=='CASHIER','Register access required',403);
   if(method==='GET')return (await q(`SELECT id,branch_id,customer,phone,items,total,status,created_at FROM ez_pickups WHERE workspace_id=$1
     AND ($2::uuid IS NULL OR branch_id=$2) AND (status NOT IN ('Paid','Cancelled') OR (created_at>now()-interval '7 days' AND
       ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM ez_sales s WHERE s.workspace_id=$1 AND s.id=ez_pickups.sale_id AND s.cashier_id=$3))))
     ORDER BY status IN ('Paid','Cancelled'),created_at DESC LIMIT 250`,[w,br,u.pos?u.id:null])).rows;
   need(method==='POST'&&['Accepted','Ready','Cancelled'].includes(b.status));
   const result=await q(`UPDATE ez_pickups SET status=$4 WHERE workspace_id=$1 AND id=$2 AND branch_id=$3
    AND (status='New' AND $4='Accepted' OR status='Accepted' AND $4='Ready' OR status IN ('New','Accepted','Ready') AND $4='Cancelled')`,[w,id(b.id),br,b.status]);
   need(result.rowCount,'Order changed. Refresh orders.',409);
   return {ok:true};
 }
 return {store,settings,orders};
}

export async function settlePickup(db,w,br,b,sale,total,need,id){
 const r=(await db(`SELECT o.items,o.total FROM ez_pickups o JOIN ez_workspaces w ON w.id=o.workspace_id WHERE o.workspace_id=$1 AND o.branch_id=$2
   AND o.id=$3 AND o.status IN ('Accepted','Ready') AND w.status='PAID' AND lower(w.plan) IN ('business','ezermate business') FOR UPDATE OF o`,[w,br,id(b.pickup)])).rows[0];
 need(r&&!b.held&&!b.queuedBy&&Number(r.total)===total&&b.items.length===r.items.length&&r.items.every(x=>b.items.some(i=>i.product===x.id&&i.qty===x.qty)),'Check the order, quantities and original total. Refresh orders if already settled.',409);
 await db("UPDATE ez_pickups SET status='Paid',sale_id=$3 WHERE workspace_id=$1 AND id=$2",[w,b.pickup,sale]);
}
