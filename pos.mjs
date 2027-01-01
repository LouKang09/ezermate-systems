import {growth} from './growth.mjs';
import {expiredQty} from './lots.mjs';
import {assistant} from './assistant.mjs';
import {operations,sendStockDigest} from './operations.mjs';
import {receiptLines,validArtwork,priceCatalog} from './merchandise.mjs';
import {retail} from './retail.mjs';
import pg from 'pg';
import {randomUUID,randomBytes,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const pool=process.env.POS_DATABASE_URL?new pg.Pool({connectionString:process.env.POS_DATABASE_URL,max:10}):null;
pool?.on('error', err=>console.error('Idle database connection error:',err.code||err.name));
const hash=v=>createHash('sha256').update(v).digest('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&timingSafeEqual(Buffer.from(hash(a),'hex'),Buffer.from(hash(b),'hex'));
const token=()=>randomBytes(32).toString('hex');
const pw=v=>{const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(v,salt,64).toString('hex')};
function verify(v,h){try{const [s,k]=h.split(':');return timingSafeEqual(scryptSync(v,s,64),Buffer.from(k,'hex'))}catch{return false}}
const error=(status,message)=>Object.assign(new Error(message),{status});
function need(ok,msg='Invalid input',status=400){if(!ok)throw error(status,msg)}
function str(v,max=120){need(typeof v==='string'&&v.trim().length>0&&v.trim().length<=max);return v.trim()}
const email=v=>{v=str(v,180).toLowerCase();need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),'Invalid email');return v};
const pass=v=>{need(typeof v==='string'&&v.length>=12&&v.length<=128,'Password must contain 12–128 characters');return v};
const id=v=>{need(typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),'Invalid record ID');return v};
const integer=(v,min=0,max=100000000)=>{need(Number.isSafeInteger(v)&&v>=min&&v<=max,'Invalid quantity or amount');return v};
const color=v=>/^#[0-9a-f]{6}$/i.test(v||'')?v:'#237650';
const active=w=>w.access_enabled===true&&w.application_status==='APPROVED'&&(w.status==='FREE'||(['TRIAL','PAID'].includes(w.status)&&w.expires_at&&new Date(w.expires_at)>new Date()));
// Keep all existing trial and custom paid agreements on Pro unless Business is explicitly assigned.
const tierOf=w=>w.status==='FREE'?'Free':w.status==='PAID'&&/^(ezermate )?business$/i.test(w.plan)?'Business':'Pro';
const q=(s,p=[])=>pool.query(s,p);
async function tx(fn){const c=await pool.connect();try{await c.query('BEGIN');const r=await fn((s,p=[])=>c.query(s,p));await c.query('COMMIT');return r}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}}
let ready=false;
export async function initPos(){if(!pool)return;await q(await readFile(new URL('./pos-schema.sql',import.meta.url),'utf8'));ready=true;
 if(process.env.RESEND_API_KEY){
   const run=()=>commercial.sendReports().catch(()=>console.error('Scheduled delivery unavailable'));
   setInterval(run,300000).unref();
 }
 if(process.env.RESEND_API_KEY)setInterval(()=>sendStockDigest(q,active).catch(()=>console.error('Stock digest failed')),900000).unref();
}
export const posReady=()=>ready;
export async function recordInquiry({name,business,email,service,message}){
 if(!ready)return false;
 await q('INSERT INTO ez_inquiries(id,name,business,email,service,message) VALUES($1,$2,$3,$4,$5,$6)',
   [randomUUID(),name,business,email,service,message]);
 return true;
}
function send(res,status,data,cookie){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...(cookie?{'Set-Cookie':cookie}:{})});res.end(JSON.stringify(data))}
function cookie(name,v,age=43200){return name+'='+v+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+age}
function getCookie(req,name){return (req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1)||''}
async function body(req){need((req.headers['content-type']||'').startsWith('application/json'),'JSON required',415);let bytes=0;const chunks=[];for await(const c of req){bytes+=c.length;need(bytes<=(req.url.endsWith('/import')?262144:65536),'Request too large',413);chunks.push(c)}try{const b=JSON.parse(Buffer.concat(chunks));need(b&&typeof b==='object'&&!Array.isArray(b));return b}catch{throw error(400,'Invalid JSON')}}
const limits=new Map();
function limit(req,key){const now=Date.now(),k=key+':'+String(req.socket.remoteAddress);if(limits.size>5000)for(const [i,v] of limits)if(v.until<now)limits.delete(i);const prev=limits.get(k);const strict=key==='platform';const v=prev&&prev.until>now?prev:{n:0,until:now+(strict?900000:600000)};v.n++;limits.set(k,v);need(v.n<=(strict?5:40),strict?'Too many sign-in attempts. Try again in 15 minutes.':'Too many attempts. Try again later.',429)}
function origin(req){const o=req.headers.origin;need(o&&['https://ezermatesystems.com','https://www.ezermatesystems.com',process.env.POS_PUBLIC_ORIGIN].includes(o),'Origin not allowed',403);need(req.headers['x-ez-pos']==='1','Invalid request',403)}
async function auth(req){const t=getCookie(req,'ez_pos_session');need(/^[a-f0-9]{64}$/.test(t),'Sign in required',401);const r=await q('SELECT u.id,u.workspace_id,u.email,u.name,u.role,u.branch_id,u.discount_limit,u.allow_returns,u.guide_steps,w.points_rate,w.name AS business,w.status,w.plan,w.expires_at,w.access_enabled,w.application_status,w.subscription_cents,w.appearance,w.preferences,u.restricted,r.name role_name,r.grants,u.role_id,s.device_id FROM ez_sessions s JOIN ez_users u ON u.id=s.user_id JOIN ez_workspaces w ON w.id=u.workspace_id LEFT JOIN ez_roles r ON r.workspace_id=u.workspace_id AND r.id=u.role_id LEFT JOIN ez_devices d ON d.id=s.device_id AND d.workspace_id=u.workspace_id AND d.branch_id=u.branch_id WHERE (s.device_id IS NULL OR (NOT d.revoked AND d.expires_at>now() AND (u.role_id IS NULL OR r.grants->>\'pos\'=\'true\'))) AND s.token_hash=$1 AND s.expires_at>now() AND u.active',[hash(t)]);need(r.rowCount===1,'Sign in required',401);const u=r.rows[0];u.pos=u.role==='CASHIER'&&(!u.role_id||u.grants?.pos===true);
 if(u.device_id)u.grants={pos:true};
 u.tier=tierOf(u);return u}
