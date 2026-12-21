import {randomUUID} from 'node:crypto';
import {warehouse} from './warehouse.mjs';
import {receiptLines} from './merchandise.mjs';

export function operations(deps){
 const {q,need,id,str,integer,admin,branchFor,register,hash,token,pw,verify,email,active,cookie,getCookie,limit}=deps;
 const documents=warehouse(deps);
 const optional=(v,n=120)=>v?.trim()?str(v,n):'';
 const owner=u=>need(u.role==='OWNER','Owner access required',403);
 const changed=r=>{need(r.rowCount,'Record unavailable or changed. Refresh and try again.',409);return {ok:true}};
 const flags=['shifts','held','clock','kitchen','display','dining','low','warn','weight','digest'];
 const ownerConfirm=async(u,b,req)=>{
  owner(u);limit(req,'confirm');
  const h=(await q('SELECT password_hash FROM ez_users WHERE id=$1',[u.id])).rows[0];
  need(typeof b.password==='string'&&b.password.length<=128&&verify(b.password,h.password_hash),'Check owner password',403);
 };
 async function pin(req,b){
  const e=email(b.email),device=hash(getCookie(req,'ez_register'));
  limit(req,'pin'+hash(device+e));limit(req,'device'+device);
  need(/^\d{6}$/.test(b.pin)&&typeof b.pin==='string','Enter six digits');
  const row=(await q(`SELECT u.id,u.pin_hash,d.id device FROM ez_users u JOIN ez_devices d ON u.workspace_id=d.workspace_id AND u.branch_id=d.branch_id
   LEFT JOIN ez_roles r ON u.workspace_id=r.workspace_id AND r.id=u.role_id
   WHERE u.email=$1 AND u.active AND u.role='CASHIER' AND (u.role_id IS NULL OR r.grants->>'pos'='true')
   AND d.digest=$2 AND NOT d.revoked AND d.expires_at>now()`,[e,device])).rows[0];
  need(verify(b.pin,row?.pin_hash||'0:'+'0'.repeat(128))&&row,'Check PIN, employee and registered device',401);
  const t=token();
  changed(await q(`INSERT INTO ez_sessions(token_hash,user_id,expires_at,device_id)
   SELECT $1,id,now()+interval '8 hours',$3 FROM ez_users WHERE id=$2 AND pin_hash=$4`,[hash(t),row.id,row.device,row.pin_hash]));
  return cookie('ez_pos_session',t,28800);
 }
 async function connect(req,path){
  const scope=path.split('/')[2],key=req.headers.authorization||'';
  const reads={
   items:'SELECT sku,name,price_cents,active FROM ez_products WHERE workspace_id=$1 ORDER BY sku',
   stock:'SELECT b.name branch,p.sku,s.qty,s.low_threshold FROM ez_stock s JOIN ez_products p ON p.workspace_id=s.workspace_id AND p.id=s.product_id JOIN ez_branches b ON b.workspace_id=s.workspace_id AND b.id=s.branch_id WHERE s.workspace_id=$1 ORDER BY b.name,p.sku',
   sales:`SELECT s.id,s.created_at,s.branch_id,s.payment,s.total_cents,r.created_at returned_at FROM ez_sales s LEFT JOIN ez_returns r ON r.workspace_id=s.workspace_id AND r.sale_id=s.id WHERE s.workspace_id=$1 ORDER BY s.created_at DESC LIMIT 1000`
  };
  need(Object.hasOwn(reads,scope)&&/^Bearer ez_[0-9a-f]{64}$/.test(key),'Invalid connection',401);
  const app=(await q(`SELECT w.*,a.id app_id,a.scopes FROM ez_apps a JOIN ez_workspaces w ON a.workspace_id=w.id
    WHERE a.digest=$1 AND a.expires_at>now() AND NOT a.revoked`,[hash(key.slice(7))])).rows[0];
  need(app&&active(app)&&app.status!=='FREE'&&app.scopes.includes(scope),'Connection unavailable',403);
  await q('UPDATE ez_apps SET last_used=now() WHERE id=$1',[app.app_id]);
  return (await q(reads[scope],[app.id])).rows;
 }
 async function messages(w,channel,sender,method,b){
  need(['support','team'].includes(channel));
  if(method==='POST')await q('INSERT INTO ez_messages(workspace_id,channel,sender,body) VALUES($1,$2,$3,$4)',[w,channel,sender,str(b.body,1000)]);
  return (await q('SELECT id,sender,body,created_at FROM ez_messages WHERE workspace_id=$1 AND channel=$2 ORDER BY id DESC LIMIT 100',[w,channel])).rows.reverse();
 }
 async function route(u,path,method,b,query,req,res){
  const w=u.workspace_id,a=method+' '+path,ok={ok:true};
  if(path.startsWith('/warehouse'))return documents(u,a,b);
  if(path==='/messages')return messages(w,query.get('channel'),u.name+' · '+u.role,method,b);
  if(a==='GET /roles'){
   admin(u);
   return (await q('SELECT id,name,grants FROM ez_roles WHERE workspace_id=$1 ORDER BY name',[w])).rows;
  }
  if(['POST /roles','PATCH /roles'].includes(a)){
   owner(u);
   const grants={pos:b.pos===true,reports:b.reports===true,customers:b.customers===true,kitchen:b.kitchen===true};
   need(Object.values(grants).some(Boolean),'Select access for this role');
   const name=str(b.name,60);
   need(!/^(owner|admin|administrator|cashier)$/i.test(name),'Use a distinctive role name');
   return register.locked(w,async db=>{
    const args=[w,method==='POST'?randomUUID():id(b.id),name,grants];
    if(method==='POST')return changed(await db('INSERT INTO ez_roles VALUES($1,$2,$3,$4)',args));
    if(!grants.pos)await canDisablePOS(db,w,'role_id',b.id);
    return changed(await db('UPDATE ez_roles SET name=$3,grants=$4 WHERE workspace_id=$1 AND id=$2',args));
   });
  }
  if(a==='PATCH /staff'){
   owner(u);
   return register.locked(w,async db=>{
    const key=id(b.id),role=b.role?id(b.role):null;
    if(role){
     const r=(await db('SELECT grants FROM ez_roles WHERE workspace_id=$1 AND id=$2',[w,role])).rows[0];
     need(r,'Unknown role');
     if(!r.grants.pos)await canDisablePOS(db,w,'id',key);
    }
    const reset=b.clear===true||!!b.pin;
    if(b.pin)need(typeof b.pin==='string'&&/^\d{6}$/.test(b.pin),'Use six digits');
    changed(await db(`UPDATE ez_users SET phone=$3,role_id=$4,pin_hash=CASE WHEN $5 THEN $6 ELSE pin_hash END
      WHERE workspace_id=$1 AND id=$2 AND role='CASHIER'`,[w,key,optional(b.phone,32),role,reset,b.pin?pw(b.pin):null]));
    if(reset)await db('DELETE FROM ez_sessions WHERE user_id=$1 AND device_id IS NOT NULL',[key]);
    return ok;
   });
  }
  if(path==='/devices'||path==='/apps'){
   owner(u);
   const apps=path==='/apps',table=apps?'ez_apps':'ez_devices';
   if(method==='GET')return (await q(`SELECT name,id,created_at,expires_at,revoked,${apps?'scopes,last_used':'branch_id'} FROM ${table} WHERE workspace_id=$1 ORDER BY created_at DESC`,[w])).rows;
   if(method==='PATCH')return changed(await q(`UPDATE ${table} SET revoked=true WHERE workspace_id=$1 AND id=$2`,[w,id(b.id)]));
   await ownerConfirm(u,b,req);
   const key=(apps?'ez_':'')+token(),v=[w,randomUUID(),str(b.name,80),hash(key)];
   if(apps){
    const scopes=['items','stock','sales'].filter(k=>b[k]===true);
    need(scopes.length,'Choose at least one read permission');
    await q(`INSERT INTO ez_apps(workspace_id,id,name,digest,scopes,expires_at) VALUES($1,$2,$3,$4,$5,now()+$6::int*interval '1 day')`,[...v,scopes,integer(b.days,1,90)]);
    return {key};
   }
   const br=await branchFor(u,b.branch);
   await q('INSERT INTO ez_devices(workspace_id,id,name,digest,branch_id) VALUES($1,$2,$3,$4,$5)',[...v,br]);
   res.setHeader('Set-Cookie',cookie('ez_register',key,90*86400));
   return ok;
  }
  if(a==='PATCH /settings'){
   owner(u);
   return register.locked(w,async(db,{preferences:old})=>{
    const prefs=Object.fromEntries(flags.map(k=>[k,b[k]===true]));
    need(u.tier!=='Free'||!prefs.clock||old.clock,'Time clock requires Pro',403);
    prefs.payments=['CASH','GCASH','CARD','OTHER'].filter(k=>b[k]===true);
    need(prefs.payments.length,'Enable at least one payment type');
    prefs.footer=optional(b.footer,160);
    need(!/[\x00-\x1f\x7f]/.test(prefs.footer),'Use plain receipt text');
    need(!prefs.digest||process.env.RESEND_API_KEY,'Email delivery is not configured',409);
    for(const [k,sql] of Object.entries({clock:'ez_punches WHERE ended IS NULL',held:'ez_held WHERE true',shifts:'ez_shifts WHERE ended IS NULL'})){
     if(!prefs[k]&&old[k]!==false)need(!(await db('SELECT 1 FROM '+sql+' AND workspace_id=$1 LIMIT 1',[w])).rowCount,'Close outstanding '+k+' entries first',409);
    }
    if(!prefs.kitchen&&old.kitchen)need(!(await db('SELECT 1 FROM ez_sales s LEFT JOIN ez_returns r ON s.workspace_id=r.workspace_id AND s.id=r.sale_id WHERE s.workspace_id=$1 AND s.kitchen IS NOT NULL AND r.sale_id IS NULL LIMIT 1',[w])).rowCount,'Finish pending kitchen orders first',409);
    await db('UPDATE ez_workspaces SET preferences=$2 WHERE id=$1',[w,prefs]);
    return prefs;
   });
  }
  if(a==='GET /clock')return (await q(`SELECT t.id,t.user_id,u.name,t.started,t.ended,round(extract(epoch FROM coalesce(t.ended,now())-t.started)/3600,2) hours
    FROM ez_punches t JOIN ez_users u ON u.id=t.user_id WHERE t.workspace_id=$1 AND ($2::uuid IS NULL OR t.user_id=$2)
    ORDER BY t.ended IS NULL DESC,t.started DESC LIMIT 1000`,[w,u.role==='CASHIER'?u.id:null])).rows;
  if(a==='POST /clock')return register.locked(w,async(db,{preferences})=>{
   need(preferences.clock,'Time clock is disabled',403);
   if(b.end)return changed(await db('UPDATE ez_punches SET ended=now() WHERE workspace_id=$1 AND user_id=$2 AND id=$3 AND ended IS NULL',[w,u.id,id(b.end)]));
   return changed(await db('INSERT INTO ez_punches(workspace_id,id,user_id) VALUES($1,$2,$3)',[w,randomUUID(),u.id]));
  });
  if(path==='/kitchen'){
   need(u.preferences.kitchen&&(u.role!=='CASHIER'||u.grants?.kitchen||u.pos),'Kitchen unavailable',403);
   const br=await branchFor(u,query.get('branch'),true);
   if(method==='GET'){
    const rows=(await q(`SELECT s.id,s.created_at,s.kitchen,s.dining,b.name branch,
     json_agg(json_build_object('name',i.name,'qty',i.qty,'snapshot',i.snapshot,'unit_cents',i.unit_cents)) lines
     FROM ez_sales s JOIN ez_sale_items i ON s.workspace_id=i.workspace_id AND s.id=i.sale_id
     JOIN ez_branches b ON b.workspace_id=s.workspace_id AND b.id=s.branch_id
     LEFT JOIN ez_returns r ON s.workspace_id=r.workspace_id AND s.id=r.sale_id
     WHERE s.workspace_id=$1 AND ($2::uuid IS NULL OR s.branch_id=$2) AND s.kitchen IS NOT NULL AND r.sale_id IS NULL
     GROUP BY s.workspace_id,s.id,b.name ORDER BY s.created_at`,[w,br])).rows;
    return rows.map(({lines,...r})=>({...r,items:receiptLines(lines).map(({name,qty,options,unit})=>({name,qty,options,unit}))}));
   }
   const steps=['New','Preparing','Ready'];
   need(steps.includes(b.state));
   return changed(await q('UPDATE ez_sales SET kitchen=$5 WHERE workspace_id=$1 AND ($2::uuid IS NULL OR branch_id=$2) AND id=$3 AND kitchen=$4',[w,br,id(b.id),b.state,steps[steps.indexOf(b.state)+1]||null]));
  }
 }
 async function canDisablePOS(db,w,column,key){
  const open=await db(`SELECT 1 FROM ez_users u WHERE workspace_id=$1 AND u.${column}=$2 AND
   (EXISTS(SELECT 1 FROM ez_shifts WHERE cashier_id=u.id AND ended IS NULL) OR EXISTS(SELECT 1 FROM ez_held WHERE cashier_id=u.id))`,[w,key]);
  need(!open.rowCount,'Close shifts and held tickets before removing POS access',409);
 }
 return {route,pin,connect,messages};
}

