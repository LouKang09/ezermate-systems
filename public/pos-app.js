'use strict';
const root=document.getElementById('root'),platform=location.pathname.startsWith('/admin-control');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(Number(v||0)/100);
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const localDate=v=>v?new Date(v).toLocaleString('en-PH',{timeZone:'Asia/Manila'}):'—';
const cents=v=>Math.round(Number(v)*100);
const fields=f=>Object.fromEntries(new FormData(f));
const opt=(list,selected='',empty='')=>(empty?'<option value="">'+esc(empty)+'</option>':'')+list.map(x=>'<option value="'+esc(x.id)+'" '+(x.id===selected?'selected':'')+'>'+esc(x.name)+'</option>').join('');
const table=(heads,rows)=>'<div class="tablewrap"><table><thead><tr>'+heads.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const empty=t=>'<div class="empty">'+esc(t)+'</div>';
const loadingMarkup=()=>'<div role="status" aria-label="Loading page" class="ez-skeleton"><div><i></i><i></i></div><div><i></i><i></i></div></div>';
let user=null,cat={branches:[],categories:[],products:[]},branch='',view='dashboard',filter='',search='',cart=new Map(),requestId=null,collapsed=false,from=day(),to=day(),version=0,accounts=[],platformAuthed=false,editId=null,submitting=false;
let toastTimer;
function toast(t){const el=document.getElementById('toast');el.textContent=t;el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,5000)}
async function api(path,method='GET',data){const r=await fetch('/api/pos'+path,{method,credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-Ez-Pos':'1'},...(data===undefined?{}:{body:JSON.stringify(data)})});const v=await r.json().catch(()=>({error:'Server unavailable'}));if(!r.ok)throw Object.assign(new Error(v.error||'Request failed'),{status:r.status});return v}
const query=(obj)=>'?'+new URLSearchParams(Object.entries(obj).filter(([,v])=>v!==''&&v!=null)).toString();
const isAdmin=()=>user&&user.role!=='CASHIER';
function login(register=false){EzAppearance.apply(EzAppearance.defaults);root.innerHTML='<div class="login"><section class="hero"><img src="/ezermate-logo.png" alt=""><p class="eyebrow" style="color:#cce4d8">EZERMATE SYSTEMS · BUSINESS POS</p><h1>Every business. Your way.</h1><p>Manage sales, inventory, products, categories and branches in one workspace built around your business.</p></section><section class="login-side"><div class="login-card"><a href="/">← EzerMate Systems</a><h1>'+ (platform?'Platform Admin Control':register?'Request a 30-day trial':'Welcome back')+'</h1><p class="muted">'+(platform?'Private platform administrator access.':register?'We review your business and confirm your email before activation. No card or automatic charge.':'Sign in to your isolated business workspace.')+'</p><form data-form="'+(platform?'platform-login':register?'register':'login')+'">'+(platform?'<label for="platform-key">Administrator key</label><div class="password-wrap"><input id="platform-key" name="key" type="password" minlength="8" required autocomplete="current-password" autocapitalize="none" spellcheck="false" placeholder="Enter your administrator key"><button type="button" class="password-toggle" data-password-toggle aria-label="Show password" aria-pressed="false"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/><path class="password-eye-slash" d="m3 3 18 18" hidden/></svg><span>Show</span></button></div>':(register?'<label>Business name<input name="business" maxlength="120" required></label><label>Your full name<input name="name" maxlength="120" required></label><label>Phone (optional)<input name="phone" type="tel" maxlength="32" autocomplete="tel"></label>':'')+'<label>Email<input type="email" name="email" required autocomplete="username"></label><label for="pos-password">Password</label><div class="password-wrap"><input id="pos-password" type="password" name="password" '+(register?'placeholder="At least 12 characters" minlength="12" autocomplete="new-password"':'autocomplete="current-password"')+' maxlength="128" required><button type="button" class="password-toggle" data-password-toggle aria-label="Show password" aria-pressed="false"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/><path class="password-eye-slash" d="m3 3 18 18" hidden/></svg><span>Show</span></button></div>')+'<button class="primary">'+(register?'Submit trial request':'Sign in')+'</button></form>'+(!platform?'<button data-action="'+(register?'show-login':'show-register')+'">'+(register?'Already registered? Sign in':'Request a 30-day trial')+'</button>':'')+'<p class="small muted">No sample products or business data are included in new accounts.</p></div></section></div>'}
const nav=[['dashboard','▦','Dashboard'],['pos','▤','Point of Sale'],['transactions','▧','Transactions'],['inventory','▣','Inventory'],['catalog','▥','Catalog'],['reports','▥','Sales Reports'],['expenses','₱','Expenses'],['branches','⌂','Branches'],['users','♙','Users'],['account','⚙','Account']];
function groupedNav(items,current,adminMode=false){const groups=adminMode?[['Overview',['dashboard']],['Management',['inquiries','accounts','applications','payments']],['System',['logs']]]:[['Overview',['dashboard','pos']],['Operations',['transactions','inventory','catalog','expenses']],['Insights',['reports']],['Management',['branches','users','account']]];return groups.map(([title,keys])=>{const rows=items.filter(n=>keys.includes(n[0]));return rows.length?'<div class="nav-group"><span class="nav-group-label">'+title+'</span>'+rows.map(([v,i,n])=>'<button title="'+esc(n)+'" '+(adminMode?'data-admin-view':'data-view')+'="'+v+'" class="'+(current===v?'active':'')+'"><span class="nav-icon">'+i+'</span><span class="nav-text">'+esc(n)+'</span></button>').join('')+'</div>':''}).join('')}

function shell(){const theme=EzAppearance.apply(user.appearance);if(!user.access){root.innerHTML='<div class="login-side" style="min-height:100vh"><div class="login-card card"><img src="/ezermate-logo.png" width="50" alt=""><h1>'+esc(user.business)+'</h1><div class="notice bad">Account access is '+esc(!user.access_enabled?'suspended':user.application_status!=='APPROVED'?user.application_status:user.status)+'. <a href="/#contact">Contact Ezermate about access or renewal</a>.</div><p>Plan: '+esc(user.plan)+' · Expires: '+esc(localDate(user.expires_at))+'</p><button class="primary" data-action="logout">Sign out</button></div></div>';return}const items=nav.filter(n=>isAdmin()?n[0]!=='pos': ['pos','transactions','account'].includes(n[0]));root.innerHTML='<div class="shell '+(collapsed?'collapsed':'')+'"><aside><div class="brand"><img src="'+esc(theme.logo||'/ezermate-logo.png')+'" alt=""><span><strong>'+esc(theme.displayName||user.business)+'</strong><small>Business workspace</small></span></div><nav class="nav">'+groupedNav(items,view)+'</nav><div class="aside-bottom"><div class="profile"><strong>'+esc(user.name)+'</strong><p class="small sidebar-subtitle">'+esc(user.role)+'</p></div><button data-action="logout">Sign out</button></div></aside><div class="main"><header class="top"><div class="top-left"><button type="button" class="mobile-nav-trigger" aria-label="Open navigation" aria-expanded="false" data-mobile-menu>☰</button><button class="toggle" data-action="collapse" aria-label="Toggle navigation">☰</button><div><strong>Welcome, '+esc(user.name)+'</strong><p class="small muted">'+esc(user.business)+'</p></div></div><div class="top-right"><span class="pill">'+esc(user.plan)+' · '+esc(user.status)+'</span><select id="branch-select" aria-label="Select branch" '+(!isAdmin()?'disabled':'')+'>'+opt(cat.branches,branch,isAdmin()?'All branches':'')+'</select></div></header><main class="content" id="content"></main></div></div>'}
const content=()=>document.getElementById('content');
const page=(title,desc,extra='')=>'<div class="pagehead"><div><p class="eyebrow">EZERMATE POS</p><h1>'+esc(title)+'</h1><p class="muted small">'+esc(desc)+'</p></div>'+extra+'</div>';
async function loadCatalog(){cat=await api('/catalog'+query({branch}));if(!isAdmin())branch=user.branch_id}
async function start(){user=await api('/me');if(location.hash==='#register')history.replaceState(null,'',location.pathname);branch=user.branch_id||'';view=isAdmin()?'dashboard':'pos';if(user.access)await loadCatalog();shell();if(user.access)await render()}
function chart(rows,label,value){if(!rows.length)return empty('No sales in this period');const max=Math.max(1,...rows.map(x=>Number(x[value])));return '<div class="chart">'+rows.map(x=>'<div class="barrow"><span>'+esc(x[label])+'</span><div class="bar"><i style="width:'+Math.max(0,Number(x[value])/max*100)+'%"></i></div><strong>'+money(x[value])+'</strong></div>').join('')+'</div>'}
function dates(){return '<form class="toolbar" data-form="dates"><label>From<input type="date" name="from" value="'+esc(from)+'" required></label><label>To<input type="date" name="to" value="'+esc(to)+'" required></label><button class="primary">Apply</button><button type="button" data-action="today">Today</button><button type="button" data-action="week">Weekly</button><button type="button" data-action="month">Monthly</button></form>'}
function setupGuide(states){
 const state=branch ? states.find(s=>s.id===branch) : states.find(s=>s.sellable&&s.cashier) || states[0];
 if(state?.sellable && state.cashier)return '';
 const location=cat.branches.find(b=>b.id===state?.id);
 const steps=[
   ['Create a branch','branches',!!state],
   ['Add a category','catalog',!!cat.categories.length],
   ['Add an active product','catalog',cat.products.some(p=>p.active)],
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
 return `<div class="notice">${user.status==='TRIAL'?'Trial':'Subscription'} ends ${esc(localDate(user.expires_at))} ·
  <a href="/#contact">Request pricing or renewal</a></div>`;
}
function exportSummary(r,profit,location,start,end){
 const php=v=>(Number(v)/100).toFixed(2);
 const rows=[
   ['Branch',location],['From (Manila)',start],['To (Manila)',end],['Orders',r.orders],
   ['Gross sales (PHP)',php(r.revenue)],['Product costs (PHP)',php(r.cost)],
   ['Expenses (PHP)',php(r.expenses)],['Estimated net (PHP)',php(profit)]
 ];
 for(const [label,values,key] of [['Date',r.daily,'day'],['Branch',r.branches,'branch_name'],['Category',r.categories,'category_name'],['Payment method',r.payments,'payment']]){
   rows.push([],[label,'Gross sales (PHP)'],...values.map(v=>[v[key],php(v.amount)]));
 }
 function quote(value){
   let cell=String(value);
   if(/^\s*[=+@-]/.test(cell)&&!/^-[0-9]+\.\d{2}$/.test(cell))cell="'"+cell;
   return '"'+cell.replaceAll('"','""')+'"';
 }
 const csv='\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n');
 const link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
 link.download='ezermate-sales-'+start+'-'+end+'.csv';
 link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),15000);
}

async function reports(ticket){
 const [r,states]=await Promise.all([api('/reports'+query({branch,from,to})),view==='dashboard'?api('/setup').catch(()=>null):null]);
 if(ticket!==version)return;
 const period=[cat.branches.find(b=>b.id===branch)?.name||'All branches',from,to];
const profit=Number(r.revenue)-Number(r.cost)-Number(r.expenses);
const stats=[['Gross sales',money(r.revenue),'Total recorded sales'],['Orders',r.orders,'Completed transactions'],['Cost of goods sold',money(r.cost),'Product cost'],['Operating expenses',money(r.expenses),'Recorded business costs'],['Estimated net',money(profit),'Sales less cost and expenses'],['Low stock alerts',branch?cat.products.filter(p=>p.track_stock&&p.active&&Number(p.stock)<=Number(p.low_threshold)).length:'Select branch','Tracked inventory']];
const a=EzAppearance.normalize(user.appearance),single=from===to,k=single?'hour':'day',series=EzAppearance.series(single?r.hourly:r.daily,k,from,to);
content().innerHTML=page(view==='dashboard'?'Dashboard':'Sales Reports','Live sales and performance by date and branch','<button data-action="refresh">↻ Refresh</button>')+(view==='dashboard'?renewalPrompt()+(states?setupGuide(states):''):'')+'<div class="card dashboard-filters">'+dates()+'<button id="download-summary">Download sales CSV</button></div><div class="stats dashboard-stats">'+stats.map(([label,value,note])=>'<div class="card stat"><small>'+esc(label)+'</small><b>'+esc(value)+'</b><p class="small muted">'+esc(note)+'</p></div>').join('')+'</div><section class="card dashboard-main-chart"><div class="pagehead"><div><h2>Sales overview</h2><p class="small muted">'+(single?'Hourly sales · Manila time':'Daily sales · selected period')+'</p></div><strong class="chart-total">'+money(r.revenue)+'</strong></div>'+EzAppearance.chart(series,k,'amount',a.chart,'Revenue')+'</section><div class="split dashboard-breakdown"><section class="card"><h2>Category breakdown</h2>'+EzAppearance.chart(r.categories,'category_name','amount','donut','Sales by category',['donut','bar'])+'</section><section class="card"><h2>Payment methods</h2>'+EzAppearance.chart(r.payments,'payment','amount','donut','Sales by payment',['donut','bar'])+'</section></div><section class="card"><h2>Branch performance</h2>'+EzAppearance.chart(r.branches,'branch_name','amount','bar','Revenue by branch',['bar','donut'])+'</section>';
 document.getElementById('download-summary').onclick=()=>exportSummary(r,profit,...period);
}

function renderPos(){const filtered=cat.products.filter(p=>p.active&&(!filter||p.category_id===filter)&&(!search||[p.name,p.sku].some(x=>x.toLowerCase().includes(search.toLowerCase()))));const total=[...cart].reduce((n,[id,qty])=>n+Number(cat.products.find(p=>p.id===id)?.price_cents||0)*qty,0);content().innerHTML=page('Point of Sale','Select a product button to add it to the order')+'<div class="pos-split"><section class="card"><input id="product-search" placeholder="Search name or SKU / barcode" value="'+esc(search)+'"><div class="categories">'+[{id:'',name:'All'},...cat.categories].map(c=>'<button data-category="'+esc(c.id)+'" class="'+(filter===c.id?'active':'')+'">'+esc(c.name)+'</button>').join('')+'</div><div class="tiles">'+filtered.map(p=>'<button class="tile" style="--tile-color:'+esc(p.color)+'" data-add="'+p.id+'" '+(p.track_stock&&Number(p.stock)<=(cart.get(p.id)||0)?'disabled':'')+'><b>'+esc(p.name)+'</b><span>'+money(p.price_cents)+'</span><small>'+(p.track_stock?'Stock: '+esc(p.stock):'Service / untracked')+'</small></button>').join('')+'</div>'+(!filtered.length?empty('No products available. Your administrator can create buttons in Catalog.'):'')+'</section><section class="card cart"><div class="pagehead"><h2>Current order</h2><button data-action="clear-cart">Clear</button></div><div class="scroll">'+([...cart].map(([id,qty])=>{const p=cat.products.find(x=>x.id===id);return p?'<div class="cart-line"><div><strong>'+esc(p.name)+'</strong><p class="muted small">'+money(Number(p.price_cents)*qty)+'</p></div><div class="qty"><button data-minus="'+id+'">−</button><span>'+qty+'</span><button data-add="'+id+'">+</button></div></div>':''}).join('')||empty('No items selected'))+'</div><div class="total"><span>Total</span><strong>'+money(total)+'</strong></div><form data-form="checkout"><label>Payment method<select name="payment" id="payment"><option>CASH</option><option>GCASH</option><option>CARD</option><option>OTHER</option></select></label><label id="tender-field" style="margin-top:10px">Cash tendered (PHP)<input name="tender" type="number" min="'+(total/100).toFixed(2)+'" step=".01" value="'+(total/100).toFixed(2)+'" required></label><label id="reference-field" hidden>Payment reference<input name="reference" maxlength="120"></label><div class="form-actions"><button class="primary" style="width:100%" '+(!cart.size?'disabled':'')+'>Checkout</button></div></form></section></div>'}
function catalogView(){const p=cat.products.find(x=>x.id===editId),c=cat.categories.find(x=>x.id===editId);content().innerHTML=page('Catalog','Create your own categories and product buttons. No preset categories.')+'<div class="split"><section class="card"><h2>'+(c?'Edit category':'Create category')+'</h2><form data-form="category"><input type="hidden" name="id" value="'+esc(c?.id||'')+'"><div class="grid"><label>Category name<input name="name" required maxlength="120" value="'+esc(c?.name||'')+'"></label><label>Color<input type="color" name="color" value="'+esc(c?.color||'#176c49')+'"></label></div><div class="form-actions"><button class="primary">Save category</button></div></form>'+ (cat.categories.length?table(['Category','Color','Action'],cat.categories.map(x=>[esc(x.name),esc(x.color),'<button data-edit="'+x.id+'">Edit</button>'])):empty('No categories yet'))+'</section><section class="card"><h2>'+(p?'Edit product button':'Create product button')+'</h2><form data-form="product"><input type="hidden" name="id" value="'+esc(p?.id||'')+'"><div class="grid"><label>Product / service name<input name="name" required value="'+esc(p?.name||'')+'"></label><label>Category<select name="category" required>'+opt(cat.categories,p?.category_id,'Select category')+'</select></label><label>SKU / barcode<input name="sku" required maxlength="80" value="'+esc(p?.sku||'')+'"></label><label>Selling price (PHP)<input type="number" step=".01" min="0" name="price" required value="'+(p?Number(p.price_cents)/100:'')+'"></label><label>Unit cost (PHP)<input type="number" step=".01" min="0" name="cost" required value="'+(p?Number(p.cost_cents)/100:0)+'"></label><label>Button color<input type="color" name="color" value="'+esc(p?.color||'#176c49')+'"></label><label class="check"><input type="checkbox" name="track" '+(p&&!p.track_stock?'':'checked')+'> Track stock</label><label class="check"><input type="checkbox" name="active" '+(p&&!p.active?'':'checked')+'> Available for sale</label></div><div class="form-actions"><button class="primary" '+(!cat.categories.length?'disabled':'')+'>Save product</button><button type="button" data-action="cancel-edit">Clear</button></div></form></section></div><section class="card"><h2>Product buttons</h2>'+ (cat.products.length?table(['Product','SKU','Category','Price','Cost','Status','Action'],cat.products.map(x=>[esc(x.name),esc(x.sku),esc(cat.categories.find(c=>c.id===x.category_id)?.name),money(x.price_cents),money(x.cost_cents),x.active?'Active':'Archived','<button data-edit="'+x.id+'">Edit</button>'])):empty('Create a category before adding products.'))+'</section>'}
async function inventory(ticket){if(!branch){content().innerHTML=page('Inventory','Branch-specific stock and audit')+'<div class="notice">Select an individual branch in the header to manage stock.</div>';return}const movements=await api('/movements'+query({branch}));if(ticket!==version)return;const tracked=cat.products.filter(p=>p.track_stock);content().innerHTML=page('Inventory','Stock balances, thresholds and replenishment','<button data-action="refresh">↻ Refresh</button>')+'<div class="stats"><div class="card stat"><small>Tracked products</small><b>'+tracked.length+'</b></div><div class="card stat"><small>Low stock</small><b>'+tracked.filter(p=>p.active&&Number(p.stock)<=Number(p.low_threshold)).length+'</b></div></div><section class="card"><h2>Replenish / adjust stock</h2><form data-form="stock"><div class="grid"><label>Product<select name="product" required>'+opt(tracked,'','Select item')+'</select></label><label>Quantity change<input type="number" name="delta" step="1" required placeholder="+10 or -2"></label><label>Low stock threshold<input type="number" name="threshold" min="0" value="0" required></label><label>Delivered by / remarks<input name="remarks" required maxlength="250"></label></div><div class="form-actions"><button class="primary" '+(!tracked.length?'disabled':'')+'>Save movement</button></div></form></section><section class="card"><h2>Current stock</h2>'+ (tracked.length?table(['Product','SKU','On hand','Threshold','Status'],tracked.map(p=>[esc(p.name),esc(p.sku),esc(p.stock),esc(p.low_threshold),'<span class="pill '+(Number(p.stock)<=Number(p.low_threshold)?'bad':'')+'">'+(Number(p.stock)<=Number(p.low_threshold)?'Low stock':'Available')+'</span>'])):empty('No tracked products'))+'</section><section class="card"><h2>Inventory audit</h2>'+ (movements.length?table(['Date','Product','Movement','Change','Balance','User','Remarks'],movements.map(m=>[esc(localDate(m.created_at)),esc(m.name),esc(m.kind),esc(m.delta),esc(m.balance),esc(m.user_name),esc(m.remarks)])):empty('No movements'))+'</section>'}
function branchesView(){content().innerHTML=page('Branches','Create and manage your business locations')+'<section class="card"><h2>Add branch</h2><form data-form="branch"><div class="grid"><label>Branch name<input name="name" required maxlength="120"></label><label>Address<input name="address" maxlength="250"></label></div><div class="form-actions"><button class="primary">Create branch</button></div></form></section><section class="card"><h2>Your branches</h2>'+ (cat.branches.length?table(['Branch','Address'],cat.branches.map(b=>[esc(b.name),esc(b.address)])):empty('No branches yet'))+'</section>'}
async function usersView(ticket){const users=await api('/users');if(ticket!==version)return;content().innerHTML=page('Users','Create staff and assign them to a branch')+'<section class="card"><h2>Create user</h2><form data-form="user"><div class="grid"><label>Full name<input name="name" required></label><label>Email<input type="email" name="email" required></label><label>Temporary password<input name="password" type="password" minlength="12" maxlength="128" required autocomplete="new-password"></label><label>Role<select name="role"><option>CASHIER</option>'+(user.role==='OWNER'?'<option>ADMIN</option>':'')+'</select></label><label>Cashier branch<select name="branch">'+opt(cat.branches,'','Select branch')+'</select></label></div><div class="form-actions"><button class="primary">Create user</button></div></form></section><section class="card"><h2>Team members</h2>'+table(['Name','Email','Role','Branch','Status','Action'],users.map(u=>[esc(u.name),esc(u.email),esc(u.role),esc(cat.branches.find(b=>b.id===u.branch_id)?.name||'All'),u.active?'Active':'Disabled',u.role==='OWNER'||(u.role==='ADMIN'&&user.role!=='OWNER')?'—':'<button data-user="'+u.id+'" data-active="'+(!u.active)+'">'+(u.active?'Disable':'Enable')+'</button>']))+'</section>'}
async function transactions(ticket){const r=await api('/sales'+query({branch}));if(ticket!==version)return;content().innerHTML=page('Transactions','Recent saved sales and receipts','<button data-action="refresh">↻ Refresh</button>')+'<section class="card">'+(r.length?table(['Date','Reference','Branch','Cashier','Payment','Total','Receipt'],r.map(s=>[esc(localDate(s.created_at)),esc(s.id.slice(0,8)),esc(s.branch),esc(s.cashier),esc(s.payment),money(s.total_cents),'<button data-receipt="'+s.id+'">View / print</button>'])):empty('No transactions yet'))+'</section>'}
function expenses(){content().innerHTML=page('Expenses','Record operating costs by branch')+'<section class="card"><h2>Add expense</h2><form data-form="expense"><div class="grid"><label>Branch<select name="branch" required>'+opt(cat.branches,branch,'Select branch')+'</select></label><label>Description<input name="description" maxlength="250" required></label><label>Amount (PHP)<input name="amount" type="number" min=".01" step=".01" required></label></div><div class="form-actions"><button class="primary">Save expense</button></div></form><p class="muted small">Expenses are included in the dashboard and sales report totals.</p></section>'}
function account(){content().innerHTML=page('Account','Workspace profile and subscription')+'<section class="card"><h2>'+esc(user.business)+'</h2><p>Name: '+esc(user.name)+'</p><p>Email: '+esc(user.email)+'</p><p>Role: '+esc(user.role)+'</p><p>Plan: '+esc(user.plan)+'</p><p>Status: '+esc(user.status)+'</p><p>Expiry: '+esc(localDate(user.expires_at))+'</p><div class="form-actions"><button data-action="logout">Sign out</button></div></section>'+(user.role==='OWNER'?EzAppearance.editor(user.appearance,user.business):'');const f=document.getElementById('appearance-form');if(f)EzAppearance.preview(f,user.business)}
async function render(){const ticket=++version;try{if(!content())return;if(!content().hasChildNodes()&&['dashboard','reports','inventory','users','transactions'].includes(view))content().innerHTML=loadingMarkup();if(view==='dashboard'||view==='reports')await reports(ticket);else if(view==='pos')renderPos();else if(view==='catalog')catalogView();else if(view==='inventory')await inventory(ticket);else if(view==='branches')branchesView();else if(view==='users')await usersView(ticket);else if(view==='transactions')await transactions(ticket);else if(view==='expenses')expenses();else account()}catch(e){if(ticket===version&&content())content().innerHTML='<div class="notice bad">'+esc(e.message)+'</div>';toast(e.message)}}
async function reload(){await loadCatalog();shell();await render()}
async function receipt(id){const r=await api('/receipt'+query({id}));const text=[r.business,r.branch,'SALES RECEIPT',r.id,localDate(r.created_at),'Cashier: '+r.cashier,'----------------------------',...r.items.map(i=>i.qty+' x '+i.name+'  '+money(Number(i.qty)*Number(i.unit_cents))),'----------------------------','TOTAL: '+money(r.total_cents),'Payment: '+r.payment,'Tender: '+money(r.tender_cents),'Change: '+money(Number(r.tender_cents)-Number(r.total_cents)),'Thank you!'].join('\n');document.querySelector('#receipt-dialog')?.remove();const d=document.createElement('dialog');d.id='receipt-dialog';d.innerHTML='<h2>Receipt</h2><pre class="receipt">'+esc(text)+'</pre><div class="form-actions"><button class="primary" data-action="print">Print</button><button data-action="close-receipt">Close</button></div>';document.body.append(d);document.querySelector('.receipt-print')?.remove();const pre=document.createElement('pre');pre.className='receipt-print';pre.textContent=text;document.body.append(pre);d.showModal()}
let adminView='dashboard',adminPage=1,adminFilter='',adminCollapsed=false,platformSummary={},platformPayments=[],platformAudit=[];
const adminNav=[['dashboard','▦','Dashboard'],['inquiries','✉','Sales Inquiries'],['accounts','▤','Account Directory'],['applications','▧','New Account Applications'],['payments','₱','Subscriptions & Payments'],['logs','☷','System Logs']];
const formatDate=v=>v?new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v)):'';
const statusPill=(v,bad=false)=>'<span class="pill '+(bad?'bad':'')+'">'+esc(v)+'</span>';
const reviewPill=a=>statusPill(a.application_status,a.application_status==='REJECTED');
const accessPill=a=>statusPill(a.access?'Enabled':'Blocked',!a.access);
const payPill=a=>statusPill(a.status==='PAID'&&a.expires_at&&new Date(a.expires_at)<=new Date()?'EXPIRED':a.status,['UNPAID','HOLD','PENDING'].includes(a.status)||(['TRIAL','PAID'].includes(a.status)&&new Date(a.expires_at)<=new Date()));
const daysLeft=a=>a.expires_at?Math.max(0,Math.ceil((new Date(a.expires_at)-Date.now())/86400000)):'—';
const adminStats=items=>'<div class="stats admin-stats">'+items.map(([k,v,n])=>'<div class="card stat"><small>'+esc(k)+'</small><b>'+esc(v)+'</b>'+(n?'<p class="small muted">'+esc(n)+'</p>':'')+'</div>').join('')+'</div>';
function platformView(){EzAppearance.apply(EzAppearance.defaults);
 root.innerHTML='<div class="shell admin-shell '+(adminCollapsed?'collapsed':'')+'"><aside><div class="brand"><img src="/ezermate-logo.png" alt=""><span><strong>Ezermate Systems</strong><small>Admin Control</small></span></div><nav class="nav">'+groupedNav(adminNav,adminView,true)+'</nav><div class="aside-bottom"><div class="profile"><strong>Platform Administrator</strong><p class="small sidebar-subtitle">Subscription management</p></div><button data-action="platform-logout">Sign out</button></div></aside><div class="main"><header class="top"><div class="top-left"><button type="button" class="mobile-nav-trigger" aria-label="Open navigation" aria-expanded="false" data-mobile-menu>☰</button><button class="toggle" data-action="admin-collapse" aria-label="Toggle navigation">☰</button><div><strong>Welcome back, Admin!</strong><p class="small muted">'+esc(localDate(new Date()))+'</p></div></div><div class="top-right"><a class="small" href="/">Website</a><button data-action="platform-refresh" title="Refresh">↻ Refresh</button><button class="admin-mobile-logout" data-action="platform-logout">Sign out</button></div></header><main class="content" id="admin-content"></main></div></div>';
 renderAdminContent();
}
function renderAdminContent(){const el=document.getElementById('admin-content');if(!el)return;
 if(adminView==='dashboard'){
 const s=platformSummary;
 el.innerHTML=page('Subscription Dashboard','Retail business accounts, subscription performance and actual recorded payments')+'<div class="notice"><button data-admin-view="inquiries">Sales inquiries · '+inquiries.filter(a=>a.status==='New').length+' new →</button></div>'+adminStats([['Verified collections this month',money(s.month),'Manually confirmed receipts'],['Lifetime collections',money(s.lifetime),'Actual recorded subscription payments'],['Estimated outstanding',money(s.due),'Configured fees for unpaid / expired accounts'],['Total businesses',s.total||0],['Active trials',s.trials||0],['Paid & active',s.paid||0],['Pending applications',s.pending||0],['Blocked / inactive',Math.max(0,Number(s.total||0)-Number(s.active||0))]])+'<div class="split"><section class="card"><h2>Subscription collections · last 30 days</h2>'+EzAppearance.chart(s.daily||[],'day','amount','area','Subscription collections')+'</section><section class="card"><h2>Account access overview</h2>'+table(['Status','Accounts'],[['Active',esc(s.active||0)],['Pending review',esc(s.pending||0)],['Inactive / blocked',esc(Math.max(0,Number(s.total||0)-Number(s.active||0))) ]])+'<p class="small muted">Outstanding is an estimate based on configured fees; it is not an invoice balance.</p></section></div>';
 return}
 const titles={inquiries:['Sales Inquiries','Review the latest 1,000 website inquiries and track follow-up.'],accounts:['Account Directory','Manage business owners, branches, users and subscriptions.'],applications:['New Account Applications','Review business registrations and manually confirm owner email before approval.'],payments:['Subscriptions & Payments','Record payments after checking actual receipt. Subscription activation is a separate action.'],logs:['System Logs','Platform actions and subscription changes.']};
 const [title,desc]=titles[adminView];
 el.innerHTML=page(title,desc,(adminView==='inquiries'?'<button class="primary" data-action="publish-offer">Website pricing</button>':adminView==='payments'?'<button class="primary" data-action="new-payment">+ Record payment</button>':''))+'<section class="card"><div class="admin-toolbar"><label>Search<input id="account-search" placeholder="'+(adminView==='payments'?'Business, reference or method':adminView==='logs'?'Business, action or remarks':'Business, owner or email')+'" value="'+esc(search)+'"></label>'+((adminView==='accounts'||adminView==='applications'||adminView==='inquiries')?'<label>Status<select id="admin-filter">'+(adminView==='accounts'?['','ACTIVE','BLOCKED','TRIAL','PAID','UNPAID','HOLD','PENDING']:adminView==='inquiries'?['',...leadStatuses]:['','PENDING','APPROVED','REJECTED']).map(v=>'<option value="'+v+'" '+(v===adminFilter?'selected':'')+'>'+esc(v||'All statuses')+'</option>').join('')+'</select></label>':'')+'</div><div id="account-table"></div></section>';
 renderAccounts();
}
function renderAccounts(){const el=document.getElementById('account-table');if(!el)return;const match=(...v)=>v.some(x=>String(x??'').toLowerCase().includes(search.toLowerCase()));let rows=[],heads=[];
 if(adminView==='inquiries'){heads=['Received','Business','Name','Email','Service','Status','Action'];rows=inquiryRows(match)}
 else if(adminView==='accounts'){heads=['Account owner / business','Branches / users','Subscription','Amount','Payment status','Next payment / expiry','Days left','Date joined','Account access','Actions'];rows=accounts.filter(a=>match(a.name,a.owner_name,a.owner_email)&&(!adminFilter||(adminFilter==='ACTIVE'?a.access:adminFilter==='BLOCKED'?!a.access:a.status===adminFilter))).map(a=>['<strong>'+esc(a.name)+'</strong><small>'+esc(a.owner_name||'—')+' · '+esc(a.owner_email)+'</small>',esc(a.branches)+' / '+esc(a.user_count),esc(a.plan),money(a.subscription_cents),payPill(a),esc(formatDate(a.expires_at)||'—'),esc(daysLeft(a)),esc(formatDate(a.created_at)),accessPill(a),'<div class="admin-row-actions"><button data-detail="'+a.id+'">View</button><button data-manage="'+a.id+'" class="primary">Manage</button><button class="'+(a.access_enabled?'danger':'')+'" data-access="'+a.id+'">'+(a.access_enabled?'Suspend':'Enable')+'</button></div>'])}
 else if(adminView==='applications'){heads=['Business','Full name','Email','Phone','Received','Email confirmation','Review status','Requested / assigned plan','Account access','Review action'];rows=accounts.filter(a=>match(a.name,a.owner_name,a.owner_email,a.owner_phone)&&(!adminFilter||a.application_status===adminFilter)).map(a=>[esc(a.name),esc(a.owner_name||'—'),esc(a.owner_email),esc(a.owner_phone||'—'),esc(formatDate(a.created_at)),statusPill(a.email_reviewed_at?'Manually confirmed':'Not confirmed',!a.email_reviewed_at),reviewPill(a),esc((a.requested_plan||'Not specified')+' / '+a.plan),accessPill(a),'<div class="admin-row-actions"><button data-review="'+a.id+'" class="primary">Review</button><button data-detail="'+a.id+'">View</button></div>'])}
 else if(adminView==='payments'){heads=['Payment ID','Business','Plan','Amount','Status','Method','Reference','Paid date','Recorded'];rows=platformPayments.filter(p=>match(p.business,p.plan,p.reference,p.method)).map(p=>[esc(p.id.slice(0,8)),esc(p.business),esc(p.plan),money(p.amount_cents),statusPill('Verified manually'),esc(p.method),esc(p.reference),esc(localDate(p.paid_at)),esc(localDate(p.recorded_at))])}
 else if(adminView==='logs'){heads=['Date','Business','Action','Remarks'];rows=platformAudit.filter(a=>match(a.business,a.action,a.remarks)).map(a=>[esc(localDate(a.created_at)),esc(a.business),esc(a.action.replaceAll('_',' ')),esc(a.remarks)])}
 const pages=Math.max(1,Math.ceil(rows.length/10));adminPage=Math.min(adminPage,pages);
 el.innerHTML=(rows.length?table(heads,rows.slice((adminPage-1)*10,adminPage*10)):empty('No matching records'))+'<div class="admin-pagination"><span class="small muted">'+rows.length+' records · Page '+adminPage+' of '+pages+'</span><button data-action="admin-prev" '+(adminPage<=1?'disabled':'')+'>Previous</button><button data-action="admin-next" '+(adminPage>=pages?'disabled':'')+'>Next</button></div>';
}
const leadStatuses=['New','Contacted','Quoted','Won','Closed'];
let inquiries=[], publicOffer={};
function inquiryRows(match){
 return inquiries.filter(a=>match(a.business,a.email,a.name,a.message,a.service)&&(!adminFilter||a.status===adminFilter))
   .map(a=>[esc(localDate(a.created_at)),esc(a.business),esc(a.name),esc(a.email),esc(a.service),
    statusPill(a.status),'<button data-inquiry="'+a.id+'">View inquiry</button>']);
}
function offerDialog(){
 const rate=publicOffer.monthly_cents;
 adminDialog('Website pricing',`<form data-form="offer">
  <input type="hidden" name="revision" value="${publicOffer.revision}">
  <label>Monthly subscription (PHP)
   <input type="number" name="amount" min="0.01" max="10000000" step=".01" placeholder="Request a quote" value="${rate?(Number(rate)/100).toFixed(2):''}">
  </label>
  <label>Public description<textarea name="details" rows="4" maxlength="400" placeholder="Describe the branches, features and services included.">${esc(publicOffer.details)}</textarea></label>
  <p class="small muted">Leave the amount empty to display “Request a quote”. The description is public even when the amount is empty. Existing subscriptions and private quotes stay unchanged.</p>
  ${formActions('Publish website pricing')}
 </form>`);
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
    <p class="small muted">Saving marks this inquiry as Quoted and keeps previous revisions. Share the saved quotation manually. No email, payment or account change occurs.</p>
    ${formActions(current?'Save revised quotation':'Save quotation')}
   </form>`}
   ${quotes.length>1?'<details><summary>Previous revisions ('+(quotes.length-1)+')</summary>'+quotes.slice(1).map(q=>'<pre class="notice lead-body">'+esc(quoteText(lead,q))+'</pre>').join('')+'</details>':''}`;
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
async function platformLoad(){const [a,s,p,l,leads,offer]=await Promise.all([api('/platform/accounts'),api('/platform/summary'),api('/platform/payments'),api('/platform/audit'),api('/platform/inquiries'),api('/offer')]);inquiries=leads;publicOffer=offer;accounts=a;platformSummary=s;platformPayments=p;platformAudit=l;platformAuthed=true;platformView()}
function adminDialog(title,body){document.querySelector('#sub-dialog')?.remove();const d=document.createElement('dialog');d.id='sub-dialog';d.className='admin-dialog';d.innerHTML='<div class="pagehead"><h2>'+esc(title)+'</h2><button type="button" data-action="close-sub" aria-label="Close">✕</button></div>'+body;document.body.append(d);d.showModal();return d}
function formActions(label='Save changes'){return '<div class="form-actions"><button class="primary">'+esc(label)+'</button><button type="button" data-action="close-sub">Cancel</button></div>'}
async function manage(id){const a=accounts.find(x=>x.id===id);if(!a)return;
 const d=adminDialog('Manage subscription · '+a.name,'<form data-form="subscription"><input type="hidden" name="workspace" value="'+id+'"><div class="grid"><label>Assigned plan<input name="plan" maxlength="80" required value="'+esc(a.plan)+'"></label><label>Subscription amount (PHP)<input name="amount" type="number" step=".01" min="0" max="10000000" required value="'+(Number(a.subscription_cents)/100).toFixed(2)+'"></label><label>Payment status<select name="status">'+['PENDING','TRIAL','PAID','UNPAID','HOLD'].map(s=>'<option '+(a.status===s?'selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Next payment / expiry (Manila)<input name="expiry" type="date" value="'+esc(formatDate(a.expires_at))+'"></label><label>Change type<select name="reason"><option>Account updated</option><option>Initial subscription</option><option>Renewal</option><option>Upgrade</option><option>Downgrade</option><option>On hold</option><option>Reactivated</option><option>Marked unpaid</option></select></label></div><label>Remarks<input name="remarks" required maxlength="400"></label><p class="small muted">Leave expiry blank to start a 30-day trial. Payment status alone does not create a payment receipt. Account approval and access controls are separate.</p>'+formActions('Save subscription')+'</form><h2>Subscription history</h2><div id="history" class="scroll">Loading…</div>');
 try{const h=await api('/platform/history'+query({workspace:id}));if(d.isConnected)d.querySelector('#history').innerHTML=h.length?table(['Date','Status change','Plan','Expiry','Remarks'],h.map(x=>[esc(localDate(x.created_at)),esc(x.old_status+' → '+x.new_status),esc(x.plan),esc(formatDate(x.expires_at)),esc(x.remarks)])):empty('No subscription history')}catch(e){toast(e.message)}
}
function reviewAccount(id){const a=accounts.find(x=>x.id===id);if(!a)return;adminDialog('Review application · '+a.name,'<div class="notice"><strong>'+esc(a.owner_name||'Business owner')+'</strong><p>'+esc(a.owner_email)+' · '+esc(a.owner_phone||'No phone provided')+'</p><p>Received: '+esc(localDate(a.created_at))+'</p></div><form data-form="review"><input type="hidden" name="workspace" value="'+id+'"><label class="check"><input type="checkbox" name="emailReviewed" '+(a.email_reviewed_at?'checked':'')+'> I have manually confirmed this owner’s email / identity</label><label>Decision<select name="decision">'+['PENDING','APPROVED','REJECTED'].map(s=>'<option '+(a.application_status===s?'selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Review remarks<input name="remarks" maxlength="500" required value="'+esc(a.review_note||'')+'"></label><p class="small muted">Approval does not automatically activate paid access. Assign a trial or paid subscription in Account Directory. Email OTP is not yet automated.</p>'+formActions('Save review')+'</form>')}
function accessAccount(id){const a=accounts.find(x=>x.id===id);if(!a)return;adminDialog((a.access_enabled?'Suspend':'Enable')+' access · '+a.name,'<p class="muted">This independently controls POS access for the entire business. Existing subscription dates and payment records are preserved. Users can still sign in to see their blocked status.</p><form data-form="access"><input type="hidden" name="workspace" value="'+id+'"><input type="hidden" name="enabled" value="'+(!a.access_enabled)+'"><label>Reason / remarks<input name="remarks" required maxlength="500"></label>'+formActions(a.access_enabled?'Suspend access':'Enable access')+'</form>')}
async function detailAccount(id){const a=accounts.find(x=>x.id===id);if(!a)return;const d=adminDialog('Business account · '+a.name,'<div id="detail-body">Loading…</div>');try{const v=await api('/platform/detail'+query({workspace:id}));if(!d.isConnected)return;d.querySelector('#detail-body').innerHTML='<div class="notice"><strong>'+esc(a.owner_name||'Owner')+'</strong><p>'+esc(a.owner_email)+'</p><p>'+esc(a.plan)+' · '+esc(a.status)+' · '+(a.access?'Enabled':'Blocked')+'</p></div><h2>Branches</h2>'+(v.branches.length?table(['Name','Address','Status'],v.branches.map(b=>[esc(b.name),esc(b.address),b.active?'Active':'Disabled'])):empty('No branches'))+'<h2>Users</h2>'+(v.users.length?table(['Name / email','Role','Branch','Status','Action'],v.users.map(u=>['<strong>'+esc(u.name)+'</strong><small>'+esc(u.email)+'</small>',esc(u.role),esc(u.branch||'All'),u.active?'Active':'Disabled',u.role==='OWNER'?'Protected':'<button data-staff="'+u.id+'" data-workspace="'+id+'" data-enabled="'+(!u.active)+'">'+(u.active?'Disable':'Enable')+'</button>'])):empty('No users'))+'<h2>Verified subscription payment history</h2>'+(v.payments.length?table(['Date','Amount','Method','Reference'],v.payments.map(p=>[esc(localDate(p.paid_at)),money(p.amount_cents),esc(p.method),esc(p.reference)])):empty('No payments recorded'))+'<div class="form-actions"><button class="primary" data-manage="'+id+'">Manage subscription</button><button data-payment-account="'+id+'">Record payment</button></div>'}catch(e){toast(e.message)}}
function paymentDialog(id=''){const eligible=accounts.filter(a=>a.application_status==='APPROVED');adminDialog('Record verified subscription payment','<form data-form="platform-payment"><label>Business<select name="workspace" required>'+opt(eligible,id,'Select approved business')+'</select></label><div class="grid"><label>Amount received (PHP)<input type="number" name="amount" min=".01" max="10000000" step=".01" required></label><label>Payment method<select name="method"><option>GCASH</option><option>BANK</option><option>CASH</option><option>CARD</option><option>OTHER</option></select></label><label>Payment reference / receipt number<input name="reference" maxlength="120" required></label><label>Date paid (Manila)<input type="date" name="paid" max="'+day()+'" value="'+day()+'" required></label></div><label>Remarks<input name="remarks" maxlength="500" required></label><label class="check"><input name="verified" type="checkbox" required> I have verified the actual payment was received.</label><p class="small muted">The record is separate from retail POS sales and does not automatically extend the subscription. Use Manage subscription after recording a renewal.</p>'+formActions('Record payment')+'</form>')}
function staffDialog(t){adminDialog('Change staff access','<form data-form="staff-access"><input name="workspace" type="hidden" value="'+t.dataset.workspace+'"><input name="user" type="hidden" value="'+t.dataset.staff+'"><input name="enabled" type="hidden" value="'+t.dataset.enabled+'"><p class="muted">'+(t.dataset.enabled==='true'?'Enable':'Disable')+' this staff account. Disabling signs the user out.</p><label>Reason<input name="remarks" maxlength="500" required></label>'+formActions('Save access')+'</form>')}
document.addEventListener('submit',async e=>{const f=e.target;if(!f.dataset.form)return;e.preventDefault();if(submitting)return;const kind=f.dataset.form,b=fields(f),btn=f.querySelector('button:not([type=button])');submitting=true;f.setAttribute('aria-busy','true');if(btn)btn.disabled=true;try{
if(kind==='login'){await api('/login','POST',b);await start()}
else if(kind==='register'){await api('/register','POST',{...b,trial:true});
 history.replaceState(null,'',location.pathname);
 root.innerHTML=`<div class="login-side" style="min-height:100vh"><section class="login-card card">
 <h1>Application received</h1><p>We’ll review ${esc(b.business)} and confirm your email before activating the trial.</p>
 <p>Sign in with ${esc(b.email)} to check your status. Your trial starts on activation.</p>
 <button class="primary" data-action="show-login">Sign in</button><p><a href="/#playground">Explore the sample shop</a></p>
 </section></div>`}
else if(kind==='platform-login'){await api('/platform/login','POST',b);await platformLoad()}
else if(kind==='appearance'){const payload=EzAppearance.normalize(b);user.appearance=await api('/appearance','PATCH',payload);shell();await render();toast('Workspace appearance saved')}
else if(kind==='dates'){from=b.from;to=b.to;await render()}
else if(kind==='category'){await api('/categories',b.id?'PATCH':'POST',{id:b.id||undefined,name:b.name,color:b.color});editId=null;await reload();toast('Category saved')}
else if(kind==='product'){await api('/products',b.id?'PATCH':'POST',{id:b.id||undefined,category:b.category,name:b.name,sku:b.sku,price:cents(b.price),cost:cents(b.cost),track:b.track==='on',active:b.active==='on',color:b.color});editId=null;await reload();toast('Product saved')}
else if(kind==='branch'){await api('/branches','POST',b);await reload();toast('Branch created')}
else if(kind==='user'){await api('/users','POST',b);await render();toast('User created')}
else if(kind==='stock'){await api('/stock','POST',{branch,product:b.product,delta:Number(b.delta),threshold:Number(b.threshold),remarks:b.remarks});await reload();toast('Stock saved')}
else if(kind==='expense'){await api('/expenses','POST',{branch:b.branch,description:b.description,amount:cents(b.amount)});f.reset();toast('Expense saved')}
else if(kind==='checkout'){requestId??=crypto.randomUUID();const result=await api('/checkout','POST',{branch,request:requestId,payment:b.payment,reference:b.reference,tender:cents(b.tender),items:[...cart].map(([product,qty])=>({product,qty}))});cart.clear();requestId=null;await reload();await receipt(result.id);toast('Sale saved')}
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
if(t.dataset.view){view=t.dataset.view;editId=null;filter='';search='';shell();await render();return}
if(t.hasAttribute('data-category')){filter=t.dataset.category;renderPos();return}
if(t.dataset.add){const p=cat.products.find(x=>x.id===t.dataset.add);if(!p||!p.active)return;const n=(cart.get(p.id)||0)+1;if(p.track_stock&&n>Number(p.stock)){toast('Insufficient stock');return}cart.set(p.id,n);requestId=null;renderPos();return}
if(t.dataset.minus){const n=(cart.get(t.dataset.minus)||0)-1;if(n<=0)cart.delete(t.dataset.minus);else cart.set(t.dataset.minus,n);requestId=null;renderPos();return}
if(t.dataset.edit){editId=t.dataset.edit;catalogView();return}
if(t.dataset.receipt){await receipt(t.dataset.receipt);return}
if(t.dataset.user){await api('/users/status','PATCH',{id:t.dataset.user,active:t.dataset.active==='true'});await render();return}
if(t.dataset.adminView){adminView=t.dataset.adminView;adminPage=1;adminFilter='';search='';platformView();return}
if(t.dataset.review){reviewAccount(t.dataset.review);return}
if(t.dataset.access){accessAccount(t.dataset.access);return}
if(t.dataset.detail){await detailAccount(t.dataset.detail);return}
if(t.dataset.staff){staffDialog(t);return}
if(t.dataset.paymentAccount){paymentDialog(t.dataset.paymentAccount);return}
if(t.dataset.inquiry){await openInquiry(t.dataset.inquiry);return}
if(t.dataset.manage){await manage(t.dataset.manage);return}
switch(t.dataset.action){
case'publish-offer':offerDialog();break;
case'show-register':history.replaceState(null,'',location.pathname+'#register');login(true);break;
case'show-login':history.replaceState(null,'',location.pathname);login();break;
case'logout':await api('/logout','POST',{});user=null;cart.clear();login();break;
case'platform-logout':await api('/platform/logout','POST',{});platformAuthed=false;accounts=[];inquiries=[];adminFilter=search='';login();break;
case'platform-refresh':await platformLoad();break;
case'admin-collapse':adminCollapsed=!adminCollapsed;platformView();break;
case'admin-prev':adminPage=Math.max(1,adminPage-1);renderAccounts();break;
case'admin-next':adminPage++;renderAccounts();break;
case'new-payment':paymentDialog();break;
case'collapse':collapsed=!collapsed;shell();await render();break;
case'appearance-reset':{const f=document.getElementById('appearance-form');if(!f||user?.role!=='OWNER')break;for(const [k,v] of Object.entries(EzAppearance.defaults))if(f.elements.namedItem(k))f.elements.namedItem(k).value=v;f.querySelector('#appearance-logo-file').value='';EzAppearance.preview(f,user.business);toast('Defaults previewed. Save to apply.');break}
case'appearance-remove-logo':{const f=document.getElementById('appearance-form');if(f){f.elements.logo.value='';f.querySelector('#appearance-logo-file').value='';EzAppearance.preview(f,user.business)}break}
case'cancel-edit':editId=null;catalogView();break;
case'clear-cart':cart.clear();requestId=null;renderPos();break;
case'refresh':await reload();break;
case'today':from=to=day();await render();break;
case'week':{const d=new Date(day()+'T00:00:00+08:00');d.setTime(d.getTime()-6*86400000);from=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);to=day();await render();break}
case'month':from=day().slice(0,8)+'01';to=day();await render();break;
case'close-sub':document.querySelector('#sub-dialog')?.remove();break;
case'close-receipt':document.querySelector('#receipt-dialog')?.remove();document.querySelector('.receipt-print')?.remove();break;
case'print':window.print();break;
}
}catch(err){toast(err.message)}});
document.addEventListener('change',async e=>{try{if(e.target.id==='appearance-logo-file'){const f=e.target.closest('form'),file=e.target.files?.[0];if(!file)return;const save=f.querySelector('button.primary');save.disabled=true;try{const logo=await EzAppearance.encodeLogo(file);if(f.isConnected){f.elements.logo.value=logo;EzAppearance.preview(f,user.business)}}finally{if(f.isConnected)save.disabled=false}return}if(e.target.closest('#appearance-form')){EzAppearance.preview(e.target.closest('form'),user.business);return}if(e.target.matches('form[data-form="stock"] select[name="product"]')){
 const product=cat.products.find(p=>p.id===e.target.value);
 e.target.form.elements.threshold.value=product?.low_threshold??0;
}
if(e.target.id==='admin-filter'){adminFilter=e.target.value;adminPage=1;renderAccounts()}if(e.target.id==='branch-select'){branch=e.target.value;await reload()}if(e.target.id==='payment'){const cash=e.target.value==='CASH';const tender=document.getElementById('tender-field'),reference=document.getElementById('reference-field');tender.hidden=!cash;tender.querySelector('input').required=cash;reference.hidden=cash;reference.querySelector('input').required=!cash}}catch(err){toast(err.message)}});
document.addEventListener('input',e=>{if(e.target.closest('#appearance-form'))EzAppearance.preview(e.target.closest('form'),user.business);if(e.target.id==='account-search'){search=e.target.value;adminPage=1;renderAccounts()}if(e.target.id==='product-search'){search=e.target.value;const position=e.target.selectionStart;renderPos();const el=document.getElementById('product-search');el.focus();el.setSelectionRange(position,position)}});
(async()=>{try{if(platform)await platformLoad();else await start()}catch(e){login(!platform&&location.hash==='#register');if(e.status!==401)toast(e.message)}})();
