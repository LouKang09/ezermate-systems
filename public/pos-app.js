'use strict';
const root=document.getElementById('root'),platform=location.pathname.startsWith('/admin-control');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(Number(v||0)/100);
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const localDate=v=>v?new Date(v).toLocaleString('en-PH',{timeZone:'Asia/Manila'}):'—';
const cents=v=>Math.round(Number(v)*100);
const fields=f=>Object.fromEntries(new FormData(f));
const opt=(list,selected='',empty='')=>(empty?'<option value="">'+esc(empty)+'</option>':'')+list.map(x=>'<option value="'+esc(x.id)+'" '+(x.id===selected?'selected':'')+'>'+esc(x.name)+'</option>').join('');
const table=(heads,rows)=>studioTable(heads.map(esc),rows);
// Use the same values and event targets at all widths. Sort buttons stay in the header.
function studioTable(heads,rows){
 const labels=heads.map(h=>h.replace(/<[^>]*>/g,'').replace(/[↑↓]/g,'').trim());
 const sortable=heads.some(h=>h.includes('studio-sort'));
 const count=heads.length,layout=count>=8?'broad':count>=4?'medium':'simple';
 const row=r=>r.map((c,i)=>{
  const commands=i===count-1&&String(c).includes('<button');
  return `<td data-field="${labels[i]||''}"${commands?' class="commands"':''}>${c}</td>`;
 }).join('');
 return `<div class="tablewrap records"><table class="${layout}${sortable?' sortable':''}"><thead><tr>${heads.map(x=>'<th scope="col">'+x+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+row(r)+'</tr>').join('')}</tbody></table></div>`;
}
const linesOf=(main,...sub)=>'<strong>'+esc(main)+'</strong>'+sub.filter(Boolean).map(v=>'<small>'+esc(v)+'</small>').join('');
const rowTools=(...buttons)=>'<div class="row-tools">'+buttons.join('')+'</div>';
const empty=t=>'<div class="empty">'+esc(t)+'</div>';
const loadingMarkup=()=>'<div role="status" aria-label="Loading page" class="ez-skeleton"><div><i></i><i></i></div><div><i></i><i></i></div></div>';
let user=null,cat={branches:[],categories:[],products:[]},branch='',view='dashboard',filter='',search='',cart=new Map(),requestId=null,collapsed=false,from=day(),to=day(),version=0,accounts=[],platformAuthed=false,editId=null,submitting=false;
let toastTimer;
function toast(t){const el=document.getElementById('toast');el.textContent=t;el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,5000)}
async function api(path,method='GET',data){const r=await fetch('/api/pos'+path,{method,credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-Ez-Pos':'1'},...(data===undefined?{}:{body:JSON.stringify(data)})});const v=await r.json().catch(()=>({error:'Server unavailable'}));if(!r.ok)throw Object.assign(new Error(v.error||'Request failed'),{status:r.status});return v}
const query=(obj)=>'?'+new URLSearchParams(Object.entries(obj).filter(([,v])=>v!==''&&v!=null)).toString();
const isAdmin=()=>user&&user.role!=='CASHIER';
function login(register=false){
 EzAppearance.apply(EzAppearance.defaults);
 const heading=platform?'Admin Control':register?'Request a 30-day trial':'Welcome back';
 const role=platform?'Platform access':register?'Business registration':'Ezermate POS';
 const copy=platform?'Sign in with your administrator key.':register?'We’ll review your business before activation. No card required.':'Sign in to your business workspace.';
 const authFields=`${register?`<label>Business name<input name="business" maxlength="120" required autocomplete="organization"></label>
   <label>Your full name<input name="name" maxlength="120" required autocomplete="name"></label>
   <label>Phone <span>(optional)</span><input name="phone" type="tel" maxlength="32" autocomplete="tel"></label>`:''}
   <label>Email address<input type="email" name="email" placeholder="you@business.com" required autocomplete="username" autocapitalize="none" spellcheck="false"></label>`;
 const keyId=platform?'platform-key':'pos-password';
 root.innerHTML=`<div class="entry">
 <header class="entry-nav"><a href="/" class="entry-brand"><img src="/ezermate-logo.png" alt=""><span>ezermate<small>SYSTEMS</small></span></a>
 <a href="${platform?'/pos':'/'}"><i data-ez-icon="arrow-left"></i>${platform?'Back to POS':'Back to website'}</a></header>
 <main class="entry-main">
 <section class="entry-intro">
   <h2>${platform?'Business accounts.<br><em>One place to manage them.</em>':'Your store,<br><em>at a glance.</em>'}</h2>
   <p>${platform?'Review applications, manage subscriptions and support your customers.':'From the first sale to the closing count, keep your sales, stock and team in sync.'}</p>
   ${platform?'':`<div class="entry-sample" aria-hidden="true">
    <div class="entry-chart"><div><span><i data-ez-icon="chart-no-axes-combined"></i> Sales overview</span><small>Preview</small></div>
    <strong>₱24,850.00</strong>
    <svg class="entry-plot" viewBox="0 0 440 116" preserveAspectRatio="none" fill="none">
     <defs><linearGradient id="fill-sales" x2="0" y2="1"><stop stop-color="#306bff" stop-opacity=".29"/><stop offset="1" stop-color="#306bff" stop-opacity=".01"/></linearGradient>
     <path id="sales-curve" d="M6 93 C30 93 38 54 77 61 S119 91 152 68 S200 24 227 38 S260 66 295 45 S331 20 360 27 S391 43 426 9"/></defs>
     <path d="M6 17H430M6 54H430M6 91H430" stroke="#dce6f7" stroke-dasharray="4 4"/>
     <path fill="url(#fill-sales)" d="M6 93 C30 93 38 54 77 61 S119 91 152 68 S200 24 227 38 S260 66 295 45 S331 20 360 27 S391 43 426 9V116H6Z"/>
     <use href="#sales-curve" stroke="#2360ee" stroke-width="3.5" stroke-linecap="round"/>
     <circle cx="426" cy="9" r="7" fill="#2360ee" stroke="white" stroke-width="3"/>
    </svg><div class="entry-week">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>'<small>'+d+'</small>').join('')}</div></div>
    <div class="entry-receipt"><span><i data-ez-icon="check"></i></span><div><b>Sale completed</b><small>2 items · GCash</small></div><strong>₱185</strong></div>
   </div>`}
 </section>
 <section class="login-card entry-card">
   <div class="entry-title"><span><i data-ez-icon="${platform?'shield-check':'store'}"></i>${role}</span>
   <h1>${heading}</h1><p>${copy}</p></div>
   <form data-form="${platform?'platform-login':register?'register':'login'}">
   ${platform?'':authFields}
   <div class="entry-password"><label for="${keyId}">${platform?'Administrator key':'Password'}</label>
   <div class="password-wrap">
    <input id="${keyId}" type="password" name="${platform?'key':'password'}" ${platform?'minlength="8" placeholder="Enter your administrator key" autocomplete="current-password"':register?'placeholder="At least 12 characters" minlength="12" maxlength="128" autocomplete="new-password"':'placeholder="Enter your password" maxlength="128" autocomplete="current-password"'} required autocapitalize="none" spellcheck="false">
    <button type="button" class="password-toggle" data-password-toggle aria-label="Show password" aria-pressed="false"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/><path class="password-eye-slash" d="m3 3 18 18" hidden/></svg><span>Show</span></button>
   </div></div>
   ${!register&&!platform?'<button type="button" class="gr-forgot" data-action="recover">Forgot password?</button>':''}
   <button class="primary" data-ez-decorated="true">${register?'Submit trial request':'Sign in'}<i data-ez-icon="arrow-right"></i></button></form>
   ${platform?'':`<div class="entry-switch">${register?'Already registered?':'New to Ezermate?'} <button type="button" data-ez-decorated="true" data-action="${register?'show-login':'show-register'}">${register?'Sign in':'Request a 30-day trial'}</button></div>`}
 </section>
 </main>
 <footer class="entry-foot"><span>© ${new Date().getFullYear()} Ezermate Systems</span><a href="/#contact">Contact support <i data-ez-icon="arrow-up-right"></i></a></footer>
 </div>`;
}
const nav=[['dashboard','▦','Dashboard'],['pos','▤','Point of Sale'],['orders','◇','Online orders'],['transactions','▧','Transactions'],['shifts','↔','Shifts'],['members','◯','Customers'],['inventory','▣','Inventory'],['catalog','▥','Items'],['lots','◇','Batches'],['health','◇','Business Health'],['delivery','◇','Scheduled reports'],['store','◇','Online store'],['reports','▥','Reports'],['goals','◉','Sales targets'],['expenses','₱','Expenses'],['branches','⌂','Branches'],['users','♙','Employees'],['clock','◷','Time clock'],['kitchen','◇','Kitchen'],['apps','◈','Integrations'],['settings','⚙','Settings'],['account','⚙','Account'],['help','?','Help']];
function groupedNav(items,current,adminMode=false){const groups=adminMode?[['Overview',['dashboard']],['Management',['inquiries','accounts','applications','payments']],['System',['assistant','support','logs']]]:[['Overview',['dashboard','pos']],['Operations',['orders','transactions','shifts','members','inventory','lots','catalog','expenses','clock','kitchen']],['Insights',['health','reports','goals','delivery']],['Management',['branches','users','store','apps','settings','account','help']]];return groups.map(([title,keys])=>{const rows=items.filter(n=>keys.includes(n[0]));return rows.length?'<div class="nav-group"><span class="nav-group-label">'+title+'</span>'+rows.map(([v,i,n])=>'<button title="'+esc(n)+'" '+(adminMode?'data-admin-view':'data-view')+'="'+v+'" class="'+(current===v?'active':'')+'"><span class="nav-icon">'+i+'</span><span class="nav-text">'+esc(n)+'</span></button>').join('')+'</div>':''}).join('')}

function accessNotice(title,body,received=false){
 EzAppearance.apply(EzAppearance.defaults);
 root.innerHTML=`<main class="entry entry-notice"><section class="login-card entry-card">
 <a href="/" class="entry-brand"><img src="/ezermate-logo.png" alt=""><span>ezermate<small>SYSTEMS</small></span></a>
 <div class="entry-title"><h1>${esc(title)}</h1>${body}</div>
 <button class="primary" data-action="${received?'show-login':'logout'}">${received?'Sign in':'Sign out'}</button>
 <a href="${received?'/#playground':'/#contact'}">${received?'Try the checkout demo':'Contact support'} <i data-ez-icon="arrow-up-right"></i></a>
 </section></main>`;
}
function shell(){
 if(!user.access){
   const status=!user.access_enabled?'Suspended':user.application_status!=='APPROVED'?user.application_status:user.status;
   const details=user.role==='OWNER'
     ? `<p>Account status · ${esc(status)}</p><p>${user.application_status==='PENDING'?'Your application is awaiting review.':esc(user.plan)+(user.expires_at?' · Expires '+esc(localDate(user.expires_at)):'')}</p>`
     : '<p>Access is currently unavailable. Please contact your business owner.</p>';
   return accessNotice(user.business,details);
 }
 const theme=EzAppearance.apply(user.appearance);
 const items=nav.filter(([key])=>canView(key));
 const role=user.role_name||({OWNER:'Owner',CASHIER:'Cashier',ADMIN:'Administrator'})[user.role];
 const context=user.role==='OWNER'?'<span class="pill">'+esc(user.status==='FREE'?'Free':user.tier+' · '+(user.status==='TRIAL'?'Trial':'Paid'))+'</span>':'';
 const location=user.role==='CASHIER'?'<span class="staff-location"><i data-ez-icon="map-pin"></i>'+esc(branchLabel(user.branch_id))+'</span>':'<select id="branch-select" aria-label="Select branch">'+opt(cat.branches,branch,'All branches')+'</select>';
 root.innerHTML='<div class="shell '+(collapsed?'collapsed':'')+'"><aside><div class="brand"><img src="'+esc(theme.logo||'/ezermate-logo.png')+'" alt=""><span><strong>'+esc(theme.displayName||user.business)+'</strong><small>Business workspace</small></span></div><nav class="nav">'+groupedNav(items,view)+'</nav><div class="aside-bottom"><div class="profile"><strong>'+esc(user.name)+'</strong><p class="small sidebar-subtitle">'+esc(role)+'</p></div><button data-action="logout">Sign out</button></div></aside><div class="main"><header class="top"><div class="top-left"><button type="button" class="mobile-nav-trigger" aria-label="Open navigation" aria-expanded="false" data-mobile-menu>☰</button><button class="toggle" data-action="collapse" aria-label="Toggle navigation">☰</button><div><strong>'+esc(user.name)+'</strong><p class="small muted">'+esc(role)+' · '+esc(user.business)+'</p></div></div><div class="top-right">'+context+location+'</div></header><main class="content" id="content"></main></div></div>';mountAssistant()}
const content=()=>document.getElementById('content');
const page=(title,desc,extra='')=>'<div class="pagehead"><div><p class="eyebrow">EZERMATE POS</p><h1>'+esc(title)+'</h1><p class="muted small">'+esc(desc)+'</p></div>'+extra+'</div>';
async function loadCatalog(){cat=await api('/catalog'+query({branch}));if(!isAdmin())branch=user.branch_id}
async function start(){user=await api('/me');if(location.hash==='#register')history.replaceState(null,'',location.pathname);branch=user.branch_id||'';view=isAdmin()?'dashboard':user.pos?'pos':user.grants?.reports?'reports':user.grants?.customers?'members':user.preferences.kitchen?'kitchen':'account';if(user.access){
 await loadCatalog();
 if(user.pos)currentShift=(await api('/shifts').catch(()=>[])).find(x=>!x.ended);
}shell();if(user.access){
 await render();
 await runGuide();
 if(user.pos)resumeQueue();
}}
function chart(rows,label,value){if(!rows.length)return empty('No sales in this period');const max=Math.max(1,...rows.map(x=>Number(x[value])));return '<div class="chart">'+rows.map(x=>'<div class="barrow"><span>'+esc(x[label])+'</span><div class="bar"><i style="width:'+Math.max(0,Number(x[value])/max*100)+'%"></i></div><strong>'+money(x[value])+'</strong></div>').join('')+'</div>'}
function dates(){return '<form class="toolbar" data-form="dates"><label>From<input type="date" name="from" value="'+esc(from)+'" required></label><label>To<input type="date" name="to" value="'+esc(to)+'" required></label><button class="primary">Apply</button><button type="button" data-action="today">Today</button><button type="button" data-action="week">Weekly</button><button type="button" data-action="month">Monthly</button></form>'}
function setupGuide(states){
 const state=branch ? states.find(s=>s.id===branch) : states.find(s=>s.sellable&&s.cashier) || states[0];
 if(state?.sellable && state.cashier)return '';
 const location=cat.branches.find(b=>b.id===state?.id);
 const steps=[
   ['Create a branch','branches',!!state],
   ['Add a category','catalog',!!cat.categories.length],
   ['Add an active product','catalog',cat.products.some(p=>p.active&&!p.details.ingredient)],
   ['Add opening stock for tracked items','inventory',!!state?.sellable],
   ['Assign a cashier','users',!!state?.cashier]
 ];
 const next=steps.find(s=>!s[2]);
 return `<section class="card setup"><div class="pagehead"><div><h2>Get ready for your first sale${location?' · '+esc(location.name):''}</h2>
   <p class="small muted">Only an assigned cashier can check out. Services can be sold without stock tracking.</p></div>
   <button class="primary" data-setup="${state?.id||''}" data-view="${next[1]}">${next[0]} →</button></div>
   <div class="setup-steps">${steps.map(([label,,done],i)=>`<span class="${done?'complete':''}">${done?'✓':i+1+'·'} ${label}</span>`).join('')}</div></section>`;
}
function renewalPrompt(){
 if(user.role!=='OWNER'||!user.expires_at)return '';
 const days=Math.max(0,Math.ceil((new Date(user.expires_at)-Date.now())/86400000));
 if(user.status!=='TRIAL'&&days>7)return '';
 return `<div class="notice">${user.status==='TRIAL'?'Trial':'Subscription'} ends ${esc(new Date(user.expires_at).toLocaleDateString('en-PH',{timeZone:'Asia/Manila',day:'numeric',month:'short',year:'numeric'}))} ·
  <a href="/#contact">Request pricing or renewal</a></div>`;
}
function exportSummary(r,profit,location,start,end){
 const php=v=>(Number(v)/100).toFixed(2);
 const rows=[
   ['Branch',location],['From (Manila)',start],['To (Manila)',end],['Orders',r.orders],
   ['Net sales in preceding period (PHP)',php(r.previous)],['Gross sales (PHP)',php(r.gross)],['Discounts (PHP)',php(r.discounts)],['Rewards redeemed (PHP)',php(r.rewards)],
   ['Refunds (PHP)',php(r.refunds)],['Net sales (PHP)',php(r.revenue)],['Included tax (PHP)',php(r.tax)],['Gross profit (PHP)',php(r.revenue-r.cost-r.tax)],['Product costs (PHP)',php(r.cost)],
   ['Expenses (PHP)',php(r.expenses)],['Estimated net (PHP)',php(profit)]
 ];
 for(const [label,values,key] of [['Date',r.daily,'day'],['Branch',r.branches,'branch_name'],['Category before discounts',r.categories,'category_name'],['Item before discounts',r.items,'name'],['Employee',r.staff,'label'],['Payment method',r.payments,'payment']]){
   rows.push([],[label,'Sales after returns (PHP)'],...values.map(v=>[v[key],php(v.amount)]));
 }
 downloadRows(rows,'ezermate-sales-'+start+'-'+end+'.csv');
}
function downloadRows(rows,filename){
 function quote(value){
   let cell=String(value);
   if(/^\s*[=+@-]/.test(cell)&&!/^-[0-9]+\.\d{2}$/.test(cell))cell="'"+cell;
   return '"'+cell.replaceAll('"','""')+'"';
 }
 const csv='\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n');
 const link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
 link.download=filename;
 link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),15000);
}