// Daily opt-in summary. Claim the local day before delivery across replicas.
export async function sendStockDigest(q,active){
 const workspaces=(await q(`SELECT w.* FROM ez_workspaces w JOIN ez_users u ON w.id=u.workspace_id AND u.role='OWNER' AND u.active
  WHERE w.preferences->>'digest'='true' AND w.email_reviewed_at IS NOT NULL
  AND (now() AT TIME ZONE 'Asia/Manila')::time >= '08:00' AND NOT EXISTS
  (SELECT 1 FROM ez_stock_digest d WHERE d.workspace_id=w.id AND d.day=(now() AT TIME ZONE 'Asia/Manila')::date)`)).rows;
 for(const w of workspaces.filter(active)){
  const rows=(await q(`SELECT b.name branch,p.name,p.sku,coalesce(s.qty,0) qty FROM ez_products p
   JOIN ez_branches b ON p.workspace_id=b.workspace_id AND b.active
   LEFT JOIN ez_stock s ON s.workspace_id=p.workspace_id AND s.product_id=p.id AND s.branch_id=b.id
   WHERE p.workspace_id=$1 AND p.active AND p.track_stock AND coalesce(s.qty,0)<=coalesce(s.low_threshold,0) ORDER BY 1,2`,[w.id])).rows;
  if(!rows.length)continue;
  const claim=(await q(`INSERT INTO ez_stock_digest VALUES($1,(now() AT TIME ZONE 'Asia/Manila')::date) ON CONFLICT DO NOTHING RETURNING day::text`,[w.id])).rows[0];
  if(!claim)continue;
  try{
   const r=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(12000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.RESEND_API_KEY,'Idempotency-Key':'low-'+w.id+'-'+claim.day},
    body:JSON.stringify({from:process.env.CONTACT_FROM||'EzerMate Systems <notifications@ezermatesystems.com>',to:[w.owner_email],
     subject:'Ezermate · '+rows.length+' low stock alerts',text:rows.map(p=>p.branch+' · '+p.name+' ('+p.sku+') · '+Number(p.qty)+' remaining').join('\n')})});
   if(!r.ok)throw Error();
  }catch{
   console.error('Daily stock summary could not be delivered');
   await q('DELETE FROM ez_stock_digest WHERE workspace_id=$1 AND day=$2',[w.id,claim.day]);
  }
 }
}
