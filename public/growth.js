'use strict';
const growthViews=['health','lots','delivery','store','orders'];
const growthWidgets={metrics:'Sales totals',deductions:'Sales breakdown',trends:'Sales and payment charts',performance:'Performance table',comparison:'Branch and category charts',health:'Business Health'};
function recovery(secret){
 login();
 const box=R('.entry-card');
 box.innerHTML=`<div class="entry-title"><span>Ezermate POS</span><h1>${secret?'Reset password':'Forgot password?'}</h1>
 <p>${secret?'Use at least 12 characters. Changing your password will sign you out on all devices.':'Enter the email address you use to sign in. The link expires after 15 minutes.'}</p></div>
 <form>${secret?'<label>New password<input name="password" minlength="12" maxlength="128" type="password" autocomplete="new-password" required></label><label>Confirm password<input name="repeat" type="password" autocomplete="new-password" required></label>':'<label>Email address<input type="email" autocomplete="email" name="email" required></label>'}
 <p role="status"></p><button class="primary">${secret?'Save password':'Send reset link'}</button></form>
 <button data-action="show-login">Back to sign in</button>`;
 R('form',box).onsubmit=async e=>{
   e.preventDefault();
   const form=e.currentTarget,btn=R('button',form),msg=R('[role=status]',form),data=fields(form);
   if(btn.disabled)return;
   btn.disabled=true;
   try{
     if(secret&&data.password!==data.repeat)throw Error('Passwords must match.');
     await api(secret?'/reset':'/forgot','POST',secret?{password:data.password,token:secret}:{email:data.email});
     if(box.isConnected)form.innerHTML=secret?'<p role="status">Password updated. Sign in again with your new password.</p>':'<p role="status">If there’s an active account for this address, a link will arrive shortly. Check spam or try again after two minutes.</p>';
   }catch(err){msg.textContent=err.message;btn.disabled=false}
 };
}
const growthData=key=>api('/growth/'+key+query({branch}));
const growthSave=(key,data)=>api('/growth/'+key,'POST',data);
const growthBtn=(key,title,cls='')=>`<button type="button" class="${cls}" data-growth="${key}">${title}</button>`;
const growthEmpty=msg=>`<p class="muted gr-blank">${msg}</p>`;
function healthList(r,limit){
 return r.notes.slice(0,limit).map(n=>`<div class="gr-note"><span class="gr-marker" data-level="${n.level}"></span><div><strong>${esc(n.label)}</strong><p>${esc(n.detail)}</p></div>
 ${n.view==='dashboard'||(n.view==='health'&&view==='health')?'':go(n.view,({catalog:'Items',lots:'Batches',reports:'Reports',inventory:'Inventory',expenses:'Expenses',shifts:'Shifts',health:'Budget'})[n.view])}</div>`).join('');
}
function productPanel({items,waste,loss}){
 const percent=n=>n==null?'—':n.toFixed(1)+'%';
 const alerts=items.filter(x=>x.alert).length;
 const rows=items.map(x=>[
   '<strong>'+esc(x.name)+'</strong><br><small>'+esc(x.sku)+'</small>',money(x.cost),money(x.price),money(x.profit),
   percent(x.margin),percent(x.target),x.suggested?money(x.suggested):'—',
   esc([x.profit<0?'Loss':'',x.below?'Below target':'',x.margin<x.oldMargin?'Was '+percent(x.oldMargin):'',...x.risen].filter(Boolean).join(' · ')||'—')
 ]);
 return `<section class="card gr-notes" id="price-watch">
 <div class="section-line"><h2>Product profitability</h2>${go('catalog','Review items')}</div>
 <p class="small muted">All branches share catalog prices. Compare base recipes, target margins and items sold below cost. Prices include assigned tax and exclude discounts and optional extras.</p>
 ${rows.length?`<strong>${alerts} to review · ${rows.length} monitored</strong>
 <p class="small muted">Suggested prices use your target or the margin at the last recipe save. Saving the item resets its cost comparison. Prices never change automatically.</p>
 ${table(['Item','Cost','Price','Profit','Margin','Target','Suggested','Change'],rows.slice(0,8))}
 ${rows.length>8?'<details><summary>Show '+(rows.length-8)+' more items</summary>'+table(['Item','Cost','Price','Profit','Margin','Target','Suggested','Change'],rows.slice(8))+'</details>':''}`:'<p>Add a fixed-price recipe or set a target margin to start monitoring.</p>'}
 </section><section class="card gr-notes"><h2>Waste this month · ${money(loss)}</h2>
 <p class="small muted">Losses at the time of recording for the selected branches. Tracked separately from expenses and net sales.</p>
 ${waste.length?table(['Reason','Entries','Value'],waste.map(l=>[esc(l.reason),l.entries,money(l.loss)])):'<p>No recorded waste this month.</p>'}</section>`;
}
function healthPanel(r){
 const business=user.tier==='Business',forecast=r.forecast!=null;
 const spend=r.budget==null?'No budget':money(r.budget);
 return `<div class="gr-stack">
 <div class="metrics metrics-four">
 ${cell('Last 7 days',money(r.week),'Previous 7 days · '+money(r.previous))}
 ${cell('Net this month',money(r.net),r.orders+' orders · After costs, tax and expenses')}
 ${cell('Expenses',money(r.expenses),business?'Budget · '+spend:'Month to date')}
 ${business?cell('Projected net',forecast?money(r.forecast):'—','Month-end estimate'):cell('Orders',r.orders,'Month to date')}
 </div>
 <section class="card gr-notes"><h2>Recommended actions</h2>${healthList(r)}</section>
 ${productPanel(r.products)}
 ${business?`<section class="card" id="gr-finance"><div class="section-line"><h2>Expense budget &amp; forecast</h2>
 ${user.role==='OWNER'&&branch?growthBtn('budget','Set budget','primary'):''}</div>
 <div class="gr-values"><div>Monthly budget<b>${spend}</b></div><div>Remaining<b>${r.budget==null?'—':money(r.budget-r.expenses)}</b></div>
 <div>Projected expenses<b>${forecast?money(r.spend):'—'}</b></div></div>
 ${r.budget>0?`<progress value="${Math.max(0,r.expenses)}" max="${r.budget}"></progress>`:''}
 <p class="muted small">${!branch?'Budget covers '+r.coverage+' of '+cat.branches.length+' branches. Expenses include all branches. Select a branch to manage its budget. ':''}
 ${forecast?'Estimates use the daily average for '+(r.day-1)+' complete days this month, multiplied by '+r.days+'. Actual results may differ.':'Estimates appear after a complete day with sales or expenses this month.'}</p></section>
 <section class="card" id="gr-staff"><h2>Cashier performance</h2>
 <p class="muted small">This month by branch. Differences compare counted cash with expected cash at shift close. Review individual shifts before drawing conclusions.</p>
 ${r.staff.length?table(['Cashier','Orders','Net sales','Discounts','Refunds','Flagged / closed','Net difference','Total absolute difference'],
  r.staff.map(x=>[esc(x.name)+'<small>'+esc(x.branch)+'</small>',x.orders||0,money(x.revenue),money(x.discounts),x.refunds||0,(x.flags||0)+' / '+(x.shifts||0),x.shifts?money(x.difference):'—',x.shifts?money(x.variance):'—'])):growthEmpty('No receipts or closed shifts for this period.')}
 ${go('shifts','Review shifts')}</section>`:'<section class="card"><h2>Business tools</h2><p>Get branch budgets, profit forecasts, cashier comparisons and customizable dashboard widgets with Business.</p>'+upgradeButton('Business')+'</section>'}
 </div>`;
}
async function customizeDashboard(ticket){
 const scope=content();
 const order=await growthData('widgets');
 if(ticket!==version||!scope.isConnected)return;
 const rows={metrics:R('.metrics',scope),deductions:R('.deductions',scope),trends:R('.trend-grid',scope),performance:R('.breakdown',scope),comparison:scope.querySelectorAll('.trend-grid')[1]};
 const summary=document.createElement('section');
 summary.className='card gr-notes';
 rows.health=summary;
 for(const k in rows)if(rows[k])rows[k].hidden=!order.includes(k);
 for(const k of order)if(rows[k])scope.append(rows[k]);
 if(user.role==='OWNER'){
   const bar=R('.range-bar',scope);
   bar.insertAdjacentHTML('afterend','<div class="gr-right">'+growthBtn('widgets','Customize dashboard')+'</div>');
   R('[data-growth=widgets]',scope).onclick=()=>widgetDialog(order);
 }
 if(order.includes('health')){
   summary.textContent='Checking your business…';
   const data=await growthData('health').catch(()=>null);
   if(!data){summary.textContent='Business Health is unavailable. Refresh to retry.';return}
   if(ticket===version)summary.innerHTML='<div class="section-line"><h2>Business Health</h2>'+go('health','View all')+'</div><p class="muted small">Current alerts · Independent of the dashboard date range</p>'+healthList(data,2);
 }
}
function widgetDialog(order){
 const keys=Object.keys(growthWidgets);
 const row=(k,checked)=>`<div class="gr-widget"><label class="check"><input type="checkbox" name="widgets" value="${k}" ${checked?'checked':''}>${growthWidgets[k]}</label>
  <button type="button" data-sort="up" aria-label="Move ${growthWidgets[k]} up">↑</button><button type="button" data-sort="down" aria-label="Move ${growthWidgets[k]} down">↓</button></div>`;
 const d=retailDialog('Customize dashboard','<p>Choose and reorder sections for your business.</p><div id="widget-list">'+[...new Set([...order,...keys])].map(k=>row(k,order.includes(k))).join('')+'</div>'+growthBtn('default','Restore defaults'),
  async(_,form)=>{await growthSave('widgets',{widgets:new FormData(form).getAll('widgets')});await render()});
 d.addEventListener('click',e=>{
   const b=e.target.closest('[data-sort]'),line=b?.closest('.gr-widget');
   if(b?.dataset.sort==='up')line.previousElementSibling?.before(line);
   if(b?.dataset.sort==='down')line.nextElementSibling?.after(line);
   if(e.target.closest('[data-growth=default]'))R('#widget-list',d).innerHTML=keys.map(k=>row(k,true)).join('');
 });
}
function lotPanel(rows){
 const due=rows.filter(l=>l.days<=7&&l.days>=0),expired=rows.filter(l=>l.days<0);
 return `<div class="gr-stack"><div class="metrics">
 ${cell('Active batches',rows.length,'Including expired stock')+cell('Due within 7 days',due.length,money(due.reduce((v,l)=>v+Number(l.value),0))+' at cost')+cell('Expired',expired.length,'Blocked at checkout')}</div>
 <section class="card"><div class="section-line"><h2>Stock by expiry date</h2>${growthBtn('add','+ Add batch','primary')}</div>
 <p class="muted">Sales use the earliest dated stock first, then unlabelled units. Products are sellable through their expiry date in Philippine time. Expired units stay in physical stock until discarded.</p>
 <div class="gr-filter"><input id="lot-search" type="search" placeholder="Search item, SKU or batch" aria-label="Find batch"><select id="lot-days" aria-label="Expiry range"><option value="all">All batches</option><option value="-1">Expired</option><option value="7">Due in 7 days</option><option value="30">Due in 30 days</option></select></div>
 <div id="lot-table"></div></section></div>`;
}
function lotDialog(l,action){
 const items=cat.products.filter(p=>p.track_stock).map(p=>({id:p.id,name:p.name+' · '+p.sku}));
 const available=l?+l.qty:'';
 retailDialog(!l?'Add stock batch':action==='discard'?'Discard stock':'Remove batch label',
  (l?`<p>${esc(l.name)} · ${esc(l.code)} · ${esc(l.branch)}<br>${action==='discard'?'This decreases physical stock.':'Use only to correct a label. These units will be sellable as unlabelled stock.'}</p>
  <label>Reason<input required name="reason" maxlength="140"></label>`:
  `<label>Action<select name="mode"><option value="label">Label existing stock</option><option value="receive">Receive new units and increase stock</option></select></label>
   <label>Branch<select name="branch" required>${opt(cat.branches,branch,'Choose branch')}</select></label><label>Tracked item<select name="product" required>${opt(items,'','Choose item')}</select></label>
   <label>Batch number<input name="code" maxlength="64" required></label><label>Expiration date<input type="date" name="expires" required></label>`)+
  `<label>Quantity<input type="number" required name="qty" min="0.001" step="0.001" max="${available||1000000}" value="${available}"></label>`,
  async b=>{await growthSave('lots',{...b,qty:+b.qty,...(l?{mode:action,branch:l.branch_id,product:l.product_id,code:l.code,expires:l.expires}:{})});await reload()},l?'Confirm':'Save batch');
}
function showLots(rows){
 const search=R('#lot-search'),days=R('#lot-days');
 const show=()=>{
   const lines=rows.map((l,i)=>({...l,i})).filter(l=>[l.name,l.sku,l.code,l.branch].join(' ').toLowerCase().includes(search.value.toLowerCase())&&(days.value==='all'||(days.value==='-1'?l.days<0:l.days>=0&&l.days<=Number(days.value))));
   R('#lot-table').innerHTML=lines.length?table(['Item','Branch','Batch','Expires','Quantity','Cost value','Actions'],lines.map(l=>[esc(l.name)+'<small>'+esc(l.sku)+'</small>',esc(l.branch),esc(l.code),esc(l.expires)+'<small>'+(l.days<0?'Expired':l.days===0?'Today':l.days+' days')+'</small>',+l.qty+' '+esc(l.unit||'each'),money(l.value),'<div class="op-tools">'+growthBtn('release-'+l.i,'Unlabel')+growthBtn('discard-'+l.i,'Discard','danger')+'</div>'])):growthEmpty('No matching batches. Use Add batch to label stock or record a delivery.');
 };
 search.oninput=days.onchange=show;show();
}
function reportPanel(data){
 const config=data.schedule||{frequency:'off',hour:8};
 return `<section class="card gr-form"><h2>Sales email</h2>
 <p>Send an all-branch summary to <b>${esc(data.owner_email)}</b>. Includes orders, refunds, tax, costs, expenses, estimated net and sales by branch.</p>
 <form id="gr-report">
 <label>Reporting period<select name="frequency">${optionList({off:'Off',daily:'Yesterday · every day',weekly:'Previous week · Mondays',monthly:'Previous month · 1st day'},config.frequency)}</select></label>
 <label>Delivery hour · Philippine time<select name="hour">${Array.from({length:24},(_,h)=>`<option value="${h}" ${h===config.hour?'selected':''}>${String(h).padStart(2,'0')}:00</option>`).join('')}</select></label>
 <p class="small muted">Checks every five minutes after the selected hour. The latest complete period may be sent today when first enabled.</p>
 <p>Last delivery · ${data.latest?esc(data.latest.state)+' · '+esc(localDate(data.latest.attempted)):'None yet'}</p>
 <div><button class="primary">Save schedule</button></div></form></section>`;
}
function storePanel(s){
 const products=cat.products.filter(p=>p.active&&+p.price_cents>0&&!p.details.variable&&(!p.details.unit||p.details.unit==='each')&&!p.details.recipe?.length&&!p.details.modifiers?.length);
 const options=(items,key)=>items.map(i=>`<label class="check"><input type="checkbox" name="${key}" value="${i.id}" ${s[key]?.includes(i.id)?'checked':''}>${esc(i.name)} ${i.sku?' · '+esc(i.sku)+' · '+money(i.price_cents):''}</label>`).join('')||growthEmpty('No eligible entries yet.');
 const url=location.origin+'/shop.html?shop='+encodeURIComponent(s.slug);
 return `<section class="card gr-form"><div class="section-line"><h2>Pickup storefront</h2><span class="pill">${s.enabled?'Published':'Private'}</span></div>
 <p>Choose which branch names, addresses and products to publish. Your current business logo, display name and accent color appear on the shop.</p>
 ${s.enabled?`<div class="gr-share"><a target="_blank" rel="noopener" href="${esc(url)}">${esc(url)}</a>${growthBtn('copy','Copy link')}</div>`:''}
 <form id="gr-store"><label>Shop link name · permanent<input name="slug" required pattern="[a-z0-9][a-z0-9\\-]{2,50}[a-z0-9]" placeholder="cebu-coffee" value="${esc(s.slug)}" ${s.slug?'readonly':''}></label>
 <label>Pickup instructions<textarea name="intro" maxlength="320" placeholder="Opening hours and where to collect the order">${esc(s.intro)}</textarea></label>
 <h3>Pickup locations</h3><div class="gr-choices">${options(cat.branches,'locations')}</div>
 <h3>Menu</h3><p class="small muted">Choose up to 250 fixed-price items sold by piece without recipes or modifiers. Only checkout records payment and deducts stock.</p>
 <div class="gr-choices">${options(products,'products')}</div>
 <label class="check"><input type="checkbox" name="enabled" ${s.enabled?'checked':''}>Publish this shop and accept pickup requests</label>
 <div class="op-tools"><button class="primary">Save storefront</button>${go('orders','View orders')}</div>
 </form></section>`;
}
function ordersPanel(rows){
 return `<section class="card"><h2>Pickup requests</h2><p>Refresh for new orders. Verify availability and contact the customer before preparing. Collect payment at pickup. Stock is not reserved.</p>
 <div class="gr-orders">${rows.map((o,i)=>`<article><div class="section-line"><h3>#${o.id.slice(0,8)} · ${esc(o.customer)}</h3><span class="pill">${esc(o.status)}</span></div>
 <p>${esc(branchLabel(o.branch_id))} · ${esc(localDate(o.created_at))}</p><p>${esc(o.phone)}</p>
 ${o.items.map(x=>`<div class="gr-line"><span>${x.qty} × ${esc(x.name)}</span><b>${money(x.price*x.qty)}</b></div>`).join('')}
 <strong>${o.status==='Paid'?'Paid':o.status==='Cancelled'?'Cancelled':'Due at pickup'} · ${money(o.total)}</strong><div class="op-tools">
 ${o.status==='New'?growthBtn('Accepted-'+i,'Accept','primary'):''}
 ${o.status==='Accepted'?growthBtn('Ready-'+i,'Mark ready'):''}
 ${user.pos&&['Ready','Accepted'].includes(o.status)?growthBtn('pay-'+i,'Load at register','primary'):''}
 ${['New','Accepted','Ready'].includes(o.status)?growthBtn('Cancelled-'+i,'Cancel order'):''}
 </div></article>`).join('')||growthEmpty('No pickup orders. Completed and cancelled orders appear here for seven days.')}</div></section>`;
}
async function growthView(ticket){
 const name=view;
 const [title,endpoint,draw]=({
   health:['Business Health','health',healthPanel],lots:['Inventory batches','lots',lotPanel],delivery:['Scheduled reports','mail',reportPanel],
   orders:['Online orders','orders',ordersPanel],store:['Online store','shop',storePanel]
 })[name];
 const data=await growthData(endpoint);
 if(ticket!==version)return;
 const panel=document.createElement('div');
 panel.className='gr-stack';
 panel.innerHTML=page(title,['store','delivery'].includes(name)?user.business:(branch?branchLabel(branch):'All branches')+' · Philippine time',growthBtn('refresh','Refresh'))+draw(data);
 content().replaceChildren(panel);
 if(name==='lots')showLots(data);
 if(name==='store'&&data.enabled){
   R('[name=enabled]',panel).onchange=e=>{
     for(const f of panel.querySelectorAll('input[type=checkbox]:not([name=enabled])'))f.disabled=!e.target.checked;
   };
 }
 panel.addEventListener('submit',async e=>{
   e.preventDefault();
   const form=e.target,btn=R('.primary',form),f=new FormData(form),b=fields(form);
   if(btn.disabled)return;
   btn.disabled=true;
   try{
     if(name==='delivery')await growthSave('mail',{frequency:b.frequency,hour:+b.hour});
     if(name==='store')await growthSave('shop',{...b,enabled:f.has('enabled'),locations:f.getAll('locations'),products:f.getAll('products')});
     if(ticket===version){toast('Saved');await render()}
   }catch(err){toast(err.message)}finally{btn.disabled=false}
 });
 panel.addEventListener('click',async e=>{
   const btn=e.target.closest('[data-growth]');
   if(!btn||btn.disabled||ticket!==version)return;
   const [key,i]=btn.dataset.growth.split('-');
   btn.disabled=true;
   try{
     if(key==='refresh')await reload();
     else if(key==='budget')retailDialog('Budget · '+data.month,`<p>${esc(branchLabel(branch))}</p><label>Monthly expense limit (₱)<input type="number" min="0" max="1000000000" step=".01" required name="amount" value="${data.budget==null?'':data.budget/100}"></label>`,
      async b=>{await growthSave('budget',{branch,month:data.month,amount:cents(b.amount)});await render()});
     else if(key==='copy'){await navigator.clipboard.writeText(R('.gr-share a',panel).href);toast('Shop link copied')}
     else if(name==='lots')lotDialog(data[i],key);
     else if(name==='orders'){
       const order=data[i];
       if(key==='pay'){
         if(cart.size)throw Error('Finish or clear your current ticket first.');
         await loadCatalog();
         if(ticket!==version)return;
         const entries=order.items.map(x=>[lineKey({product:x.id}),x.qty]);
         if(order.items.some(x=>!productBy(x.id)?.active||+productBy(x.id).price_cents!==x.price)||shortage(entries))throw Error('Stock or prices changed. Review with the customer before taking payment.');
         resetTicket();cart=new Map(entries);ticketState.pickup=order.id;ticketState.label='Pickup #'+order.id.slice(0,8);ticketState.dining='Takeout';
         view='pos';shell();await render();
       }else{
         if(key==='Cancelled'&&!confirm('Cancel this pickup request?'))return;
         await growthSave('orders',{id:order.id,branch:order.branch_id,status:key});
         if(ticket===version)await render();
       }
     }
   }catch(err){toast(err.message)}finally{btn.disabled=false}
 });
}