async function reports(ticket){
 const [r,states]=await Promise.all([api('/reports'+query({branch,from,to})),view==='dashboard'?api('/setup').catch(()=>null):null]);
 if(ticket!==version)return;
 dashboard(r,states);
 if(user.tier==='Business')await customizeDashboard(ticket).catch(()=>toast('Could not load your dashboard layout. Refresh to retry.'));
}
async function inventory(ticket){if(!branch)return stockOverview(ticket);const movements=await api('/movements'+query({branch}));if(ticket!==version)return;const tracked=cat.products.filter(p=>p.track_stock);content().innerHTML=page('Inventory','Stock balances, thresholds and replenishment','<div class="op-tools">'+(cat.branches.length>1?opButton('transfer','Transfer stock','class="primary"'+(tracked.some(x=>x.active&&Number(x.stock)>0)?'':' disabled title="Add stock at this branch first"')):'')+'<button data-action="refresh">↻ Refresh</button></div>')+'<div class="stats"><div class="card stat"><small>Tracked products</small><b>'+tracked.length+'</b></div><div class="card stat"><small>Low stock</small><b>'+tracked.filter(p=>p.active&&Number(p.stock)<=Number(p.low_threshold)).length+'</b></div></div><section class="card"><h2>Replenish / adjust stock</h2><form data-form="stock"><div class="grid"><label>Product<select name="product" required>'+opt(tracked.map(x=>({...x,name:x.name+' · '+(x.details.unit||'each')})),'','Select item')+'</select></label><label>Quantity change<input type="number" name="delta" step=".001" required placeholder="+10 or -2"></label><label>Low stock threshold<input type="number" name="threshold" min="0" step=".001" value="0" required></label><label>Delivered by / remarks<input name="remarks" required maxlength="250"></label></div><div class="form-actions"><button class="primary" '+(!tracked.length?'disabled':'')+'>Save movement</button></div></form></section><section class="card"><h2>Current stock</h2>'+ (tracked.length?table(['Product','SKU','On hand','Threshold','Status'],tracked.map(p=>[esc(p.name),esc(p.sku),Number(p.stock)+' '+(p.details.unit||'each'),Number(p.low_threshold),'<span class="pill '+(Number(p.stock)<=Number(p.low_threshold)?'bad':'')+'">'+(Number(p.stock)<=Number(p.low_threshold)?'Low stock':'Available')+'</span>'])):empty('No tracked products'))+'</section><section class="card"><h2>Inventory audit</h2>'+ (movements.length?table(['Date','Product','Movement','Change','Balance','User','Remarks'],movements.map(m=>[esc(localDate(m.created_at)),esc(m.name),esc(m.kind),Number(m.delta),Number(m.balance),esc(m.user_name),esc(m.remarks)])):empty('No movements'))+'</section>'}
function branchesView(){content().innerHTML=page('Branches','Create and manage your business locations')+'<section class="card"><h2>Add branch</h2><form data-form="branch"><div class="grid"><label>Branch name<input name="name" required maxlength="120"></label><label>Address<input name="address" maxlength="250"></label></div><div class="form-actions"><button class="primary">Create branch</button></div></form></section><section class="card"><h2>Your branches</h2>'+ (cat.branches.length?table(['Branch','Address'],cat.branches.map(b=>[esc(b.name),esc(b.address)])):empty('No branches yet'))+'</section>'}
async function usersView(ticket){const users=await api('/users');if(ticket!==version)return;team=users;content().innerHTML=page('Employees','Manage staff roles, branch assignments and discount limits')+'<section class="card"><h2>Create user</h2><form data-form="user"><div class="grid"><label>Full name<input name="name" required></label><label>Email<input type="email" name="email" required></label><label>Phone<input name="phone" maxlength="32"></label><label>Temporary password<input name="password" type="password" minlength="12" maxlength="128" required autocomplete="new-password"></label><label>Role<select name="role"><option>CASHIER</option>'+(user.role==='OWNER'?'<option>ADMIN</option>'+opt(staffRoles):'')+'</select></label><label>Assigned branch<select name="branch">'+opt(cat.branches,'','Select branch')+'</select></label></div><div class="form-actions"><button class="primary">Create user</button></div></form></section><section class="card"><h2>Team members</h2>'+table(['Employee','Role & branch','Status','Permissions','Actions'],users.map(u=>{
 const cashier=u.role==='CASHIER',owner=user.role==='OWNER';
 const rights=cashier&&owner?opButton('rights','Edit rights','data-id="'+u.id+'"')+task('staff','Edit role',u.id):'';
 const toggle=u.role==='OWNER'||(!cashier&&!owner)?'':`<button class="${u.active?'caution':''}" data-user="${u.id}" data-active="${!u.active}">${u.active?'Disable':'Enable'}</button>`;
 return [linesOf(u.name,u.email,u.phone),linesOf(staffRoles.find(r=>r.id===u.role_id)?.name||u.role,cashier?branchLabel(u.branch_id):'All branches'),
 statusPill(u.active?'Active':'Disabled',!u.active),cashier?linesOf(u.discount_limit+'% max',u.allow_returns?'Refunds allowed':'No refunds',u.restricted?'Restricted offers':''):'Management',
 toggle?rowTools(rights,toggle):'—'];
 }))+'</section>'}
