'use strict';
let opsTab='',staffRoles=[],mirrorWindow;
const task=(name,label,key='',primary=false)=>`<button type="button" data-task="${name}" data-key="${esc(key)}" class="${primary?'primary':''}">${label}</button>`;
const go=(key,title)=>`<button type="button" data-view="${key}">${esc(title)} →</button>`;
const branchLabel=key=>cat.branches.find(b=>b.id===key)?.name||'—';
function canView(key){
 if(!user)return false;
 const p=user.preferences,g=user.grants;
 if(key==='lots'||key==='health')return isAdmin()&&user.tier!=='Free';
 if(key==='delivery')return user.role==='OWNER'&&user.tier!=='Free';
 if(key==='store')return user.role==='OWNER'&&user.tier==='Business';
 if(key==='orders')return user.tier==='Business'&&(isAdmin()||user.pos===true);
 if(key==='clock')return !!p.clock;
 if(key==='kitchen')return p.kitchen&&(isAdmin()||user.pos||g?.kitchen);
 if(key==='settings'||key==='apps')return user.role==='OWNER';
 if(key==='pos')return user.pos;
 if(key==='shifts'&&p.shifts===false)return false;
 return isAdmin()||['account','help'].includes(key)||(user.pos&&['shifts','transactions'].includes(key))||
  (key==='reports'&&g?.reports)||(key==='members'&&g?.customers);
}
function categoryPalette(){
 return '<div class="op-tools">'+['#46556b','#af3062','#7545a9','#215bc8','#12836e','#558521','#d18a20','#d34a36'].map(c=>`<button type="button" aria-label="Use ${c}" data-swatch="${c}" style="background:${c}"></button>`).join('')+'</div>';
}
function scanWeight(raw){
 if(!user.preferences.weight||!/^2\d{12}$/.test(raw))return toast('No exact SKU found');
 if([...raw].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10)return toast('Invalid EAN-13 check digit');
 const sku=raw.slice(2,7),grams=+raw.slice(7,12);
 const p=cat.products.find(x=>x.active&&!x.details.ingredient&&(x.sku===sku||x.details.barcode===sku));
 if(!p||!['kg','g'].includes(p.details.unit)||!grams)return toast('Use a valid weight and a five-digit kg or g item code');
 search='';filter='';selectItem(p.id,true,p.details.unit==='kg'?grams/1000:grams);
}
function closeMirror(){mirrorWindow?.close();mirrorWindow=null}
function syncMirror(){
 if(!mirrorWindow||mirrorWindow.closed)return;
 try{
  const doc=mirrorWindow.document;
  doc.title='Your order';
  doc.body.innerHTML=`<main style="padding:5vw;font:clamp(18px,2.4vw,46px) system-ui;color:#173849">
   <small>${esc(user.business)}</small><h1>${cart.size?'Your order':'Welcome'}</h1>
   ${rowsOfCart().map(i=>{const r=priced(i);return `<p><b style="float:right">${money(r.amount)}</b>${i.qty} × ${esc(r.p?.name)}<br><small>${esc(r.mods.map(m=>m.name).join(', '))}</small></p>`}).join('')}
   ${cart.size?`<hr><p>Savings & rewards · ${money(totals().gross-totals().total)}</p><h2>Total · ${money(totals().total)}</h2>`:''}</main>`;
 }catch{mirrorWindow=null}
}
const profileKeys=['email','phone','address','city','province','postal','country','note'];
const customerColumns=['name','code',...profileKeys];
function customerFields(m){
 const v=m.profile||{},old=m.contact||'';
 const data={...v,email:v.email||(old.includes('@')?old:''),phone:v.phone||(!old.includes('@')?old:'')};
 return '<div class="editor-grid">'+profileKeys.map(k=>box(k,({postal:'Postal code',note:'Note · up to 255 characters'})[k]||k[0].toUpperCase()+k.slice(1),data[k],k==='email'?'email':'text','maxlength="'+(k==='note'?255:180)+'"')).join('')+'</div>';
}
function importMembers(){
 let batch=[];
 const d=retailDialog('Import customers',`<p class="small">Use unique codes. Up to 150 customers per file. An error stops the entire import.</p>
 ${task('template','Download CSV template')}<label class="drop-box">Drop a CSV here or choose a file<input type="file" accept=".csv,text/csv"></label><div id="preview"></div>`,async()=>{
  if(!batch.length)throw Error('Choose a valid CSV file');
  await api('/members/import','POST',{rows:batch});await render();toast(batch.length+' customers added');
 },'Import customers');
 const preview=R('#preview',d),drop=R('.drop-box',d);
 let revision=0;
 async function read(file){
  const n=++revision;batch=[];preview.textContent='';
  try{
   if(!file||file.size>200000)throw Error('Choose a CSV under 200 KB');
   const codes=new Set(memberList.map(m=>m.code)),rows=parseCatalog(await file.text(),customerColumns);
   if(n!==revision)return;
   batch=rows.map((cells,i)=>{
    const code=cells[1]?.toUpperCase();
    if(cells.length!==customerColumns.length||!cells[0]||!code||codes.has(code))throw Error('Row '+(i+2)+' · Check name, duplicate code or column count');
    codes.add(code);return Object.fromEntries(customerColumns.map((k,i)=>[k,cells[i]]));
   });
   preview.innerHTML='<strong>'+batch.length+' ready · preview</strong>'+table(['Name','Code'],batch.slice(0,5).map(x=>[esc(x.name),esc(x.code)]));
  }catch(e){preview.textContent=e.message}
 }
 drop.ondragover=e=>e.preventDefault();
 drop.ondrop=e=>{e.preventDefault();read(e.dataTransfer.files[0])};
 R('input',drop).onchange=e=>read(e.target.files[0]);
}
const roleOptions={pos:'POS · sales, shifts & kitchen',reports:'Reports & receipts · assigned branch',customers:'Manage customers · all branches',kitchen:'Kitchen without sales · assigned branch'};
async function teamView(ticket){
 const roles=await api('/roles');if(ticket!==version)return;
 staffRoles=roles;
 await usersView(ticket);if(ticket!==version)return;
 const main=content(),form=R('[data-form=user]',main),list=R('table',main);
 const tab=opsTab||'people';
 R('.pagehead',main).insertAdjacentHTML('afterend',fileTabs({people:'Employees',roles:'Access rights'},tab,'ops-tab'));
 if(tab==='roles'){
  const roster=team.filter(x=>!x.role_id);
  const rows=[['OWNER','Owner','All access & integrations'],['ADMIN','Administrator','Back office'],['CASHIER','Cashier','Branch register']].map(([id,name,desc])=>[name,desc,roster.filter(x=>x.role===id).length,'Built in']);
  for(const r of roles)rows.push([esc(r.name),Object.keys(roleOptions).filter(k=>r.grants[k]).map(k=>roleOptions[k]).join('<br>'),team.filter(x=>x.role_id===r.id).length,user.role==='OWNER'?task('role','Edit',r.id):'']);
  form.closest('section').remove();
  list.closest('section').innerHTML=`<div class="section-line"><h2>Role library</h2>${user.role==='OWNER'?task('role','+ Add role','',true):''}</div>
  <p class="muted small">Assign a role from Employees → Edit role. Set discount and refund permissions separately for each employee.</p>`+table(['Role','Access','Employees',''],rows);
  return;
 }
 const panel=form.closest('section');
 panel.hidden=true;panel.id='staff-create';
 const toolbar=R('h2',list.closest('section'));
 toolbar.outerHTML=`<div class="section-line"><input type="search" id="find-staff" placeholder="Find employee or branch" aria-label="Search employees">${task('create-user','+ Add employee','',true)}</div>`;
 R('#find-staff').oninput=e=>{for(const row of list.tBodies[0].rows)row.hidden=!row.textContent.toLowerCase().includes(e.target.value.toLowerCase())};
}
function roleDialog(key){
 const role=staffRoles.find(r=>r.id===key);
 retailDialog(role?'Edit role':'New role',box('name','Role name',role?.name,'text','required maxlength="60"')+Object.entries(roleOptions).map(([k,title])=>tick(k,title,role?.grants[k])).join('')+'<p class="small muted">Password sign-in opens assigned tools. Changes affect everyone in this role on their next request.</p>',async b=>{
  await api('/roles',role?'PATCH':'POST',{id:key,name:b.name,...Object.fromEntries(Object.keys(roleOptions).map(k=>[k,!!b[k]]))});await render();
 });
}
function staffRoleDialog(key){
 const x=team.find(x=>x.id===key);
 retailDialog(x.name,`<label>Access role<select name="role">${opt(staffRoles,x.role_id,'Cashier')}</select></label>${box('phone','Phone',x.phone,'tel','maxlength="32"')}
 <p class="small muted">Employees sign in with their email and password. Their role determines which tools appear.</p>`,async b=>{
  await api('/staff','PATCH',{...b,id:key});await render();
 });
}
const switches=[
 ['shifts','Shifts','Reconcile sales with cash in the drawer.'],
 ['clock','Time clock','Record staff hours separately from cash shifts.'],
 ['held','Open tickets','Save a basket and recall it before payment.'],
 ['kitchen','Kitchen screen & printing','Queue paid orders by branch and print prep slips.'],
 ['display','Customer display','Open a second window with items and totals only.'],
 ['dining','Dining options','Mark a sale as dine in, takeout or delivery.'],
 ['low','Low stock badges','Show stock warnings on register tiles.'],
 ['digest','Daily stock email','Send low items to the reviewed owner email after 8 AM Manila time.'],
 ['warn','Stock alerts','Show sold-out item names at the register. Overselling is always blocked.'],
 ['weight','Scale barcodes','EAN-13 · 2x + 5-digit item code + 5-digit weight in grams + check digit. Use kg or g.']
];
function settingsView(){
 const p=user.preferences,tab=opsTab||'tools';
 content().innerHTML=page('Settings','Configure the register for every branch')+fileTabs({tools:'Features',payments:'Payments & receipts',more:'Store & billing'},tab,'ops-tab')+
 `<div class="studio" id="settings-panel"><form id="store-controls">
 <div class="feature-list" ${tab==='tools'?'':'hidden'}>${switches.map(([key,title,desc])=>`<label class="card feature"><span><strong>${title}</strong><small>${desc}</small></span><input type="checkbox" name="${key}" ${(p[key]??['shifts','held'].includes(key))?'checked':''}></label>`).join('')}</div>
 <section class="card" ${tab==='payments'?'':'hidden'}><h2>Accepted payments</h2><div class="op-tools">${['CASH','GCASH','CARD','OTHER'].map(k=>tick(k,k,!p.payments||p.payments.includes(k))).join('')}</div>
 ${box('footer','Receipt footer',p.footer,'text','maxlength="160" placeholder="Thank you!"')}${go('account','Printer & cash drawer')}</section>
 <div class="form-actions" ${['tools','payments'].includes(tab)?'':'hidden'}><button type="button" data-task="reset-settings">Reset changes</button><button class="primary">Save changes</button></div></form></div>`;
 const f=R('#store-controls');
 f.onsubmit=async e=>{
  e.preventDefault();
  try{
   const data=fields(f);
   for(const input of f.querySelectorAll('[type=checkbox]'))data[input.name]=input.checked;
   user.preferences=await api('/settings','PATCH',data);shell();await render();toast('Saved. Refresh open registers to load new settings.');
  }catch(e){toast(e.message)}
 };
 if(user.tier==='Free'){
   f.elements.clock.disabled=true;
   f.elements.clock.closest('label').querySelector('small').textContent='New timecards require Pro. Existing staff can finish an open timecard.';
 }
 if(tab==='more')R('#settings-panel').innerHTML=`<section class="card"><h2>Workspace shortcuts</h2><div class="op-tools">${go('branches','Stores')+go('account','Billing & subscription')+go('members','Loyalty')+go('catalog','Taxes per item')+go('users','Access rights')}</div></section>`;
}
async function accessList(){
 const target=content(),t=version;
 const rows=await api('/apps');if(version!==t)return;
 target.innerHTML=page('Integrations','Connect reporting or inventory apps with read-only keys')+
 `<section class="card"><div class="section-line"><h2>Connected apps & access tokens</h2>${user.tier==='Free'?upgradeButton('Pro'):task('app','+ Connect app','',true)}</div>
 <p class="small muted">${user.tier==='Free'?'API keys are paused on Free. You can still revoke existing keys.':'Use a Bearer token over HTTPS. Keys are shown once.'}</p>
 ${rows.length?table(['Name','Read access','Expires','Last used','Status'],rows.map(r=>[esc(r.name),r.scopes.join(', '),localDate(r.expires_at),localDate(r.last_used),r.revoked?'Revoked':Date.parse(r.expires_at)<Date.now()?'Expired':task('revoke-app','Revoke',r.id)])):empty('No connected apps')}
 </section><section class="card"><h2>API reference</h2><p>GET · Authorization: Bearer &lt;token&gt;</p>${['items','stock','sales'].map((k,i)=>`<p><code>/api/pos/connect/${k}</code> · ${['SKU, item, price in centavos and status','Recorded balances and reorder levels','Latest 1,000 payments with refund dates'][i]}</p>`).join('')}</section>`;
}
function accessDialog(){
 retailDialog('Connect an app',box('name','App name','','text','required maxlength="80"')+
 tick('items','Read catalog')+tick('stock','Read stock balances')+tick('sales','Read recent sales')+box('days','Expiry in days',30,'number','required min="1" max="90"')+
 box('password','Confirm owner password','','password','required autocomplete="current-password"'),async b=>{
  const result=await api('/apps','POST',{...b,days:Number(b.days),items:!!b.items,stock:!!b.stock,sales:!!b.sales});
  await render();
  retailDialog('Save your token now',`<p>Store this key securely. It will not appear again.</p><input readonly value="${esc(result.key)}">${task('copy','Copy token')}`);
 });
}

