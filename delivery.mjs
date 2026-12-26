const format=c=>new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(c/100);
const date=d=>d.toISOString().slice(0,10);
async function mail(to,subject,text,key){
 const result=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(12000),
   headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.RESEND_API_KEY,'Idempotency-Key':key},
   body:JSON.stringify({from:process.env.CONTACT_FROM||'Ezermate Systems <notifications@ezermatesystems.com>',to:[to],subject,text})});
 if(!result.ok)throw Error('Delivery failed');
}
export function delivery({q,tx,hash,token,email,pass,pw,need,active,tierOf,register,integer}){
 async function recover(path,b){
   if(path==='/forgot'){
     const address=email(b.email);
     need(!/[,;<>]/.test(address),'Use a single email address');
     need(process.env.RESEND_API_KEY,'Email recovery is unavailable. Contact support.',503);
     // Respond identically for unknown, disabled and rate-limited accounts.
     const secret=token(),digest=hash(secret);
     const sent=await q(`INSERT INTO ez_recovery(user_id,digest) SELECT id,$2 FROM ez_users WHERE email=$1 AND active
       ON CONFLICT(user_id) DO UPDATE SET digest=excluded.digest,issued=now() WHERE ez_recovery.issued<now()-interval '2 minutes'
       RETURNING user_id`,[address,digest]);
     const link='https://ezermatesystems.com/pos#reset='+secret;
     if(sent.rowCount)void mail(address,'Reset your Ezermate password',
       'Open this link within 15 minutes to choose a new password. It works once.\n\n'+link+'\n\nIf you did not request this, ignore this message. Never forward the link.', 'recover-'+digest)
       .catch(async()=>{console.error('Recovery delivery failed');await q('DELETE FROM ez_recovery WHERE digest=$1',[digest]).catch(()=>{})});
   }else{
     need(typeof b.token==='string'&&/^[a-f0-9]{64}$/.test(b.token),'Invalid link');
     const password=pass(b.password);
     await tx(async db=>{
       const row=(await db("DELETE FROM ez_recovery WHERE digest=$1 AND issued>now()-interval '15 minutes' RETURNING user_id",[hash(b.token)])).rows[0];
       need(row,'Link expired or already used. Request a new one.',409);
       const change=await db('UPDATE ez_users SET password_hash=$2 WHERE id=$1 AND active',[row.user_id,pw(password)]);
       need(change.rowCount,'Account unavailable',409);
       await db('DELETE FROM ez_sessions WHERE user_id=$1',[row.user_id]);
     });
   }
   return {ok:true};
 }
 async function schedule(u,method,b){
   need(u.role==='OWNER','Owner only',403);
   if(method==='GET')return (await q(`SELECT report_schedule AS schedule,owner_email,email_reviewed_at IS NOT NULL AS reviewed,
    (SELECT json_build_object('state',state,'attempted',attempted) FROM ez_mail_runs WHERE workspace_id=$1 ORDER BY attempted DESC LIMIT 1) latest
    FROM ez_workspaces WHERE id=$1`,[u.workspace_id])).rows[0];
   need(method==='POST'&&['off','daily','weekly','monthly'].includes(b.frequency));
   const enabled=b.frequency!=='off';
   need(!enabled||process.env.RESEND_API_KEY,'Configure email delivery first',409);
   const updated=await q('UPDATE ez_workspaces SET report_schedule=$2 WHERE id=$1 AND ($2::jsonb IS NULL OR email_reviewed_at IS NOT NULL)',[u.workspace_id,enabled?JSON.stringify({frequency:b.frequency,hour:integer(b.hour,0,23)}):null]);
   need(updated.rowCount,'Verify your email in Admin Control first.',409);
   return {ok:true};
 }
 async function sendReports(now=new Date()){
   const local=new Date(now.getTime()+28800000);
   const rows=await q('SELECT id,owner_email,email_reviewed_at,status,plan,expires_at,application_status,access_enabled,report_schedule FROM ez_workspaces w WHERE report_schedule IS NOT NULL AND email_reviewed_at IS NOT NULL AND EXISTS(SELECT 1 FROM ez_users u WHERE u.workspace_id=w.id AND u.active AND u.email=w.owner_email AND u.role=\'OWNER\')');
   for(const w of rows.rows){
     const {frequency,hour}=w.report_schedule;
     if(!active(w)||tierOf(w)==='Free'||local.getUTCHours()<hour)continue;
     if(frequency==='weekly'&&local.getUTCDay()!==1||frequency==='monthly'&&local.getUTCDate()!==1)continue;
     const end=new Date(+local-86400000),start=new Date(end);
     if(frequency==='monthly')start.setUTCDate(1);
     if(frequency==='weekly')start.setUTCDate(start.getUTCDate()-6);
     const from=date(start),to=date(end),slot=frequency+'-'+to;
     const claim=await q(`INSERT INTO ez_mail_runs(workspace_id,slot,state) VALUES($1,$2,'Sending')
       ON CONFLICT(workspace_id,slot) DO UPDATE SET attempted=now(),state='Sending'
       WHERE ez_mail_runs.state<>'Sent' AND ez_mail_runs.attempted<now()-interval '30 minutes' RETURNING slot`,[w.id,slot]);
     if(!claim.rowCount)continue;
     let state='Failed';
     try{
       const r=await register.reports({role:'OWNER',workspace_id:w.id},new URLSearchParams({from,to}));
       const msg=['All branches · Philippine time',from+' – '+to,'Orders  '+r.orders,'Gross sales  '+format(r.gross),'Refunds  '+format(r.refunds),
         'Net sales  '+format(r.revenue),'Included tax  '+format(r.tax),'Product costs  '+format(r.cost),'Expenses  '+format(r.expenses),
         'Estimated net  '+format(r.revenue-r.cost-r.tax-r.expenses),'','Net sales by branch',...r.branches.map(x=>x.label+'  '+format(x.amount))].join('\n');
       await mail(w.owner_email,'Ezermate sales report · '+to,msg,'sales-'+w.id+'-'+slot);
       state='Sent';
     }catch{console.error('Scheduled report failed')}
     await q('UPDATE ez_mail_runs SET state=$3 WHERE workspace_id=$1 AND slot=$2',[w.id,slot,state]);
   }
 }
 return {recover,schedule,sendReports};
}