function expenses(){content().innerHTML=page('Expenses','Record operating costs by branch')+'<section class="card"><h2>Add expense</h2><form data-form="expense"><div class="grid"><label>Branch<select name="branch" required>'+opt(cat.branches,branch,'Select branch')+'</select></label><label>Description<input name="description" maxlength="250" required></label><label>Amount (PHP)<input name="amount" type="number" min=".01" step=".01" required></label></div><div class="form-actions"><button class="primary">Save expense</button></div></form><p class="muted small">Expenses are included in the dashboard and sales report totals.</p></section>'}
function account(){
 const owner=user.role==='OWNER',staff=user.role==='CASHIER';
 const role=user.role_name||({OWNER:'Owner',ADMIN:'Administrator',CASHIER:'Cashier'})[user.role];
 const initials=user.name.split(/\s+/).slice(0,2).map(n=>n[0]).join('');
 const row=(label,value)=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`;
 const access=staff?[
   row('Assigned branch',branchLabel(user.branch_id)),
   ...(user.pos?[row('Discount limit',user.discount_limit+'%'),row('Refunds',user.allow_returns?'Allowed':'Requires approval')]:[]),
   ...(!user.pos?[row('Tools',nav.filter(([key])=>canView(key)&&!['account','help'].includes(key)).map(x=>x[2]).join(', ')||'Account only')]:[])
 ].join(''):row('Access','Back office')+row('Branch access','All branches');
 content().innerHTML=page('My account',user.business,'<button type="button" data-tour><i data-ez-icon="circle-play"></i> Replay guide</button>')+
 `<div class="profile-grid">
   <section class="card identity-card">
     <div class="identity-heading"><span aria-hidden="true">${esc(initials)}</span><div><h2>${esc(user.name)}</h2><span>${esc(role)}</span></div></div>
     <dl>${row('Email',user.email)}${owner?row('Branch access','All branches'):row('Business',user.business)}</dl>
     <button type="button" data-action="logout">Sign out</button>
   </section>
   ${owner?planPanel():`<section class="card privileges"><h2><i data-ez-icon="badge-check"></i> Your access</h2><dl>${access}</dl>
   <p class="small muted">Contact the business owner to update your permissions.</p></section>`}
 </div>`+(user.pos||isAdmin()?'<section id="register-hardware" class="card"></section>':'')+
 (owner?EzAppearance.editor(user.appearance,user.business):'');
 const hardware=R('#register-hardware');
 if(hardware)EzHardware.mount(hardware,user);
 const f=R('#appearance-form');if(f)EzAppearance.preview(f,user.business);
}
async function render(){const ticket=++version;try{if(!content())return;if(!content().hasChildNodes()&&['dashboard','reports','inventory','users','transactions'].includes(view))content().innerHTML=loadingMarkup();if(!canView(view))view='account';if(growthViews.includes(view))await growthView(ticket);else if(view==='goals')await goalView(ticket);
 else if(view==='reports'&&user.tier==='Free')content().innerHTML=page('Reports','Detailed sales analysis')+lockedPanel('Pro','Break down sales by item, category, employee and payment. Your dashboard summary stays available.');
 else if(['clock','kitchen','settings','apps','help'].includes(view))await operationsView(ticket);else if(view==='dashboard')await reports(ticket);else if(view==='reports')await showInsights(ticket);else if(view==='pos')renderPos();else if(view==='catalog')await itemLibrary(ticket);else if(view==='inventory')await warehouseView(ticket);else if(view==='branches'){
   branchesView();
   if(user.tier==='Free'&&cat.branches.length)R('[data-form=branch]').closest('section').outerHTML=lockedPanel('Pro','Add more branches and transfer stock across locations.');
 }else if(view==='users')await teamView(ticket);else if(view==='transactions')await ledgerPage(ticket);else if(view==='members')await membersPage(ticket);else if(view==='shifts')await shiftsPage(ticket);else if(view==='expenses')expenses();else account()}catch(e){if(ticket===version&&content())content().innerHTML='<div class="notice bad">'+esc(e.message)+'</div>';toast(e.message)}}
async function reload(){await loadCatalog();shell();await render()}
async function receipt(id,fresh=false){
 const signedIn=user;
 const r=await api('/receipt'+query({id}));
 if(user===signedIn && user?.access)EzHardware.openReceipt(r,user,fresh);
}
let adminView='dashboard',adminPage=1,adminFilter='',adminCollapsed=false,platformSummary={},platformPayments=[],platformAudit=[];
const adminNav=[['dashboard','▦','Dashboard'],['inquiries','✉','Sales Inquiries'],['accounts','▤','Account Directory'],['applications','▧','New Account Applications'],['payments','₱','Subscriptions & Payments'],['assistant','✦','Ezer AI'],['support','✉','Support chat'],['logs','☷','System Logs']];
const formatDate=v=>v?new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v)):'';
const statusPill=(v,bad=false)=>'<span class="pill '+(bad?'bad':'')+'">'+esc(v)+'</span>';
const reviewPill=a=>statusPill(a.application_status,a.application_status==='REJECTED');
const accessPill=a=>statusPill(a.access?'Enabled':'Blocked',!a.access);
const expired=a=>['TRIAL','PAID'].includes(a.status)&&a.expires_at&&Date.parse(a.expires_at)<=Date.now();
const payPill=a=>statusPill(expired(a)?a.status+' · EXPIRED':a.status,expired(a)||['UNPAID','HOLD','PENDING'].includes(a.status));
const followLabels={ENDING:'Trials ending in 7 days',RENEW:'Renewals due in 7 days',EXPIRED:'Expired',READY:'Approved, awaiting setup'};
function matchesAccount(a,key){
 switch(key){
  case '':return true;
  case 'ACTIVE':return a.access;
  case 'BLOCKED':return !a.access;
  case 'READY':return a.application_status==='APPROVED'&&a.status==='PENDING';
  case 'EXPIRED':return !!expired(a);
  case 'ENDING':case 'RENEW':return a.access&&a.status===(key==='ENDING'?'TRIAL':'PAID')&&daysLeft(a)<=7;
  default:return a.status===key;
 }
}
function followUp(){
 const queues=[['inquiries','New','New inquiries',inquiries.filter(x=>x.status==='New').length],
  ['applications','PENDING','Awaiting review',accounts.filter(a=>a.application_status==='PENDING').length],
  ...['READY','ENDING','RENEW'].map(k=>['accounts',k,followLabels[k],accounts.filter(a=>matchesAccount(a,k)).length])];
 return `<section class="card next-steps"><h2>Follow up</h2><div>${queues.map(([v,k,title,n])=>`<button data-admin-view="${v}" data-queue="${k}"><b>${n}</b><span>${title}</span><span aria-hidden="true">→</span></button>`).join('')}</div></section>`;
}
const daysLeft=a=>a.expires_at?Math.max(0,Math.ceil((new Date(a.expires_at)-Date.now())/86400000)):'—';
const adminStats=items=>'<div class="stats admin-stats">'+items.map(([k,v,n])=>'<div class="card stat"><small>'+esc(k)+'</small><b>'+esc(v)+'</b>'+(n?'<p class="small muted">'+esc(n)+'</p>':'')+'</div>').join('')+'</div>';
function platformView(){EzAppearance.apply(EzAppearance.defaults);
 root.innerHTML='<div class="shell admin-shell '+(adminCollapsed?'collapsed':'')+'"><aside><div class="brand"><img src="/ezermate-logo.png" alt=""><span><strong>Ezermate Systems</strong><small>Admin Control</small></span></div><nav class="nav">'+groupedNav(adminNav,adminView,true)+'</nav><div class="aside-bottom"><div class="profile"><strong>Platform Administrator</strong><p class="small sidebar-subtitle">Subscription management</p></div><button data-action="platform-logout">Sign out</button></div></aside><div class="main"><header class="top"><div class="top-left"><button type="button" class="mobile-nav-trigger" aria-label="Open navigation" aria-expanded="false" data-mobile-menu>☰</button><button class="toggle" data-action="admin-collapse" aria-label="Toggle navigation">☰</button><div><strong>Welcome back, Admin!</strong><p class="small muted">'+esc(localDate(new Date()))+'</p></div></div><div class="top-right"><a class="small" href="/">Website</a><button data-action="platform-refresh" title="Refresh">↻ Refresh</button><button class="admin-mobile-logout" data-action="platform-logout">Sign out</button></div></header><main class="content" id="admin-content"></main></div></div>';
 renderAdminContent();
}
function renderAdminContent(){const el=document.getElementById('admin-content');if(!el)return;
 if(adminView==='assistant')return assistantSettings(el);
 if(adminView==='support')return supportView(el).catch(e=>toast(e.message));
 if(adminView==='dashboard'){
 const s=platformSummary;
 el.innerHTML=page('Subscription Dashboard','Review trials, renewals and verified collections','<div class="op-tools"><button data-tour>Replay guide</button><button class="primary" data-action="publish-offer">Website pricing</button></div>')+followUp()+adminStats([['Verified collections this month',money(s.month),'Manually confirmed receipts'],['Lifetime collections',money(s.lifetime),'Actual recorded subscription payments'],['Estimated outstanding',money(s.due),'Configured fees for unpaid / expired accounts'],['Total businesses',s.total||0],['Free & active',accounts.filter(a=>a.status==='FREE'&&a.access).length],['Active trials',s.trials||0],['Paid & active',s.paid||0],['Active paid monthly fees',money(accounts.reduce((sum,a)=>sum+(a.status==='PAID'&&a.access?Number(a.subscription_cents):0),0))],['Pending applications',s.pending||0],['Blocked / inactive',Math.max(0,Number(s.total||0)-Number(s.active||0))]])+'<div class="split"><section class="card"><h2>Subscription collections · last 30 days</h2>'+EzAppearance.chart(s.daily||[],'day','amount','area','Subscription collections')+'</section><section class="card"><h2>Account access overview</h2>'+table(['Status','Accounts'],[['Active',esc(s.active||0)],['Pending review',esc(s.pending||0)],['Inactive / blocked',esc(Math.max(0,Number(s.total||0)-Number(s.active||0))) ]])+'<p class="small muted">Outstanding uses configured fees. Check actual collections before following up.</p></section></div>';
 return}
 const titles={inquiries:['Sales Inquiries','Review the latest 1,000 website inquiries and track follow-up.'],accounts:['Account Directory','Manage business owners, branches, users and subscriptions.'],applications:['New Account Applications','Review business registrations and manually confirm owner email before approval.'],payments:['Subscriptions & Payments','Record payments after checking actual receipt. Subscription activation is a separate action.'],logs:['System Logs','Platform actions and subscription changes.']};
 const [title,desc]=titles[adminView];
 el.innerHTML=page(title,desc,(adminView==='inquiries'?'<button class="primary" data-action="publish-offer">Website pricing</button>':adminView==='payments'?'<button class="primary" data-action="new-payment">+ Record payment</button>':''))+'<section class="card"><div class="admin-toolbar"><label>Search<input id="account-search" placeholder="'+(adminView==='payments'?'Business, reference or method':adminView==='logs'?'Business, action or remarks':'Business, owner or email')+'" value="'+esc(search)+'"></label>'+((adminView==='accounts'||adminView==='applications'||adminView==='inquiries')?'<label>Status<select id="admin-filter">'+(adminView==='accounts'?['',...Object.keys(followLabels),'ACTIVE','BLOCKED','FREE','TRIAL','PAID','UNPAID','HOLD','PENDING']:adminView==='inquiries'?['',...leadStatuses]:['','PENDING','APPROVED','REJECTED']).map(v=>'<option value="'+v+'" '+(v===adminFilter?'selected':'')+'>'+esc(followLabels[v]||v||'All statuses')+'</option>').join('')+'</select></label>':'')+'</div><div id="account-table"></div></section>';
 renderAccounts();
}
function renderAccounts(){const el=document.getElementById('account-table');if(!el)return;const match=(...v)=>v.some(x=>String(x??'').toLowerCase().includes(search.toLowerCase()));let rows=[],heads=[];
 if(adminView==='inquiries'){heads=['Business & contact','Received','Service','Status','Action'];rows=inquiryRows(match)}
 else if(adminView==='accounts'){
  heads=['Business & owner','Plan & fee','Subscription','Expiry','Access','Actions'];
  rows=accounts.filter(a=>match(a.name,a.owner_name,a.owner_email,a.plan)&&matchesAccount(a,adminFilter))
   .sort((a,b)=>['ENDING','RENEW'].includes(adminFilter)?Date.parse(a.expires_at)-Date.parse(b.expires_at):0)
   .map(a=>[linesOf(a.name,a.owner_name,a.owner_email,'Joined '+formatDate(a.created_at)),
    linesOf(a.plan,money(a.subscription_cents),a.branches+(+a.branches===1?' branch':' branches')+' · '+a.user_count+(+a.user_count===1?' user':' users')),payPill(a),
    a.expires_at?linesOf(formatDate(a.expires_at),daysLeft(a)?daysLeft(a)+(daysLeft(a)===1?' day left':' days left'):'Expired'):'—',accessPill(a),
    rowTools(`<button data-detail="${a.id}">View</button><button data-manage="${a.id}" class="primary">Manage</button>`)]);
 }
 else if(adminView==='applications'){
  heads=['Business & owner','Contact','Review','Plan & access','Actions'];
  rows=accounts.filter(a=>match(a.name,a.owner_name,a.owner_email,a.owner_phone)&&(!adminFilter||a.application_status===adminFilter)).map(a=>[
   linesOf(a.name,a.owner_name,'Received '+formatDate(a.created_at)),linesOf(a.owner_email,a.owner_phone),
   reviewPill(a)+'<small>'+(a.email_reviewed_at?'Email confirmed':'Email unconfirmed')+'</small>',
   linesOf(a.requested_plan||'No request','Assigned · '+a.plan)+accessPill(a),
   rowTools(`<button data-detail="${a.id}">View</button><button data-review="${a.id}" class="primary">Review</button>`)]);
 }
 else if(adminView==='payments'){
  heads=['Business & plan','Amount','Payment','Paid','Recorded'];
  rows=platformPayments.filter(p=>match(p.business,p.plan,p.reference,p.method,p.id)).map(p=>[
   linesOf(p.business,p.plan),linesOf(money(p.amount_cents),'Verified manually'),linesOf(p.method,p.reference,'ID · '+p.id.slice(0,8)),esc(localDate(p.paid_at)),esc(localDate(p.recorded_at))]);
 }
 else if(adminView==='logs'){heads=['Date','Business','Action','Remarks'];rows=platformAudit.filter(a=>match(a.business,a.action,a.remarks)).map(a=>[esc(localDate(a.created_at)),esc(a.business),esc(a.action.replaceAll('_',' ')),esc(a.remarks)])}
 const pages=Math.max(1,Math.ceil(rows.length/10));adminPage=Math.min(adminPage,pages);
 el.innerHTML=(rows.length?table(heads,rows.slice((adminPage-1)*10,adminPage*10)):empty('No matching records'))+'<div class="admin-pagination"><span class="small muted">'+rows.length+' records · Page '+adminPage+' of '+pages+'</span><button data-action="admin-prev" '+(adminPage<=1?'disabled':'')+'>Previous</button><button data-action="admin-next" '+(adminPage>=pages?'disabled':'')+'>Next</button></div>';
}
const leadStatuses=['New','Contacted','Quoted','Won','Closed'];
let inquiries=[], publicOffer={};
function inquiryRows(match){
 return inquiries.filter(a=>match(a.business,a.email,a.name,a.message,a.service)&&(!adminFilter||a.status===adminFilter))
   .map(a=>[linesOf(a.business,a.name,a.email),esc(localDate(a.created_at)),esc(a.service),
    statusPill(a.status),'<button data-inquiry="'+a.id+'">View inquiry</button>']);
}
const proScope='Ezermate Pro includes checkout, inventory and purchase orders, staff roles and timecards, loyalty, reports, kitchen tools and read-only integrations. Internet and compatible devices are required.';
function offerDialog(){
 const rate=publicOffer.monthly_cents;
 const d=adminDialog('Website pricing · Ezermate Pro',`<form data-form="offer">
  <input type="hidden" name="revision" value="${publicOffer.revision}">
  <label>Monthly subscription (PHP)
   <input type="number" name="amount" min="0.01" max="10000000" step=".01" placeholder="Request a quote" value="${rate?(Number(rate)/100).toFixed(2):''}">
  </label>
  <label>Public description<textarea name="details" rows="4" maxlength="400" placeholder="Describe the included branches, registers and setup services.">${esc(publicOffer.details)}</textarea></label>
  <div class="scope-tools"><button type="button" data-insert-scope>Add Pro description</button><span class="muted small" id="scope-count"></span></div>
  <div class="pricing-preview"><span>Website preview · after the trial</span><b id="offer-price"></b><p id="offer-scope"></p></div>
  <p class="small muted">Leave the price blank for quotes. The feature checklist stays visible. Only the public offer changes. Existing subscriptions and private quotes keep their terms.</p>
  ${formActions('Publish website pricing')}
 </form>`);
 const f=d.querySelector('form'),{amount,details}=f.elements;
 f.oninput=()=>{
  d.querySelector('#offer-price').textContent=amount.value?money(cents(amount.value))+' / month':'Request a quote';
  d.querySelector('#offer-scope').textContent=details.value.trim()||'Tell us how many stores and counters you run. We’ll confirm your monthly fee in pesos and any setup costs before you subscribe.';
  d.querySelector('#scope-count').textContent=details.value.length+' / 400';
  details.required=!!amount.value;
  d.querySelector('[data-insert-scope]').disabled=details.value.includes(proScope)||details.value.trim().length+1+proScope.length>400;
 };
 bindScope(f);f.oninput();
}
function bindScope(f){
 const details=f.elements.details;
 f.querySelector('[data-insert-scope]').onclick=e=>{
  const next=[details.value.trim(),proScope].filter(Boolean).join('\n');
  if(next.length>details.maxLength){details.setCustomValidity('Shorten the terms to add the Pro description.');details.reportValidity();return}
  details.value=next;details.dispatchEvent(new Event('input',{bubbles:true}));details.focus();
 };
 details.addEventListener('input',()=>{
  details.setCustomValidity('');
  f.querySelector('[data-insert-scope]').disabled=details.value.includes(proScope);
 });
 details.dispatchEvent(new Event('input',{bubbles:true}));
}
function quoteText(lead,quote){
 return ['EZERMATE SYSTEMS', 'POS quotation · '+lead.id.slice(0,8).toUpperCase()+' · Revision '+quote.revision,
  'Prepared for '+lead.business+' · '+lead.name,
  'Issued '+localDate(quote.created_at)+' (Manila)','Valid through '+quote.valid_until+' (Manila)','',
  'Monthly subscription   '+money(quote.monthly_cents),'One-time setup   '+money(quote.setup_cents),
  'First month including setup   '+money(Number(quote.monthly_cents)+Number(quote.setup_cents)),
  '',quote.details,'','Contact inquiries@ezermatesystems.com','This quotation is not a payment receipt.'].join('\n');
}
function quotePreview(lead,quote){
 const first=Number(quote.monthly_cents)+Number(quote.setup_cents);
 return `<section id="quote-preview">
   <div class="quote-banner"><strong>ezermate</strong><span>POS quotation · ${lead.id.slice(0,8).toUpperCase()} · Revision ${quote.revision}</span></div>
   <div class="quote-sub"><div>Prepared for <b>${esc(lead.business)}</b>${esc(lead.name)}</div>
     <div>Valid through <b>${esc(quote.valid_until)}</b>Issued ${esc(localDate(quote.created_at))} (Manila)</div></div>
   <div class="quote-line">Monthly subscription <b>${money(quote.monthly_cents)}</b></div>
   <div class="quote-line">One-time setup <b>${money(quote.setup_cents)}</b></div>
   <div class="quote-line quote-total">First month including setup <b>${money(first)}</b></div>
   <h3>Scope and terms</h3><div class="lead-body">${esc(quote.details)}</div>
   <p class="small">inquiries@ezermatesystems.com · Quotation only. No payment recorded.</p>
 </section>`;
}
async function openInquiry(id){
 const lead=inquiries.find(a=>a.id===id);
 if(!lead)return;
 const d=adminDialog('Sales inquiry · '+lead.business,`<p>${esc(lead.name)} · ${esc(lead.email)}</p>
   <p>${esc(lead.service)} · ${esc(localDate(lead.created_at))}</p>
   <p class="notice lead-body">${esc(lead.message)}</p>
   <form data-form="inquiry">
     <input type="hidden" name="id" value="${lead.id}">
     <input type="hidden" name="previous" value="${esc(lead.status)}">
     <label>Follow-up status<select name="status">${leadStatuses.map(s=>'<option '+(s===lead.status?'selected':'')+'>'+s+'</option>').join('')}</select></label>
     <div class="form-actions"><button>Save status</button></div>
   </form><div id="quotes" role="region" aria-label="Quotations">Loading quotations…</div>`);
 const target=d.querySelector('#quotes');
 let quotes;
 try{quotes=await api('/platform/quotes'+query({id}))}
 catch(e){target.textContent=e.message;return}
 if(!d.isConnected)return;
 const current=quotes[0], amount=current?.monthly_cents??publicOffer.monthly_cents;
 const closed=['Won','Closed'].includes(lead.status);
 target.innerHTML=`<h2>Private quotation</h2>
   ${current?`${quotePreview(lead,current)}
    <div class="form-actions"><button type="button" id="copy-quote">Copy quotation</button><button type="button" id="print-quote">Print / Save PDF</button></div>`:''}
   ${closed?'<p>Reopen the inquiry to create another quotation.</p>':`
   <form data-form="quote">
    <input type="hidden" name="id" value="${lead.id}">
    <input type="hidden" name="previous" value="${esc(lead.status)}">
    <input type="hidden" name="revision" value="${current?.revision||0}">
    <div class="grid">
    <label>Monthly fee (PHP)<input name="amount" type="number" min="0.01" step=".01" max="10000000" required value="${amount?(Number(amount)/100).toFixed(2):''}"></label>
    <label>One-time setup (PHP)<input name="setup" type="number" min="0" step=".01" max="10000000" required value="${(Number(current?.setup_cents||0)/100).toFixed(2)}"></label>
    <label>Valid through (Manila)<input name="validUntil" type="date" required min="${day()}" value="${esc(current?.valid_until||'')}"></label>
    </div>
    <label>Scope and terms<textarea name="details" maxlength="1600" rows="3" required>${esc(current?.details??publicOffer.details)}</textarea></label>
    <div class="scope-tools"><button type="button" data-insert-scope>Add Pro description</button><span id="quote-total" aria-live="polite"></span></div>
    <p class="small muted">Saving marks this inquiry as Quoted and keeps previous revisions. Share the saved quotation manually. No email, payment or account change occurs.</p>
    ${formActions(current?'Save revised quotation':'Save quotation')}
   </form>`}
   ${quotes.length>1?'<details><summary>Previous revisions ('+(quotes.length-1)+')</summary>'+quotes.slice(1).map(q=>'<pre class="notice lead-body">'+esc(quoteText(lead,q))+'</pre>').join('')+'</details>':''}`;
 const quoteForm=d.querySelector('[data-form=quote]');
 if(quoteForm){
  quoteForm.oninput=()=>{
   const {amount,setup}=quoteForm.elements;
   d.querySelector('#quote-total').textContent=amount.value?'First month · '+money(cents(amount.value)+cents(setup.value)):'';
  };
  bindScope(quoteForm);quoteForm.oninput();
 }
 if(!current)return;
 d.querySelector('#copy-quote').onclick=async()=>{
  try{await navigator.clipboard.writeText(quoteText(lead,current));d.querySelector('#copy-quote').textContent='Copied'}
  catch{const range=document.createRange();range.selectNodeContents(d.querySelector('#quote-preview'));window.getSelection().removeAllRanges();window.getSelection().addRange(range);d.querySelector('#copy-quote').textContent='Text selected · copy manually'}
 };
 d.querySelector('#print-quote').onclick=()=>{
   document.getElementById('quote-paper')?.remove();
   // Print a document outside the scrollable dialog so long terms can paginate.
   const copy=d.querySelector('#quote-preview').cloneNode(true);
   copy.id='quote-paper';
   document.body.append(copy);
   window.addEventListener('afterprint',()=>copy.remove(),{once:true});
   try{window.print()}finally{setTimeout(()=>copy.remove(),60000)}
  };
}
async function platformLoad(){const [a,s,p,l,leads,offer]=await Promise.all([api('/platform/accounts'),api('/platform/summary'),api('/platform/payments'),api('/platform/audit'),api('/platform/inquiries'),api('/offer')]);inquiries=leads;publicOffer=offer;accounts=a;platformSummary=s;platformPayments=p;platformAudit=l;platformAuthed=true;platformView();if(adminView==='dashboard')await runGuide()}
function adminDialog(title,body){document.querySelector('#sub-dialog')?.remove();const d=document.createElement('dialog');d.id='sub-dialog';d.className='admin-dialog';d.innerHTML='<div class="pagehead"><h2>'+esc(title)+'</h2><button type="button" data-action="close-sub" aria-label="Close">✕</button></div>'+body;document.body.append(d);d.showModal();return d}
function formActions(label='Save changes'){return '<div class="form-actions"><button class="primary">'+esc(label)+'</button><button type="button" data-action="close-sub">Cancel</button></div>'}
async function manage(id){const a=accounts.find(x=>x.id===id);if(!a)return;
 const d=adminDialog('Manage subscription · '+a.name,'<form data-form="subscription"><input type="hidden" name="workspace" value="'+id+'"><div class="grid"><datalist id="plan-names"><option value="Ezermate Free"><option value="Ezermate Pro"><option value="Ezermate Business"><option value="30-day trial"></datalist><label>Assigned plan<input list="plan-names" name="plan" maxlength="80" required value="'+esc(a.plan)+'"></label><label>Subscription amount (PHP)<input name="amount" type="number" step=".01" min="0" max="10000000" required value="'+(Number(a.subscription_cents)/100).toFixed(2)+'"></label><label>Payment status<select name="status">'+['PENDING','FREE','TRIAL','PAID','UNPAID','HOLD'].map(s=>'<option '+(a.status===s?'selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Next payment / expiry (Manila)<input name="expiry" type="date" value="'+esc(formatDate(a.expires_at))+'"></label><label>Change type<select name="reason"><option>Account updated</option><option>Initial subscription</option><option>Renewal</option><option>Upgrade</option><option>Downgrade</option><option>On hold</option><option>Reactivated</option><option>Marked unpaid</option></select></label></div><label>Remarks<input name="remarks" required maxlength="400"></label><p class="small muted">Leave expiry blank to start a 30-day trial. Payment status alone does not create a payment receipt. Account approval and access controls are separate.</p>'+formActions('Save subscription')+'</form><h2>Subscription history</h2><div id="history" class="scroll">Loading…</div>');
 bindPlan(R('[data-form=subscription]',d));
 try{const h=await api('/platform/history'+query({workspace:id}));if(d.isConnected)d.querySelector('#history').innerHTML=h.length?table(['Date','Status change','Plan','Expiry','Remarks'],h.map(x=>[esc(localDate(x.created_at)),esc(x.old_status+' → '+x.new_status),esc(x.plan),esc(formatDate(x.expires_at)),esc(x.remarks)])):empty('No subscription history')}catch(e){toast(e.message)}
}
function reviewAccount(id){const a=accounts.find(x=>x.id===id);if(!a)return;adminDialog('Review application · '+a.name,'<div class="notice"><strong>'+esc(a.owner_name||'Business owner')+'</strong><p>'+esc(a.owner_email)+' · '+esc(a.owner_phone||'No phone provided')+'</p><p>Received: '+esc(localDate(a.created_at))+'</p></div><form data-form="review"><input type="hidden" name="workspace" value="'+id+'"><label class="check"><input type="checkbox" name="emailReviewed" '+(a.email_reviewed_at?'checked':'')+'> I have manually confirmed this owner’s email / identity</label><label>Decision<select name="decision">'+['PENDING','APPROVED','REJECTED'].map(s=>'<option '+(a.application_status===s?'selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Review remarks<input name="remarks" maxlength="500" required value="'+esc(a.review_note||'')+'"></label><p class="small muted">Approval does not automatically activate paid access. Assign a trial or paid subscription in Account Directory. Email OTP is not yet automated.</p>'+formActions('Save review')+'</form>')}
function accessAccount(id){const a=accounts.find(x=>x.id===id);if(!a)return;adminDialog((a.access_enabled?'Suspend':'Enable')+' access · '+a.name,'<p class="muted">This independently controls POS access for the entire business. Existing subscription dates and payment records are preserved. Users can still sign in to see their blocked status.</p><form data-form="access"><input type="hidden" name="workspace" value="'+id+'"><input type="hidden" name="enabled" value="'+(!a.access_enabled)+'"><label>Reason / remarks<input name="remarks" required maxlength="500"></label>'+formActions(a.access_enabled?'Suspend access':'Enable access')+'</form>')}
async function detailAccount(id){const a=accounts.find(x=>x.id===id);if(!a)return;const d=adminDialog('Business account · '+a.name,'<div id="detail-body">Loading…</div>');try{const v=await api('/platform/detail'+query({workspace:id}));if(!d.isConnected)return;d.querySelector('#detail-body').innerHTML='<div class="notice"><strong>'+esc(a.owner_name||'Owner')+'</strong><p>'+esc(a.owner_email)+'</p><p>'+esc(a.plan)+' · '+esc(a.status)+' · '+(a.access?'Enabled':'Blocked')+'</p></div><h2>Branches</h2>'+(v.branches.length?table(['Name','Address','Status'],v.branches.map(b=>[esc(b.name),esc(b.address),b.active?'Active':'Disabled'])):empty('No branches'))+'<h2>Users</h2>'+(v.users.length?table(['Name / email','Role','Branch','Status','Action'],v.users.map(u=>['<strong>'+esc(u.name)+'</strong><small>'+esc(u.email)+'</small>',esc(u.role),esc(u.branch||'All'),u.active?'Active':'Disabled',u.role==='OWNER'?'Protected':'<button data-staff="'+u.id+'" data-workspace="'+id+'" data-enabled="'+(!u.active)+'">'+(u.active?'Disable':'Enable')+'</button>'])):empty('No users'))+'<h2>Verified subscription payment history</h2>'+(v.payments.length?table(['Date','Amount','Method','Reference'],v.payments.map(p=>[esc(localDate(p.paid_at)),money(p.amount_cents),esc(p.method),esc(p.reference)])):empty('No payments recorded'))+'<div class="form-actions"><button class="primary" data-manage="'+id+'">Manage subscription</button><button data-payment-account="'+id+'">Record payment</button><button class="'+(a.access_enabled?'caution':'')+'" data-access="'+id+'">'+(a.access_enabled?'Suspend access':'Enable access')+'</button></div>'}catch(e){toast(e.message)}}
function paymentDialog(id=''){const eligible=accounts.filter(a=>a.application_status==='APPROVED');adminDialog('Record verified subscription payment','<form data-form="platform-payment"><label>Business<select name="workspace" required>'+opt(eligible,id,'Select approved business')+'</select></label><div class="grid"><label>Amount received (PHP)<input type="number" name="amount" min=".01" max="10000000" step=".01" required></label><label>Payment method<select name="method"><option>GCASH</option><option>BANK</option><option>CASH</option><option>CARD</option><option>OTHER</option></select></label><label>Payment reference / receipt number<input name="reference" maxlength="120" required></label><label>Date paid (Manila)<input type="date" name="paid" max="'+day()+'" value="'+day()+'" required></label></div><label>Remarks<input name="remarks" maxlength="500" required></label><label class="check"><input name="verified" type="checkbox" required> I have verified the actual payment was received.</label><p class="small muted">The record is separate from retail POS sales and does not automatically extend the subscription. Use Manage subscription after recording a renewal.</p>'+formActions('Record payment')+'</form>')}
function staffDialog(t){adminDialog('Change staff access','<form data-form="staff-access"><input name="workspace" type="hidden" value="'+t.dataset.workspace+'"><input name="user" type="hidden" value="'+t.dataset.staff+'"><input name="enabled" type="hidden" value="'+t.dataset.enabled+'"><p class="muted">'+(t.dataset.enabled==='true'?'Enable':'Disable')+' this staff account. Disabling signs the user out.</p><label>Reason<input name="remarks" maxlength="500" required></label>'+formActions('Save access')+'</form>')}
document.addEventListener('submit',async e=>{const f=e.target;if(!f.dataset.form)return;e.preventDefault();if(submitting)return;const kind=f.dataset.form,b=fields(f),btn=f.querySelector('button:not([type=button])');submitting=true;f.setAttribute('aria-busy','true');if(btn)btn.disabled=true;try{
if(kind==='login'){await api('/login','POST',b);await start()}
else if(kind==='register'){await api('/register','POST',{...b,trial:true});
 history.replaceState(null,'',location.pathname);
 accessNotice('Application received',`<p>We’ll review ${esc(b.business)} and confirm your email before activating your trial.</p>
 <p>Sign in with ${esc(b.email)} to check your status. Your trial starts on activation.</p>`,true)}
else if(kind==='platform-login'){await api('/platform/login','POST',b);await platformLoad()}
else if(kind==='appearance'){const payload=EzAppearance.normalize(b);user.appearance=await api('/appearance','PATCH',payload);shell();await render();toast('Workspace appearance saved')}
else if(kind==='dates'){from=b.from;to=b.to;await render()}
else if(kind==='branch'){await api('/branches','POST',b);await reload();toast('Branch created')}
else if(kind==='user'){await api('/users','POST',b);await render();toast('User created')}
else if(kind==='stock'){await api('/stock','POST',{branch,product:b.product,delta:Number(b.delta),threshold:Number(b.threshold),remarks:b.remarks});await reload();toast('Stock saved')}
else if(kind==='expense'){await api('/expenses','POST',{branch:b.branch,description:b.description,amount:cents(b.amount)});f.reset();toast('Expense saved')}
else if(kind==='checkout'){requestId??=crypto.randomUUID();const result=await submitSale({branch,request:requestId,payment:b.payment,reference:b.reference,tender:cents(b.tender),items:rowsOfCart(),pickup:ticketState.pickup,held:ticketState.held,
 member:ticketState.member?.id,dining:b.dining,dealValue:ticketState.deal?.settings.value,deal:ticketState.deal?.id,revision:ticketState.deal?.revision,discount:ticketState.discount,reason:ticketState.reason,redeem:totals().redeemed,expected:totals().total});if(!result)return;resetTicket();
 // The order is committed. A printer or refresh problem must never resubmit it.
 renderPos();
 try{await receipt(result.id,result.newSale===true)}
 catch{toast('Sale saved. Reprint from Transactions.')}
 try{await reload()}catch{toast('Sale saved. Refresh the catalog before the next sale.')}
}
else if(kind==='subscription'){await api('/platform/subscription','PATCH',{workspace:b.workspace,status:b.status,plan:b.plan,amount:cents(b.amount),remarks:b.reason+' · '+b.remarks,expiresAt:b.expiry?b.expiry+'T23:59:59+08:00':null});document.querySelector('#sub-dialog')?.remove();await platformLoad();toast('Subscription updated')}
else if(kind==='offer'){
 await api('/platform/offer','PATCH',{monthly:b.amount?cents(b.amount):null,details:b.details.trim(),revision:Number(b.revision)});
 document.querySelector('#sub-dialog')?.remove();await platformLoad();toast('Website pricing updated')
}
else if(kind==='quote'){
 await api('/platform/quotes','POST',{id:b.id,monthly:cents(b.amount),setup:cents(b.setup),revision:Number(b.revision),
  previous:b.previous,details:b.details,validUntil:b.validUntil});
 document.querySelector('#sub-dialog')?.remove();await platformLoad();await openInquiry(b.id);
 document.getElementById('quote-preview')?.scrollIntoView({block:'nearest'});toast('Quotation saved')
}
else if(kind==='inquiry'){
 await api('/platform/inquiries','PATCH',b);
 document.querySelector('#sub-dialog')?.remove();await platformLoad();toast('Follow-up status updated')
}
else if(kind==='review'){await api('/platform/review','PATCH',{workspace:b.workspace,decision:b.decision,emailReviewed:b.emailReviewed==='on',remarks:b.remarks});document.querySelector('#sub-dialog')?.remove();await platformLoad();toast('Review saved')}
else if(kind==='access'){await api('/platform/access','PATCH',{workspace:b.workspace,enabled:b.enabled==='true',remarks:b.remarks});document.querySelector('#sub-dialog')?.remove();await platformLoad();toast('Access updated')}
else if(kind==='staff-access'){await api('/platform/user-access','PATCH',{workspace:b.workspace,user:b.user,enabled:b.enabled==='true',remarks:b.remarks});document.querySelector('#sub-dialog')?.remove();await platformLoad();await detailAccount(b.workspace);toast('Staff access updated')}
else if(kind==='platform-payment'){await api('/platform/payments','POST',{workspace:b.workspace,amount:cents(b.amount),method:b.method,reference:b.reference,paidAt:b.paid+'T00:00:00+08:00',remarks:b.remarks,verified:b.verified==='on'});document.querySelector('#sub-dialog')?.remove();await platformLoad();toast('Payment recorded')}
}catch(err){
 if(f.closest('dialog')){
  let alert=f.querySelector('[role="alert"]');
  if(!alert){alert=document.createElement('p');alert.setAttribute('role','alert');alert.className='notice bad';f.append(alert)}
  alert.textContent=err.message;alert.scrollIntoView({block:'nearest'});
 }else toast(err.message)
}finally{submitting=false;f.removeAttribute('aria-busy');if(btn?.isConnected)btn.disabled=false}});
document.addEventListener('click',async e=>{const t=e.target.closest('button');if(!t||submitting)return;if(t.hasAttribute('data-password-toggle')){const input=t.closest('.password-wrap').querySelector('input');const visible=input.type==='password';input.type=visible?'text':'password';t.setAttribute('aria-pressed',String(visible));t.setAttribute('aria-label',visible?'Hide password':'Show password');t.querySelector('span').textContent=visible?'Hide':'Show';t.querySelector('.password-eye-slash').toggleAttribute('hidden',!visible);return}try{
if(t.dataset.setup&&t.dataset.setup!==branch){branch=t.dataset.setup;await loadCatalog()}
if(t.dataset.view){if(!canView(t.dataset.view))return; if(t.dataset.view!==view){opsTab='';stockTab='overview'}window.scrollTo(0,0);view=t.dataset.view;if(view==='catalog')libraryState={...newList(),tab:t.dataset.setup!==undefined&&!cat.categories.length?'categories':'list'};editId=null;filter='';search='';shell();await render();
 if(t.dataset.action==='printer-settings')document.getElementById('register-hardware')?.scrollIntoView({block:'center'});
 return}
if(t.hasAttribute('data-category')){filter=t.dataset.category;search='';renderPos();return}
if(t.dataset.add){increment(t.dataset.add,1);return}
if(t.dataset.minus){increment(t.dataset.minus,-1);return}
if(t.dataset.receipt){await receipt(t.dataset.receipt);return}
if(t.dataset.user){
 const member=team.find(x=>x.id===t.dataset.user),active=t.dataset.active==='true';
 if(!member)return;
 retailDialog((active?'Enable ':'Disable ')+member.name,'<p>'+esc(member.email)+'</p><p>'+(active?'Allow this employee to sign in again?':'This signs the employee out of their active sessions. Their history is retained.')+'</p>',async()=>{
   await api('/users/status','PATCH',{id:member.id,active});await render();
 },active?'Enable access':'Disable access');return
}
if(t.dataset.adminView){adminView=t.dataset.adminView;adminPage=1;adminFilter=t.dataset.queue||'';search='';platformView();window.scrollTo(0,0);return}
if(t.dataset.review){reviewAccount(t.dataset.review);return}
if(t.dataset.access){accessAccount(t.dataset.access);return}
if(t.dataset.detail){await detailAccount(t.dataset.detail);return}
if(t.dataset.staff){staffDialog(t);return}
if(t.dataset.paymentAccount){paymentDialog(t.dataset.paymentAccount);return}
if(t.dataset.inquiry){await openInquiry(t.dataset.inquiry);return}
if(t.dataset.manage){await manage(t.dataset.manage);return}
switch(t.dataset.action){
case'publish-offer':offerDialog();break;
case'recover':recovery();break;
case'show-register':history.replaceState(null,'',location.pathname+'#register');login(true);break;
case'show-login':history.replaceState(null,'',location.pathname);login();break;
case'logout':await api('/logout','POST',{});version++;staffRoles=[];libraryState={...newList(),tab:'list'};stockTab='overview';clearTimeout(toastTimer);document.getElementById('toast').hidden=true;EzHardware.clear();closeMirror();opsTab='';user=null;clearRetail();cat={branches:[],categories:[],products:[]};editId=null;from=to=day();login();break;
case'platform-logout':await api('/platform/logout','POST',{});platformAuthed=false;accounts=[];inquiries=[];adminFilter=search='';login();break;
case'platform-refresh':await platformLoad();break;
case'admin-collapse':adminCollapsed=!adminCollapsed;platformView();break;
case'admin-prev':adminPage=Math.max(1,adminPage-1);renderAccounts();break;
case'admin-next':adminPage++;renderAccounts();break;
case'new-payment':paymentDialog();break;
case'collapse':collapsed=!collapsed;shell();await render();break;
case'appearance-reset':{const f=document.getElementById('appearance-form');if(!f||user?.role!=='OWNER')break;for(const [k,v] of Object.entries(EzAppearance.defaults))if(f.elements.namedItem(k))f.elements.namedItem(k).value=v;f.querySelector('#appearance-logo-file').value='';EzAppearance.preview(f,user.business);toast('Defaults previewed. Save to apply.');break}
case'appearance-remove-logo':{const f=document.getElementById('appearance-form');if(f){f.elements.logo.value='';f.querySelector('#appearance-logo-file').value='';EzAppearance.preview(f,user.business)}break}

case'clear-cart':cart.clear();requestId=null;renderPos();break;
case'refresh':await reload();break;
case'today':from=to=day();await render();break;
case'week':{const d=new Date(day()+'T00:00:00+08:00');d.setTime(d.getTime()-6*86400000);from=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);to=day();await render();break}
case'month':from=day().slice(0,8)+'01';to=day();await render();break;
case'close-sub':document.querySelector('#sub-dialog')?.remove();break;

}
}catch(err){toast(err.message)}});
document.addEventListener('change',async e=>{try{if(e.target.id==='appearance-logo-file'){const f=e.target.closest('form'),file=e.target.files?.[0];if(!file)return;const save=f.querySelector('button.primary');save.disabled=true;try{const logo=await EzAppearance.encodeLogo(file);if(f.isConnected){f.elements.logo.value=logo;EzAppearance.preview(f,user.business)}}finally{if(f.isConnected)save.disabled=false}return}if(e.target.closest('#appearance-form')){EzAppearance.preview(e.target.closest('form'),user.business);return}if(e.target.matches('form[data-form="stock"] select[name="product"]')){
 const product=cat.products.find(p=>p.id===e.target.value);
 e.target.form.elements.threshold.value=product?.low_threshold??0;
}
if(e.target.id==='admin-filter'){adminFilter=e.target.value;adminPage=1;renderAccounts()}if(e.target.id==='branch-select'){branch=e.target.value;await reload()}}catch(err){toast(err.message)}});
document.addEventListener('input',e=>{if(e.target.closest('#appearance-form'))EzAppearance.preview(e.target.closest('form'),user.business);if(e.target.id==='account-search'){search=e.target.value;adminPage=1;renderAccounts()}});
(async()=>{try{
 if(!platform&&location.hash.startsWith('#reset=')){
   const secret=location.hash.slice(7);
   history.replaceState(null,'',location.pathname);
   return recovery(secret);
 }
 if(platform)await platformLoad();else await start()}catch(e){login(!platform&&location.hash==='#register');if(e.status!==401)toast(e.message)}})();