async function platform(req){const t=getCookie(req,'ez_platform_session'),k=process.env.POS_PLATFORM_ADMIN_KEY;need(k&&k.length>=8,'Configure POS_PLATFORM_ADMIN_KEY in Railway (minimum 8 characters)',503);need(/^[a-f0-9]{64}$/.test(t),'Platform sign-in required',401);const r=await q('SELECT 1 FROM ez_platform_sessions WHERE token_hash=$1 AND key_hash=$2 AND expires_at>now()',[hash(t),hash(k)]);need(r.rowCount,'Platform sign-in required',401)}
const admin=u=>need(['OWNER','ADMIN'].includes(u.role),'Administrator access required',403);
async function branchFor(u,value,allowAll=false,query=q){if(u.role==='CASHIER'){need(!value||value===u.branch_id,'Branch access denied',403);value=u.branch_id}if(!value&&allowAll)return null;value=id(value);const r=await query('SELECT id FROM ez_branches WHERE workspace_id=$1 AND id=$2 AND active',[u.workspace_id,value]);need(r.rowCount,'Branch not found',404);return value}
const register=retail({q,tx,need,id,str,integer,admin,branchFor,color});
const commercial=growth({q,tx,need,str,id,integer,admin,active,tierOf,register,branchFor,hash,token,email,pass,pw});
const ezer=assistant({localAnswer:commercial.localAnswer,q,tx,need,str,id,integer,active,tierOf,register,branchFor});
const ops=operations({q,need,id,str,integer,admin,branchFor,register,hash,token,verify,active,limit});
async function scoped(req,res,path){
 const method=req.method;if(!['GET','POST','PATCH'].includes(method))throw error(405,'Method not allowed');if(method!=='GET')origin(req);
 const b=method==='GET'?{}:await body(req),url=new URL(req.url,'http://localhost'),query=url.searchParams;
 if(method==='POST'&&['/forgot','/reset'].includes(path)){
   limit(req,'recovery');return send(res,200,await commercial.recover(path,b));
 }
 if(path==='/store'){
   if(method!=='GET')limit(req,'pickup');
   return send(res,200,await commercial.store(method,query,b));
 }
 if(path==='/pin'||path==='/devices')throw error(410,'Register sign-in has been retired. Sign in with email and password.');
 if(method==='GET'&&path.startsWith('/connect/'))return send(res,200,await ops.connect(req,path));
 if(path==='/offer'&&method==='GET'){
   const result=await q('SELECT monthly_cents,details,revision FROM ez_pos_offer WHERE singleton');
   return send(res,200,result.rows[0]);
 }
 if(path==='/register'&&method==='POST'){limit(req,'register');const e=email(b.email),name=str(b.name),business=str(b.business),password=pw(pass(b.password)),w=randomUUID(),u=randomUUID();const phone=b.phone?str(b.phone,32):null;need(!phone||/^[+0-9 ()-]{7,32}$/.test(phone),'Invalid phone number');await tx(async query=>{await query('INSERT INTO ez_workspaces(id,name,owner_email,owner_phone,requested_plan) VALUES($1,$2,$3,$4,$5)',[w,business,e,phone,b.trial===true?'30-day trial':null]);await query("INSERT INTO ez_users(id,workspace_id,email,name,password_hash,role) VALUES($1,$2,$3,$4,$5,'OWNER')",[u,w,e,name,password])});return send(res,201,{message:'Account submitted for platform approval. No business records have been created.'})}
 if(path==='/login'&&method==='POST'){limit(req,'login');const e=email(b.email);need(typeof b.password==='string'&&b.password.length<=128,'Invalid credentials',401);const r=await q('SELECT id,password_hash,active FROM ez_users WHERE email=$1',[e]);const u=r.rows[0];const ok=verify(b.password,u?.password_hash||'00000000000000000000000000000000:'+ '0'.repeat(128));need(u?.active&&ok,'Invalid credentials',401);const t=token();await q("INSERT INTO ez_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '12 hours')",[hash(t),u.id]);return send(res,200,{ok:true},cookie('ez_pos_session',t))}
 if(path==='/platform/login'&&method==='POST'){limit(req,'platform');const k=process.env.POS_PLATFORM_ADMIN_KEY;need(k&&k.length>=8,'Configure a platform administrator key of at least 8 characters in Railway',503);need(typeof b.key==='string'&&b.key.length>=8&&equal(k,b.key),'Invalid administrator key',401);const t=token();await q("INSERT INTO ez_platform_sessions VALUES($1,now()+interval '4 hours',$2)",[hash(t),hash(k)]);return send(res,200,{ok:true},cookie('ez_platform_session',t,14400))}
 if(path.startsWith('/platform/')){await platform(req);if(path==='/platform/logout'&&method==='POST'){await q('DELETE FROM ez_platform_sessions WHERE token_hash=$1',[hash(getCookie(req,'ez_platform_session'))]);return send(res,200,{ok:true},cookie('ez_platform_session','',0))}
 if(path==='/platform/assistant')return send(res,200,await ezer.platform(method,b));
 if(path==='/platform/messages')return send(res,200,await ops.messages(id(query.get('workspace')),'support','Ezermate support',method,b));
 if(path==='/platform/threads'&&method==='GET')return send(res,200,(await q("SELECT m.workspace_id,w.name,max(m.created_at) latest FROM ez_messages m JOIN ez_workspaces w ON w.id=m.workspace_id WHERE channel='support' GROUP BY m.workspace_id,w.name ORDER BY latest DESC")).rows);
 if(path==='/platform/offer'&&method==='PATCH'){
   const monthly=b.monthly===null?null:integer(b.monthly,1,1000000000);
   const details=b.details?str(b.details,400):'';
   need(monthly===null||details,'Describe what is included in this rate');
   const r=await q(`UPDATE ez_pos_offer SET monthly_cents=$1,details=$2,revision=revision+1,updated_at=now()
     WHERE singleton AND revision=$3 RETURNING revision`,[monthly,details,integer(b.revision)]);
   need(r.rowCount,'The website offer has changed. Refresh and review the latest amount.',409);
   return send(res,200,{ok:true});
 }
 if(path==='/platform/quotes'&&method==='GET'){
   const r=await q(`SELECT revision,monthly_cents,setup_cents,details,to_char(valid_until,'YYYY-MM-DD') AS valid_until,created_at
     FROM ez_inquiry_quotes WHERE inquiry_id=$1 ORDER BY revision DESC`,[id(query.get('id'))]);
   return send(res,200,r.rows);
 }
 if(path==='/platform/quotes'&&method==='POST'){
   const inquiry=id(b.id),monthly=integer(b.monthly,1,1000000000),setup=integer(b.setup,0,1000000000);
   const details=str(b.details,1600),expiry=str(b.validUntil,10),revision=integer(b.revision);
   const iso=new Date(expiry+'T00:00:00Z');
   need(/^\d{4}-\d\d-\d\d$/.test(expiry)&&Number.isFinite(+iso)&&iso.toISOString().slice(0,10)===expiry,'Invalid date');
   await tx(async query=>{
     const lead=await query("SELECT status,($2::date >= (now() AT TIME ZONE 'Asia/Manila')::date) AS valid FROM ez_inquiries WHERE id=$1 FOR UPDATE",[inquiry,expiry]);
     need(lead.rowCount,'Inquiry not found',404);
     need(lead.rows[0].valid,'Please select today or a future date');
     need(lead.rows[0].status===b.previous,'Status changed. Refresh and check this inquiry.',409);
     need(!['Won','Closed'].includes(b.previous),'Reopen this inquiry before revising the quote');
     const latest=await query('SELECT COALESCE(MAX(revision),0) AS version FROM ez_inquiry_quotes WHERE inquiry_id=$1',[inquiry]);
     need(latest.rows[0].version===revision,'A newer quotation exists. Reopen the inquiry.',409);
     await query(`INSERT INTO ez_inquiry_quotes(inquiry_id,revision,monthly_cents,setup_cents,details,valid_until)
       VALUES($1,$2,$3,$4,$5,$6)`,[inquiry,revision+1,monthly,setup,details,expiry]);
     await query("UPDATE ez_inquiries SET status='Quoted' WHERE id=$1",[inquiry]);
   });
   return send(res,201,{ok:true});
 }
 if(path==='/platform/inquiries'&&method==='GET'){
   const rows=await q('SELECT id,created_at,name,business,email,service,message,status FROM ez_inquiries ORDER BY created_at DESC LIMIT 1000');
   return send(res,200,rows.rows);
 }
 if(path==='/platform/inquiries'&&method==='PATCH'){
   need(['New','Contacted','Quoted','Won','Closed'].includes(b.status),'Invalid inquiry status');
   const result=await q('UPDATE ez_inquiries SET status=$2 WHERE id=$1 AND status=$3',[id(b.id),b.status,str(b.previous)]);
   need(result.rowCount,'Inquiry changed. Refresh before updating.',409);
   return send(res,200,{ok:true});
 }
 if(path==='/platform/accounts'&&method==='GET'){
 const rows=(await q(`SELECT w.*,u.name AS owner_name,u.active AS owner_active,
 (SELECT count(*) FROM ez_branches b WHERE b.workspace_id=w.id AND b.active) AS branches,
 (SELECT count(*) FROM ez_users s WHERE s.workspace_id=w.id) AS user_count
 FROM ez_workspaces w LEFT JOIN ez_users u ON u.workspace_id=w.id AND u.role='OWNER' ORDER BY w.created_at DESC`)).rows;
 return send(res,200,rows.map(a=>({...a,access:!!active(a)&&a.owner_active===true})))}
 if(path==='/platform/history'&&method==='GET')return send(res,200,(await q('SELECT * FROM ez_subscription_audit WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 100',[id(query.get('workspace'))])).rows);
 if(path==='/platform/detail'&&method==='GET'){
 const w=id(query.get('workspace'));
 const [account,branches,users,payments]=await Promise.all([q('SELECT id FROM ez_workspaces WHERE id=$1',[w]),q('SELECT id,name,address,active FROM ez_branches WHERE workspace_id=$1 ORDER BY name',[w]),q('SELECT u.id,u.name,u.email,u.role,u.active,b.name AS branch FROM ez_users u LEFT JOIN ez_branches b ON b.workspace_id=u.workspace_id AND b.id=u.branch_id WHERE u.workspace_id=$1 ORDER BY u.created_at',[w]),q('SELECT * FROM ez_subscription_payments WHERE workspace_id=$1 ORDER BY paid_at DESC LIMIT 100',[w])]);
 need(account.rowCount,'Account not found',404);return send(res,200,{branches:branches.rows,users:users.rows,payments:payments.rows})}
 if(path==='/platform/review'&&method==='PATCH'){
 const w=id(b.workspace),decision=str(b.decision),remarks=str(b.remarks,500);
 need(['APPROVED','REJECTED','PENDING'].includes(decision),'Invalid review decision');
 await tx(async query=>{
 const old=(await query('SELECT application_status,email_reviewed_at FROM ez_workspaces WHERE id=$1 FOR UPDATE',[w])).rows[0];need(old,'Workspace not found',404);
 const verified=b.emailReviewed===true?new Date():old.email_reviewed_at;
 need(decision!=='APPROVED'||verified,'Confirm owner email manually before approving');
 await query('UPDATE ez_workspaces SET application_status=$2,email_reviewed_at=$3,reviewed_at=now(),review_note=$4 WHERE id=$1',[w,decision,verified,remarks]);
 await query('INSERT INTO ez_platform_audit(id,workspace_id,action,remarks) VALUES($1,$2,$3,$4)',[randomUUID(),w,'APPLICATION_'+decision,remarks]);
 });return send(res,200,{ok:true})}
 if(path==='/platform/access'&&method==='PATCH'){
 const w=id(b.workspace),remarks=str(b.remarks,500);need(typeof b.enabled==='boolean','Invalid access status');
 await tx(async query=>{const r=await query('UPDATE ez_workspaces SET access_enabled=$2 WHERE id=$1 RETURNING id',[w,b.enabled]);need(r.rowCount,'Workspace not found',404);
 await query('INSERT INTO ez_platform_audit(id,workspace_id,action,remarks) VALUES($1,$2,$3,$4)',[randomUUID(),w,b.enabled?'ACCESS_ENABLED':'ACCESS_DISABLED',remarks])});
 return send(res,200,{ok:true})}
 if(path==='/platform/user-access'&&method==='PATCH'){
 const w=id(b.workspace),uid=id(b.user),remarks=str(b.remarks,500);need(typeof b.enabled==='boolean','Invalid user access');
 await tx(async query=>{const r=await query("UPDATE ez_users SET active=$3 WHERE workspace_id=$1 AND id=$2 AND role<>'OWNER' RETURNING id",[w,uid,b.enabled]);need(r.rowCount,'Staff account not found or protected',404);
 if(!b.enabled)await query('DELETE FROM ez_sessions WHERE user_id=$1',[uid]);
 await query('INSERT INTO ez_platform_audit(id,workspace_id,action,remarks) VALUES($1,$2,$3,$4)',[randomUUID(),w,b.enabled?'STAFF_ENABLED':'STAFF_DISABLED',uid+' · '+remarks])});return send(res,200,{ok:true})}
 if(path==='/platform/subscription'&&method==='PATCH'){
 const w=id(b.workspace),status=str(b.status),plan=str(b.plan,80),remarks=str(b.remarks,500),amount=integer(b.amount,0,1000000000);
 need(['PENDING','FREE','TRIAL','PAID','UNPAID','HOLD'].includes(status),'Invalid status');
 if(status==='FREE')need(amount===0&&plan==='Ezermate Free'&&!b.expiresAt,'Free access has no fee or expiry');
 if(status==='PAID')need(!/^(ezermate )?free$/i.test(plan),'Select Free status for a free account');
 let expires=b.expiresAt?new Date(b.expiresAt):null;if(status==='TRIAL'&&!expires)expires=new Date(Date.now()+30*86400000);
 need(!expires||Number.isFinite(+expires),'Invalid expiration');if(['TRIAL','PAID'].includes(status))need(expires&&expires>new Date(),'Active status requires a future expiry');
 await tx(async query=>{const r=await query('SELECT status,application_status,plan,subscription_cents,expires_at FROM ez_workspaces WHERE id=$1 FOR UPDATE',[w]);need(r.rowCount,'Workspace not found',404);const old=r.rows[0];
 need(!['FREE','TRIAL','PAID'].includes(status)||old.application_status==='APPROVED','Approve the business application before activating a subscription',409);
 if(status==='FREE')need((await query('SELECT id FROM ez_branches WHERE workspace_id=$1 AND active LIMIT 2',[w])).rowCount<=1,'Free supports one active branch. Keep Pro or Business for multiple locations.',409);
 await query('UPDATE ez_workspaces SET status=$2,plan=$3,expires_at=$4,subscription_cents=$5 WHERE id=$1',[w,status,plan,expires,amount]);
 await query('INSERT INTO ez_subscription_audit(id,workspace_id,old_status,new_status,plan,expires_at,remarks) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),w,old.status,status,plan,expires,remarks]);
 await query('INSERT INTO ez_platform_audit(id,workspace_id,action,remarks) VALUES($1,$2,$3,$4)',[randomUUID(),w,'SUBSCRIPTION_UPDATED',old.plan+' / '+old.status+' → '+plan+' / '+status+'; amount '+old.subscription_cents+' → '+amount+' centavos; '+remarks]);
 });return send(res,200,{ok:true})}
 if(path==='/platform/payments'&&method==='POST'){
 const w=id(b.workspace),amount=integer(b.amount,1,1000000000),method=str(b.method),reference=str(b.reference,120),remarks=str(b.remarks,500),paid=new Date(b.paidAt);
 need(b.verified===true,'Confirm the payment was received before recording');
 need(['CASH','GCASH','BANK','CARD','OTHER'].includes(method),'Invalid payment method');need(typeof b.paidAt==='string'&&Number.isFinite(+paid)&&paid<=new Date(),'Invalid payment date');
 await tx(async query=>{const a=(await query('SELECT plan,application_status FROM ez_workspaces WHERE id=$1 FOR UPDATE',[w])).rows[0];need(a,'Workspace not found',404);need(a.application_status==='APPROVED','Approve account before recording payment',409);
 await query('INSERT INTO ez_subscription_payments(id,workspace_id,plan,amount_cents,method,reference,paid_at,remarks) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[randomUUID(),w,a.plan,amount,method,reference,paid,remarks]);
 await query('INSERT INTO ez_platform_audit(id,workspace_id,action,remarks) VALUES($1,$2,$3,$4)',[randomUUID(),w,'PAYMENT_RECORDED',method+' · '+reference+' · '+amount+' centavos · '+remarks]);
 });return send(res,201,{ok:true})}
 if(path==='/platform/payments'&&method==='GET'){
 const rows=(await q('SELECT p.*,w.name AS business FROM ez_subscription_payments p JOIN ez_workspaces w ON w.id=p.workspace_id ORDER BY p.paid_at DESC LIMIT 1000')).rows;
 return send(res,200,rows)}
 if(path==='/platform/audit'&&method==='GET')return send(res,200,(await q('SELECT a.*,w.name AS business FROM ez_platform_audit a JOIN ez_workspaces w ON w.id=a.workspace_id ORDER BY a.created_at DESC LIMIT 500')).rows);
 if(path==='/platform/summary'&&method==='GET'){
 const [counts,payments,daily]=await Promise.all([
 q(`SELECT count(*) AS total,count(*) FILTER(WHERE application_status='PENDING') AS pending,
 count(*) FILTER(WHERE application_status='APPROVED' AND access_enabled AND status='TRIAL' AND expires_at>now()) AS trials,
 count(*) FILTER(WHERE application_status='APPROVED' AND access_enabled AND status='PAID' AND expires_at>now()) AS paid,
 count(*) FILTER(WHERE application_status='APPROVED' AND access_enabled AND (status='FREE' OR (status IN ('TRIAL','PAID') AND expires_at>now()))) AS active,
 COALESCE(sum(subscription_cents) FILTER(WHERE application_status='APPROVED' AND (status='UNPAID' OR (status IN ('TRIAL','PAID') AND expires_at<=now()))),0) AS due
 FROM ez_workspaces`),
 q(`SELECT COALESCE(sum(amount_cents),0) AS lifetime,COALESCE(sum(amount_cents) FILTER(WHERE paid_at>=date_trunc('month',now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila'),0) AS month FROM ez_subscription_payments`),
 q(`SELECT to_char(paid_at AT TIME ZONE 'Asia/Manila','YYYY-MM-DD') AS day,sum(amount_cents) AS amount FROM ez_subscription_payments WHERE paid_at>=now()-interval '30 days' GROUP BY day ORDER BY day`)
 ]);return send(res,200,{...counts.rows[0],...payments.rows[0],daily:daily.rows})}
 throw error(404,'Not found')}
 const u=await auth(req),w=u.workspace_id;
 if(path==='/me'&&method==='GET')return send(res,200,{...u,access:!!active(u),assistant:active(u)?await ezer.status(u):null});
 if(path==='/logout'&&method==='POST'){await q('DELETE FROM ez_sessions WHERE token_hash=$1',[hash(getCookie(req,'ez_pos_session'))]);return send(res,200,{ok:true},cookie('ez_pos_session','',0))}
 need(active(u),'Account access, application or subscription is blocked. Contact Ezermate.',403);
 if(path.startsWith('/growth/'))return send(res,200,await commercial.route(u,path,method,b,query));
 if(path==='/guide'&&method==='POST'){
   need(Array.isArray(b.lessons)&&b.lessons.length>0&&b.lessons.length<=40&&b.lessons.every(k=>typeof k==='string'&&/^[a-z0-9-]{1,48}$/.test(k)),'Invalid lessons');
   await q('UPDATE ez_users SET guide_steps=ARRAY(SELECT DISTINCT unnest(guide_steps||$3::text[])) WHERE workspace_id=$1 AND id=$2',[w,u.id,b.lessons]);
   return send(res,200,{ok:true});
 }
 if(u.tier==='Free'){
   const premium=path==='/insights'||path==='/transfer'||(path.startsWith('/warehouse')&&method==='POST')||
     (path==='/apps'&&method==='POST')||(path==='/clock'&&method==='POST'&&!b.end);
   need(!premium,'Upgrade to Pro to use this feature. See Account for details.',403);
 }
 if(path==='/upgrade'&&method==='POST'){
   need(u.role==='OWNER','Owner access required',403);
   need(b.to==='Business'&&u.tier!=='Business'||b.to==='Pro'&&(u.status==='FREE'||u.status==='TRIAL'),'Choose an available upgrade');
   const service='Ezermate '+b.to+' upgrade';
   await tx(async db=>{
     await db('SELECT id FROM ez_workspaces WHERE id=$1 FOR UPDATE',[w]);
     const existing=await db("SELECT id FROM ez_inquiries WHERE email=$1 AND service=$2 AND status='New'",[u.email,service]);
     if(!existing.rowCount)await db('INSERT INTO ez_inquiries(id,name,business,email,service,message) VALUES($1,$2,$3,$4,$5,$6)',
       [randomUUID(),u.name,u.business,u.email,service,'Requested from '+u.tier+' · '+u.status+'. '+(b.note?str(b.note,350):'')]);
   });
   return send(res,200,{ok:true});
 }
 if(path==='/goals'){
   admin(u);
   need(u.tier==='Business','Branch targets require Ezermate Business.',403);
   if(method==='PATCH'){
     need(u.role==='OWNER','Only the owner can change targets',403);
     const saved=await q('UPDATE ez_branches SET monthly_goal=$3 WHERE workspace_id=$1 AND id=$2 AND active',[w,id(b.branch),integer(b.goal,0,100000000000)]);
     need(saved.rowCount,'Branch not found',404);
     return send(res,200,{ok:true});
   }
   need(method==='GET','Invalid method',405);
   const month="(date_trunc('month',now() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila')";
   const rows=(await q(`WITH events AS (
     SELECT branch_id,total_cents amount FROM ez_sales WHERE workspace_id=$1 AND created_at>=${month}
     UNION ALL
     SELECT s.branch_id,-s.total_cents FROM ez_returns r JOIN ez_sales s ON s.workspace_id=r.workspace_id AND s.id=r.sale_id
       WHERE r.workspace_id=$1 AND r.created_at>=${month})
     SELECT b.id,b.name,b.monthly_goal,COALESCE(SUM(e.amount),0) net,
      to_char(now() AT TIME ZONE 'Asia/Manila','YYYY-MM-DD') today
     FROM ez_branches b LEFT JOIN events e ON e.branch_id=b.id WHERE b.workspace_id=$1 AND b.active
     GROUP BY b.id,b.name,b.monthly_goal ORDER BY b.name`,[w])).rows;
   return send(res,200,rows);
 }
 if(u.role==='CASHIER'&&!u.pos)need(['/catalog','/receipt','/clock','/messages','/kitchen','/insights','/members','/members/history','/members/import'].includes(path)&&(!path.startsWith('/members')||u.grants?.customers),'POS access required',403);
 if(path.startsWith('/assistant/'))return send(res,200,await ezer.route(u,path,method,b));
 const extra=await ops.route(u,path,method,b,query,req,res);
 if(extra!==undefined)return send(res,200,extra);
 const operation=await register(u,path,method,b,query);
 if(operation!==undefined)return send(res,path==='/products'&&method==='POST'?201:200,operation);
 if(path==='/appearance'&&method==='PATCH'){
  need(u.role==='OWNER','Only the business owner can edit appearance',403);
  const validColor=(v)=>{need(typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v),'Invalid theme color');return v.toLowerCase()};
  const name=b.displayName?str(b.displayName,80):'';
  const logo=b.logo||'';
  need(typeof logo==='string'&&logo.length<=48000,'Logo exceeds size limit');
  if(logo){need(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(logo),'Only PNG or JPEG logos are allowed');const [header,data]=logo.split(',');const bytes=Buffer.from(data,'base64');need(bytes.length<=36000,'Logo exceeds size limit');need(header.includes('png')?bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):bytes[0]===255&&bytes[1]===216&&bytes[2]===255,'Invalid image format')}
  need(['line','area','bar'].includes(b.chart),'Invalid chart preference');
  need(['light','dark'].includes(b.mode),'Invalid appearance mode');
  need(['inset','standard'].includes(b.layout),'Invalid sidebar layout');
  const appearance={displayName:name,logo,accent:validColor(b.accent),sidebar:validColor(b.sidebar),background:validColor(b.background),chart:b.chart,mode:b.mode,layout:b.layout};
  const updated=await q('UPDATE ez_workspaces SET appearance=$2::jsonb WHERE id=$1 RETURNING appearance',[w,JSON.stringify(appearance)]);
  return send(res,200,updated.rows[0].appearance);
 }

 if(path==='/setup'&&method==='GET'){
   admin(u);
   const r=await q(`SELECT b.id,
     EXISTS(SELECT FROM ez_users u WHERE u.workspace_id=b.workspace_id AND u.branch_id=b.id AND u.role='CASHIER' AND u.active) AS cashier,
     EXISTS(SELECT FROM ez_products p LEFT JOIN ez_stock s ON s.workspace_id=p.workspace_id AND s.product_id=p.id AND s.branch_id=b.id
       WHERE p.workspace_id=b.workspace_id AND p.active AND NOT (p.details @> '{"ingredient":true}') AND (NOT p.track_stock OR s.qty>0)) AS sellable
     FROM ez_branches b WHERE b.workspace_id=$1 AND b.active ORDER BY b.name`,[w]);
   return send(res,200,r.rows);
 }
 if(path==='/catalog'&&method==='GET'){const br=await branchFor(u,query.get('branch'),true);const [branches,cats,products]=await Promise.all([q('SELECT id,name,address FROM ez_branches WHERE workspace_id=$1 AND active AND ($2::uuid IS NULL OR id=$2) ORDER BY name',[w,u.role==='CASHIER'?u.branch_id:null]),q('SELECT id,name,color,photo FROM ez_categories WHERE workspace_id=$1 ORDER BY name',[w]),q('SELECT p.id,p.name,p.sku,p.category_id,p.price_cents,p.track_stock,p.active,p.color,p.variant_group,p.extras,CASE WHEN $3 THEN p.details ELSE p.details - \'pack\' - \'extraCost\' - \'target\' - \'baseline\' END AS details,CASE WHEN $3 THEN p.cost_cents ELSE NULL END AS cost_cents,COALESCE(s.qty,0)-CASE WHEN $3 THEN 0 ELSE '+expiredQty+' END AS stock,COALESCE(s.low_threshold,0) AS low_threshold FROM ez_products p LEFT JOIN ez_stock s ON s.workspace_id=p.workspace_id AND s.product_id=p.id AND s.branch_id=$2 WHERE p.workspace_id=$1 AND ($3 OR p.active) ORDER BY p.name',[w,br,u.role!=='CASHIER'])]);if(u.role!=='CASHIER')priceCatalog(products.rows);return send(res,200,{branches:branches.rows,categories:cats.rows,products:products.rows,rules:await register.rules(w,u.role==='CASHIER')})}
 if(path==='/branches'&&method==='POST'){admin(u);
   await tx(async db=>{
     const current=(await db('SELECT status FROM ez_workspaces WHERE id=$1 FOR UPDATE',[w])).rows[0];
     if(current.status==='FREE')need(!(await db('SELECT 1 FROM ez_branches WHERE workspace_id=$1 AND active LIMIT 1',[w])).rowCount,'Upgrade to Pro to add more branches.',403);
     await db('INSERT INTO ez_branches(workspace_id,id,name,address) VALUES($1,$2,$3,$4)',[w,randomUUID(),str(b.name),typeof b.address==='string'?b.address.slice(0,250):'']);
   });return send(res,201,{ok:true})}
 if(path==='/categories'&&['POST','PATCH'].includes(method)){admin(u);
   need(validArtwork(b.photo??''),'Invalid category icon');
   if(method==='POST')await q('INSERT INTO ez_categories(workspace_id,id,name,color,photo) VALUES($1,$2,$3,$4,$5)',[w,randomUUID(),str(b.name),color(b.color),b.photo??'']);else {const r=await q('UPDATE ez_categories SET name=$3,color=$4,photo=COALESCE($5,photo) WHERE workspace_id=$1 AND id=$2',[w,id(b.id),str(b.name),color(b.color),b.photo??null]);need(r.rowCount,'Not found',404)}return send(res,200,{ok:true})}
 if(path==='/users'&&method==='GET'){admin(u);return send(res,200,(await q('SELECT id,name,email,role,branch_id,active,discount_limit,allow_returns,restricted,phone,role_id FROM ez_users WHERE workspace_id=$1 ORDER BY created_at',[w])).rows)}
 if(path==='/users'&&method==='POST'){admin(u);const custom=b.role&&!['ADMIN','CASHIER'].includes(b.role)?id(b.role):null;
 if(custom)need(u.role==='OWNER'&&(await q('SELECT id FROM ez_roles WHERE workspace_id=$1 AND id=$2',[w,custom])).rowCount,'Role not available',403);
 const role=custom?'CASHIER':str(b.role);need(role==='CASHIER'||(u.role==='OWNER'&&role==='ADMIN'),'Role not permitted',403);const br=role==='CASHIER'?await branchFor(u,b.branch):null;await q('INSERT INTO ez_users(id,workspace_id,email,name,password_hash,role,branch_id,phone,role_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[randomUUID(),w,email(b.email),str(b.name),pw(pass(b.password)),role,br,b.phone?str(b.phone,32):'',custom]);return send(res,201,{ok:true})}
 if(path==='/users/status'&&method==='PATCH'){admin(u);await tx(async db=>{const r=await db("UPDATE ez_users SET active=$3 WHERE workspace_id=$1 AND id=$2 AND role<>'OWNER' AND ($4='OWNER' OR role='CASHIER')",[w,id(b.id),b.active===true,u.role]);need(r.rowCount,'User not found or protected',404);if(b.active!==true)await db('DELETE FROM ez_sessions WHERE user_id=$1',[id(b.id)])});return send(res,200,{ok:true})}
 if(path==='/stock'&&method==='POST'){admin(u);const br=await branchFor(u,b.branch),p=id(b.product),delta=b.delta,threshold=b.threshold,remarks=str(b.remarks,250);await register.locked(w,async query=>{const product=await query('SELECT details FROM ez_products WHERE workspace_id=$1 AND id=$2 AND track_stock FOR UPDATE',[w,p]);need(product.rowCount,'Tracked product not found',404);register.validateStock(delta,product.rows[0].details,-1000000);register.validateStock(threshold,product.rows[0].details,0);await query('INSERT INTO ez_stock(workspace_id,branch_id,product_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[w,br,p]);await register.stock(query,u,br,p,delta,delta>=0?'REPLENISH':'ADJUST',remarks);await query('UPDATE ez_stock SET low_threshold=$4 WHERE workspace_id=$1 AND branch_id=$2 AND product_id=$3',[w,br,p,threshold])});return send(res,200,{ok:true})}
 if(path==='/movements'&&method==='GET'){admin(u);const br=await branchFor(u,query.get('branch'),true);return send(res,200,(await q('SELECT m.*,p.name,b.name AS branch_name,u.name AS user_name FROM ez_movements m JOIN ez_products p ON p.workspace_id=m.workspace_id AND p.id=m.product_id JOIN ez_branches b ON b.workspace_id=m.workspace_id AND b.id=m.branch_id JOIN ez_users u ON u.workspace_id=m.workspace_id AND u.id=m.user_id WHERE m.workspace_id=$1 AND ($2::uuid IS NULL OR m.branch_id=$2) ORDER BY m.created_at DESC LIMIT 200',[w,br])).rows)}
 if(path==='/expenses'&&method==='POST'){admin(u);const br=await branchFor(u,b.branch);await q('INSERT INTO ez_expenses(workspace_id,id,branch_id,user_id,description,amount_cents) VALUES($1,$2,$3,$4,$5,$6)',[w,randomUUID(),br,u.id,str(b.description,250),integer(b.amount,1)]);return send(res,201,{ok:true})}
 if(path==='/sales'&&method==='GET'){const br=await branchFor(u,query.get('branch'),true);return send(res,200,(await q('SELECT s.id,s.total_cents,s.tender_cents,s.discount_cents,s.discount_reason,s.redeemed,s.payment,s.reference,s.created_at,b.name AS branch,u.name AS cashier,r.created_at AS returned_at,r.reason AS return_reason,r.restocked,actor.name AS returned_by,h.id AS open_shift FROM ez_sales s LEFT JOIN ez_returns r ON r.workspace_id=s.workspace_id AND r.sale_id=s.id LEFT JOIN ez_users actor ON actor.workspace_id=r.workspace_id AND actor.id=r.user_id LEFT JOIN ez_shifts h ON h.workspace_id=s.workspace_id AND h.cashier_id=s.cashier_id AND h.branch_id=s.branch_id AND h.ended IS NULL JOIN ez_branches b ON b.workspace_id=s.workspace_id AND b.id=s.branch_id JOIN ez_users u ON u.workspace_id=s.workspace_id AND u.id=s.cashier_id WHERE s.workspace_id=$1 AND ($2::uuid IS NULL OR s.branch_id=$2) AND ($3::uuid IS NULL OR s.cashier_id=$3) ORDER BY s.created_at DESC LIMIT 200',[w,br,u.role==='CASHIER'?u.id:null])).rows)}
 if(path==='/receipt'&&method==='GET'){const sale=id(query.get('id'));const r=await q('SELECT s.*,r.created_at AS returned_at,b.name AS branch,u.name AS cashier FROM ez_sales s LEFT JOIN ez_returns r ON r.workspace_id=s.workspace_id AND r.sale_id=s.id JOIN ez_branches b ON b.workspace_id=s.workspace_id AND b.id=s.branch_id JOIN ez_users u ON u.workspace_id=s.workspace_id AND u.id=s.cashier_id WHERE s.workspace_id=$1 AND s.id=$2 AND ($3::uuid IS NULL OR s.cashier_id=$3) AND ($4::uuid IS NULL OR s.branch_id=$4)',[w,sale,u.role==='CASHIER'&&!u.grants?.reports?u.id:null,u.role==='CASHIER'?u.branch_id:null]);need(r.rowCount,'Receipt not found',404);const {cost_cents,...safe}=r.rows[0];return send(res,200,{...safe,footer:u.preferences.footer,business:u.business,items:receiptLines((await q('SELECT name,qty,unit_cents,snapshot FROM ez_sale_items WHERE workspace_id=$1 AND sale_id=$2 ORDER BY name',[w,sale])).rows)})}
 throw error(404,'Not found')
}
export async function handlePos(req,res,path){try{need(ready,'POS database not ready',503);await scoped(req,res,path.slice('/api/pos'.length))}catch(e){if(e.code==='23505')return send(res,409,{error:'Record already exists'});if(e.code==='23503')return send(res,400,{error:'Related record does not belong to this workspace'});if(!e.status)console.error('POS request failed',e.code||e.name);send(res,e.status||500,{error:e.status?e.message:'Request failed. Please retry.'})}}