function pollWhileVisible(node,fn){
 const refresh=async()=>{
  if(!node?.isConnected)return;
  try{if(!document.hidden)await fn()}catch(e){if(node.isConnected)node.textContent=e.message;if([401,403].includes(e.status))return}
  if(node.isConnected)setTimeout(refresh,5000);
 };
 return refresh();
}
async function supportView(el){
 el.innerHTML=page('Support chat','Private conversations with stores')+'<section class="card"><label>Store<select id="support-list"></select></label><div id="support-thread"></div></section>';
 const select=R('#support-list'),target=R('#support-thread');
 select.onchange=()=>{if(select.value)thread(target,'support',select.value);else target.replaceChildren()};
 await pollWhileVisible(select,async()=>{
  const rows=await api('/platform/threads');
  const current=select.value;
  select.innerHTML=opt(rows.map(r=>({id:r.workspace_id,name:r.name+' · '+localDate(r.latest)})),current,rows.length?'Select a conversation':'No messages yet');
 });
}
function thread(target,channel,workspace){
 const path=workspace?'/platform/messages'+query({workspace}):'/messages'+query({channel});
 target.innerHTML=`<div class="messages" aria-live="polite"></div><form class="message-form"><input aria-label="Message" placeholder="Write a message…" maxlength="1000" required><button class="primary">Send</button></form>`;
 const log=R('.messages',target),form=R('form',target),input=R('input',form);
 let last=-1;
 function draw(rows){
  const next=Number(rows.at(-1)?.id||0);
  if(next<=last)return;
  last=next;
  log.innerHTML=rows.map(m=>`<article><small>${esc(m.sender)} · ${localDate(m.created_at)}</small><p>${esc(m.body)}</p></article>`).join('')||empty('No messages yet');
  log.scrollTop=log.scrollHeight;
 }
 form.onsubmit=async e=>{
  e.preventDefault();if(input.disabled)return;input.disabled=true;
  try{draw(await api(path,'POST',{body:input.value}));input.value=''}catch(e){toast(e.message)}finally{input.disabled=false;input.focus()}
 };
 pollWhileVisible(log,async()=>draw(await api(path)));
}
function helpView(){
 const tab=opsTab||'guides';
 content().innerHTML=page('Help','Guides and conversations','<button type="button" class="primary" data-tour>Replay guide</button>')+fileTabs({guides:'Help center',team:'Team community',support:'Support chat'},tab,'ops-tab')+'<section class="card" id="help-panel"></section>';
 const el=R('#help-panel');
 if(tab!=='guides'){
  el.innerHTML='<p class="small muted">'+(tab==='team'?'Visible only to this business.':'Shared with your team and Ezermate support. Replies appear here when staff respond. Never share passwords.')+'</p><div></div>';
  return thread(R('div',el),tab);
 }
 const help=user.role==='CASHIER'?[
   ...(user.pos?[
    ['How do I start a sale?', 'Select Point of Sale, tap an item or scan its SKU, then check quantity and payment method. Confirm payment before choosing Checkout.'],
    ['How do I find a receipt?', 'Open Transactions and search by receipt number or payment reference. Select Receipt to review or reprint it.'],
    ['How do I print?', 'Open Account and choose your printer connection and paper width. Save, then run a test print.'],
    ['What if I lose connection?', 'Keep this register open. Use pending cash only for eligible cash sales. Reconnect to sync and review pending tickets before signing out.'],
    ...(user.preferences.shifts===false?[]:[['How do I close a shift?', 'Sync pending cash, count your drawer and enter the actual cash amount under Shifts.']]),
    ...(user.allow_returns?[['How do I process a refund?', 'Find your receipt in Transactions, confirm the amount and reason, then record whether the items returned to stock.']]:[])
   ]:[]),
   ...(canView('clock')?[['How do I track my hours?', 'Open Time clock to start or finish your timecard.']]:[]),
   ...(canView('kitchen')?[['Where are kitchen orders?', 'Open Kitchen to review orders for your branch and update their preparation status.']]:[]),
   ['How do I get help?', 'Send a question through Support chat or use Team community to ask your colleagues.']
 ]:[
 ['How do I set up a register?','Create a branch, add categories and items, then add an employee with a branch under Employees. Employees sign in with their own email and password.'],
 ['Where do I receive deliveries?','Open Inventory → Orders. Save a supplier and record a purchase. Open the order again to receive all or part of the delivery. Transfers deduct at dispatch and credit the destination on receipt.'],
 ['How do I count stock or produce a batch?','Open Inventory → Stock work. Count actual units by scanning codes or entering amounts. Production consumes every ingredient line and adds the first line as finished stock. Use a separate tracked item for the output.'],
 ['How do discounts and rewards work?','Create offers in Items. Leave the value blank to set it at sale. Owners grant maximum percentages and restricted offer access in Employees. Customer points can be applied separately.'],
 ['How do I print receipts and labels?','Account has receipt printer and cash drawer tests. Android can hand off receipts to RawBT. For labels and kitchen slips select a printer in the system print dialog and use actual size.'],
 ['Can I show orders in the kitchen?','An owner enables Kitchen in Settings. Paid tickets appear by branch. Move them through Preparing and Ready, then mark them served. Customer display opens a separate browser window from the register.'],
 ['How do I connect another app?','Owners can issue limited read-only tokens under Integrations. Copy the key once, keep it on your server and revoke it if no longer needed.'],
 ['Where are sales and timecards?','Choose Reports to compare sales and refunds by employee. Enable Time clock in Settings to track attendance separately from cash shifts.']
 ];
 el.innerHTML='<input type="search" placeholder="Search guides" aria-label="Search guides"><div></div>';
 const show=s=>R('div',el).innerHTML=help.filter(h=>h.join(' ').toLowerCase().includes(s.toLowerCase())).map(([q,a])=>`<details><summary>${q}</summary><p>${a}</p></details>`).join('')||empty('Try another keyword.');
 R('input',el).oninput=e=>show(e.target.value);show('');
}
async function clockView(ticket){
 const records=await api('/clock');if(ticket!==version)return;
 const active=records.find(r=>r.user_id===user.id&&!r.ended);
 const rows=records.map(r=>[r.name,localDate(r.started),r.ended?localDate(r.ended):'On duty',r.hours]);
 const cols=['Employee','Clock in','Clock out','Hours'];
 content().innerHTML=page('Time clock',active?'On duty since '+localDate(active.started):'You are clocked out',user.tier==='Free'&&!active?upgradeButton('Pro'):task('punch',active?'Clock out':'Clock in',active?.id,true))+
 `<section class="card"><div class="section-line"><h2>Timecards · latest 1,000</h2><button id="save-hours">Export CSV</button></div>
 ${rows.length?table(cols,rows.map(row=>row.map(esc))):empty('No hours recorded yet')}</section>`;
 R('#save-hours').onclick=()=>downloadRows([cols,...rows],'timecards.csv');
}
async function kitchenView(){
 content().innerHTML=page('Kitchen','Paid orders · refreshes every five seconds')+'<div id="prep" class="feature-list"></div>';
 const el=R('#prep'),url='/kitchen'+query({branch});
 let last='';
 return pollWhileVisible(el,async()=>{
  const rows=await api(url);
  if(JSON.stringify(rows)===last)return;
  last=JSON.stringify(rows);
  el.innerHTML=rows.map((x,i)=>`<section class="card"><div class="section-line"><b>#${x.id.slice(0,8)} · ${esc(x.branch)}</b><span class="pill">${x.kitchen}</span></div>
  <p>${localDate(x.created_at)} · ${esc(x.dining)}</p>
  ${x.items.map(item=>`<p><b>${item.qty} ${esc(item.unit)} × ${esc(item.name)}</b><small>${esc(item.options?.join(', '))}</small></p>`).join('')}
  <div class="op-tools"><button data-print-slip>Print slip</button><button class="primary" data-prep="${i}">${({New:'Start prep',Preparing:'Ready',Ready:'Served'})[x.kitchen]}</button></div></section>`).join('')||empty('No pending orders');
  el.onclick=async e=>{
   const btn=e.target.closest('button');if(!btn)return;
   if(btn.hasAttribute('data-print-slip'))return printSection(btn.closest('section').innerHTML);
   const x=rows[btn.dataset.prep];btn.disabled=true;
   try{await api(url,'PATCH',{id:x.id,state:x.kitchen});if(el.isConnected)kitchenView()}catch(e){btn.disabled=false;toast(e.message)}
  };
 });
}
function operationsView(ticket){
 return ({settings:settingsView,apps:accessList,help:helpView,clock:clockView,kitchen:kitchenView})[view](ticket);
}
document.addEventListener('click',async e=>{
 const btn=e.target.closest('button');if(!btn||platform)return;
 const key=btn.dataset.key;
 try{
  if(btn.dataset.opsTab){opsTab=btn.dataset.opsTab;return await render()}
  if(btn.dataset.swatch){R('#retail-dialog [name=color]').value=btn.dataset.swatch;return}
  switch(btn.dataset.task){
   case 'mirror':
    if(!mirrorWindow||mirrorWindow.closed)mirrorWindow=window.open('','_blank','popup,width=800,height=700');
    if(!mirrorWindow)throw Error('Allow pop-ups to show the customer display');
    mirrorWindow.opener=null;syncMirror();break;
   case 'create-user':R('#staff-create').hidden=!R('#staff-create').hidden;break;
   case 'role':return roleDialog(key);
   case 'staff':return staffRoleDialog(key);
   case 'app':return accessDialog();
   case 'copy':await navigator.clipboard.writeText(R('#retail-dialog input').value);btn.textContent='Copied';break;
   case 'revoke-app':
    return retailDialog('Revoke access','<p>Revoke this connection immediately?</p>',async()=>{await api('/apps','PATCH',{id:key});await render()},'Revoke');
   case 'import-members':return importMembers();
   case 'template':return downloadRows([customerColumns],'ezermate-customers.csv');
   case 'reset-settings':return settingsView();
   case 'punch':await api('/clock','POST',{end:key});await render();break;
  }
 }catch(e){toast(e.message)}
});
window.addEventListener('pagehide',closeMirror);
