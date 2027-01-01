'use strict';
// These are the same locally licensed illustrations as the public checkout demo.
const registerArt={
 'hot-beverage':/coffee|tea|latte|espresso|mocha|americano|cappuccino|kape/i,
 'bubble-tea':/boba|milk tea|milktea/i, 'cup-with-straw':/drink|juice|water|cola|soda|beverage/i,
 'glass-of-milk':/milk|dairy/i,'canned-food':/can(ned)?\b|sardine|grocery|tuna/i,
 bread:/bread|pandesal|loaf|bakery/i,croissant:/croissant|pastr/i,shortcake:/cake|dessert/i,
 egg:/egg|itlog/i,banana:/fruit|banana|saging/i,cookie:/cookie|biscuit|snack/i,
 'chocolate-bar':/choc|candy/i,'t-shirt':/shirt|clothes|apparel/i, 'running-shoe':/shoe|footwear/i,
 handbag:/bag/i,'billed-cap':/hat|cap\b/i,socks:/socks/i,sunglasses:/glasses|eyewear/i
};
function artPicker(key){
 return `<div class="art-box" data-art="${key}">
 <div class="art-head"><span data-preview></span><b>${key==='item'?'Item':'Category'} icon</b><button type="button" data-reset>Clear</button></div>
 <div class="art-choices">${Object.keys(registerArt).map(id=>`<button type="button" title="${id.replaceAll('-',' ')}" data-picture="/items/${id}.svg"><img src="/items/${id}.svg" alt="${id.replaceAll('-',' ')}"></button>`).join('')}</div>
 <label>Upload icon or photo<input type="file" id="${key}-photo" accept="image/png,image/webp,image/jpeg"></label>
 <small data-hint role="status"></small></div>`;
}
function bindArtwork(scope,key,initial,name,onChange=()=>{}){
 const box=R('[data-art="'+key+'"]',scope),file=R('input',box),hint=R('[data-hint]',box);
 let value=initial||'',manual=!!initial||!!name.value,revision=0;
 function paint(){
   R('[data-preview]',box).innerHTML=value?`<img src="${esc(value)}" alt="Selected icon">`:'';
   box.querySelectorAll('[data-picture]').forEach(b=>b.setAttribute('aria-pressed',String(value===b.dataset.picture)));
   hint.textContent='PNG, JPEG or WebP up to 8 MB. Clear to use the tile color.';
   onChange(value);
 }
 function suggest(){
   if(manual)return;
   const match=/milk ?tea|boba/i.test(name.value)?'bubble-tea':Object.keys(registerArt).find(k=>registerArt[k].test(name.value));
   value=match?'/items/'+match+'.svg':'';
   paint();
 }
 name.addEventListener('input',suggest);
 box.addEventListener('click',e=>{
   const btn=e.target.closest('button');if(!btn)return;
   revision++;delete box.dataset.working;manual=true;file.value='';value=btn.dataset.picture||'';paint();
 });
 file.onchange=async()=>{
   if(!file.files.length)return;
   const token=++revision;manual=true;box.dataset.working='1';hint.textContent='Preparing image…';
   try{const encoded=await EzAppearance.encodeLogo(file.files[0]);if(token===revision){value=encoded;paint()}}
   catch(err){if(token===revision){hint.textContent='Could not use that image. Choose a smaller PNG, JPEG or WebP.';file.value=''}}
   finally{if(token===revision)delete box.dataset.working}
 };
 paint();
 return ()=>value;
}

function bindPlan(form){
 const {status,amount,expiry,plan}=form.elements;
 const summary=document.createElement('p');summary.className='notice';
 form.querySelector('.grid').after(summary);
 function update(e){
   if(e?.target===plan&&e.type==='change'){
     if(plan.value==='Ezermate Free')status.value='FREE';
     else if(status.value==='FREE')status.value='PENDING';
   }
   const free=status.value==='FREE';
   if(free){plan.value='Ezermate Free';amount.value='0';expiry.value=''}
   else if(e?.target===status){
     if(status.value==='TRIAL')plan.value='30-day trial';
     else if(status.value==='PAID'&&/^(30-day trial|trial|unassigned|ezermate free)$/i.test(plan.value))plan.value='Ezermate Pro';
     else if(plan.value==='Ezermate Free')plan.value='Ezermate Pro';
   }
   amount.readOnly=expiry.readOnly=free;
   expiry.required=status.value==='PAID';
   const business=/^(ezermate )?business$/i.test(plan.value.trim());
   summary.textContent=free?'Free • Basic checkout, one branch, stock balances and dashboard. No renewal. Existing records remain available.':
     status.value==='TRIAL'?'Pro trial • Includes Pro tools. Set an expiry or leave it blank for 30 days.':
     status.value==='PAID'?(business?'Business • Pro tools plus online pickup, cashier performance, branch targets, budgets, forecasts and dashboard customization.':'Pro • Scheduled reports, Business Health, batch tracking, purchasing, timecards, integrations and multiple branches.'):
     'Access stays blocked until you select Free, Trial or Paid and approve the application.';
 }
 form.addEventListener('change',update);update();
}
function upgradeButton(to){
 return user.role==='OWNER'?`<button class="primary" data-upgrade="${to}">Request ${to} quote</button>`:`<span class="pill">Ask the owner about ${to}</span>`;
}
function lockedPanel(plan,copy){
 return `<section class="card plan-block"><span class="pill">${plan}</span><h2>Unlock with Ezermate ${plan}</h2><p>${esc(copy)}</p>${upgradeButton(plan)}</section>`;
}
function planPanel(){
 const expires=user.expires_at&&new Intl.DateTimeFormat('en-PH',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Manila'}).format(new Date(user.expires_at));
 const trial=user.status==='TRIAL';
 const summary={Free:'One branch, checkout, stock balances and sales dashboard.',Pro:'Business Health, batch expiry, scheduled reports, multiple branches, purchasing, transfers and timecards.',Business:'Pro tools plus online pickup orders, custom dashboards, monthly branch targets, budgets, forecasts and cashier comparisons.'};
 return `<section class="card plan-block account-plan">
 <div class="section-line"><h2><i data-ez-icon="layers"></i> Your plan</h2>
 <span class="pill">${esc(user.tier)}${trial?' trial':''}</span></div>
 <p>${summary[user.tier]}</p>
 ${expires?`<div class="valid-until"><i data-ez-icon="calendar-days"></i> ${trial?'Trial ends':'Access until'} ${esc(expires)}</div>`:''}
 <div class="op-tools">${user.tier==='Free'||trial?upgradeButton('Pro'):''}
 ${user.tier!=='Business'?upgradeButton('Business'):''}
 ${user.status==='PAID'?'<a href="/#contact" target="_blank" rel="noopener">Request renewal</a>':''}
 <a href="/#pricing" target="_blank" rel="noopener">Compare plans <i data-ez-icon="arrow-up-right"></i></a></div></section>`;
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(!b)return;
 if(platform){if(b.hasAttribute('data-tour'))runGuide(true);return}
 if(!user?.access)return;
 if(b.hasAttribute('data-tour'))runGuide(true);
 if(b.hasAttribute('data-cash-history')){
   const dialog=retailDialog('Cash reconciliation history',loadingMarkup());
   api('/cash-review'+query({branch})).then(rows=>{
     if(!dialog.isConnected)return;
     R('form',dialog).innerHTML='<p>Latest 100 manual reconciliations. These entries do not change sales totals.</p>'+(rows.length?
       table(['Reviewed','Branch','Cashier','Ticket ID','Reported cash sale','Reason'],rows.map(x=>[esc(localDate(x.reviewed_at)),esc(x.branch),esc(x.cashier),esc(x.request_id),money(x.amount_cents),esc(x.note)])):empty('No manually reconciled tickets.'));
   }).catch(err=>R('form',dialog).textContent=err.message);
 }
 if(b.dataset.upgrade&&user.role==='OWNER'){
   const to=b.dataset.upgrade;
   retailDialog('Request Ezermate '+to,`<p>Send your business name and contact email to Ezermate for a quote. Your current plan stays active and no payment is taken.</p>
   <label>Stores, counters and setup needs (optional)<textarea name="note" maxlength="350"></textarea></label>`,
   async data=>{await api('/upgrade','POST',{to,note:data.note.trim()});toast('Your quote request is with Ezermate.')},'Send request');
 }
});
async function goalView(ticket){
 const title=page('Sales targets','Monthly progress · Philippine time');
 if(user.tier!=='Business'){
   content().innerHTML=title+lockedPanel('Business','Set a monthly target for each branch. See sales after refunds, how much is left and the daily sales needed to reach the goal.');
   return;
 }
 const rows=(await api('/goals')).filter(r=>!branch||branch===r.id);
 if(ticket!==version)return;
 if(!rows.length){content().innerHTML=title+empty('Create a branch to start tracking sales targets.');return}
 const [y,m,d]=rows[0].today.split('-').map(Number),days=new Date(Date.UTC(y,m,0)).getUTCDate()-d+1;
 const csv=[['Branch','Monthly target (PHP)','Net sales (PHP)','Still needed (PHP)','Daily pace needed (PHP)']];
 const cards=rows.map(r=>{
   const goal=+r.monthly_goal,net=+r.net,left=Math.max(0,goal-net),pace=Math.ceil(left/days),pct=goal?Math.max(0,100*net/goal):0;
   csv.push([r.name,goal?goal/100:'',net/100,goal?left/100:'',goal?pace/100:'']);
   return `<section class="card plan-block"><div class="section-line"><h2>${esc(r.name)}</h2>
    <span class="pill">${goal?(net>=goal?'Goal reached':Math.floor(pct)+'% reached'):'No target'}</span></div>
    <b>${money(net)} net sales${goal?' of '+money(goal):''}</b>
    ${goal?`<progress aria-label="Sales progress" value="${Math.min(100,pct)}" max="100"></progress>
    <p>${money(left)} remaining · <b>${money(pace)}</b> per day including today</p>`:''}
    ${user.role==='OWNER'?`<button data-goal="${r.id}">${goal?'Edit':'Set'} monthly target</button>`:''}</section>`;
 });
 content().innerHTML=title+`<div class="section-line"><p class="small muted">${esc(rows[0].today)} · ${days} calendar days left including today. Targets repeat monthly. Refunds count on the refund date.</p><button id="goal-download">Download CSV</button></div><div class="goal-grid">${cards.join('')}</div>`;
 R('#goal-download').onclick=()=>downloadRows(csv,'branch-targets-'+rows[0].today+'.csv');
 content().querySelectorAll('[data-goal]').forEach(b=>b.onclick=()=>{
   const r=rows.find(i=>i.id===b.dataset.goal);
   retailDialog(r.name,amountBox('goal','Monthly sales target (PHP)',+r.monthly_goal/100)+'<p>Enter zero to stop tracking this target.</p>',async data=>{
     await api('/goals','PATCH',{branch:r.id,goal:cents(data.goal)});await render();
   },'Save target');
 });
}

// Every release adds new stable lesson IDs here. Recognized lessons stay completed.
function guideLessons(){
 const all=[];
 const add=(id,page,focus,title,body,tab='')=>{
   if(platform||canView(page)===true)all.push({id,page,focus,title,body,tab});
 };
 if(platform){
   add('pipeline','dashboard','.next-steps h2','Follow up with stores','Open a count to see new inquiries, pending applications, trials ending soon or upcoming renewals. Review the owner before activating access.');
   add('quotes','dashboard','[data-action=publish-offer]','Manage public pricing','Website pricing controls the public Pro offer. Use Sales Inquiries for individual upgrade requests and private quotes. Neither changes existing subscriptions.');
   add('tiers','accounts','#admin-filter','Choose the right access','Open Manage for an approved account. Free has no fee. Trial unlocks Pro for 30 days by default. For paid access choose Ezermate Pro or Ezermate Business and set a future expiry.');
   add('assistant-release','dashboard','[data-admin-view=assistant]','Control Ezer AI','Under System, open Ezer AI. On hold blocks all requests. Local questions use only store records. Owner commands require a server key and separate activation. Switching modes invalidates unconfirmed drafts.');
   add('billing','payments','[data-action=new-payment]','Record verified payments','Confirm payment first, then save its method, reference and amount. Update the subscription expiry separately in Account Directory. Check System Logs to review changes.');
   return all;
 }
 if(isAdmin()){
   add('welcome','dashboard','#branch-select','Start with your workspace','Use the branch selector to switch between a location and the whole business. The setup checklist leads you through your first sale. Only cashiers take payments.');
   add('branch','branches','[name=name],.plan-block h2','Create your first branch','Enter the store name and address, then select Create branch. Select that branch before adjusting stock or assigning the register.');
   add('category-art','catalog','[data-library=new]','Build a visual menu','In Items → Categories, choose Add category. Name it, pick a color and choose an illustration or upload a PNG, JPEG or WebP. Save to show it on the register.','categories');
   add('item-art','catalog','[data-library=new]','Add an item','Choose a category, unique SKU and selling price. Add cost for profit reports. Check the suggested icon in Register preview or upload your own. Save the item as available for sale.','list');
   add('ingredient-stock','catalog','[data-library=ingredient]','Stock your ingredients','Enter the pack price and quantity for beans, milk or cups. Ingredients stay off the register. Receive stock in Inventory using kg, liters or pieces at each branch.','list');
   add('recipe-cost','catalog','[data-library=new]','Cost a drink or bundle','Choose Add item, then Inventory & costing → Recipe / bundle. Use existing stock or create an ingredient here. Enter grams, ml or pieces for one serving and check the profit. Save and add a variant for another size.','list');
   add('templates-v1','catalog','[data-library=template]','Start from a business template','In Categories, select Business templates and choose your trade. Apply just the categories or include one example. Set its costs, stock and price before making it available.','categories');
   add('copy-yield-v1','catalog','[data-library=new]','Price a recipe or copy it','Use Duplicate on a product to keep its recipe with a new SKU. Enter full batch quantities and the number of servings. Check servings in stock to see which ingredient limits each branch. A target margin suggests a price you can apply.','list');
   add('linked-options-v1','catalog','[data-library=new]','Track extras and substitutions','In Modifiers, expand Ingredient use for an option. Pick the stock and quantity to use. For a swap, select the original ingredient to remove. Attach the group to compatible items sold by piece.','modifier');
   add('options','catalog','[data-item-tab=modifier]','Offer choices and discounts','Create a modifier such as Milk with priced choices. Assign it when editing an item. Use Discounts for fixed or percentage offers, dates and access limits.','modifier');
   add('inventory','inventory','[data-stock-tab=overview]','Enter opening stock','Select a branch and use Balances to enter a positive quantity change and low stock threshold. Tracked items need stock before checkout. Leave services untracked.');
   if(user.tier!=='Free')add('receiving-v2','inventory','[data-stock-tab=orders]','Review delivery costs','In Orders, enter prices per stock unit. Confirming receipt updates stock-only ingredient costs across all branches. Uncheck the cost update to keep existing costs. Zero prices are ignored.');
   if(user.tier!=='Free')add('waste-v1','inventory','[data-stock-tab=work]','Record losses once','Use Stock work → Waste & spoilage. Choose a reason and enter a positive quantity to remove. Discard a specific batch in Inventory batches instead. Business Health includes both records.');
   if(user.tier!=='Free')add('purchases','inventory','[data-stock-tab=orders]','Receive stock in stages','In Orders, add a supplier and save a purchase order. Receive only what arrived. For transfers, dispatch from the source and record receipt at the destination.');
   add('team','users','[data-task=create-user]','Assign a cashier','Choose Add employee and enter their email, password and assigned branch. The owner can set discount and refund permissions.');
   add('settings','settings','[data-ops-tab=payments]','Prepare the counter','Choose payments and receipt text under Payments & receipts. In Features, enable only the tools you use. Save changes and refresh the register.');
 }
 if(user.pos)add('cashier-start','pos','.register-head h1','Welcome to your register','Check your name and assigned branch before taking orders. Your receipts are in Transactions. Open Account to check your permissions or sign out.');
 if(isAdmin())add('printer','account','#register-hardware h2','Test the printer and drawer','In Account, select your connection and 58 or 80 mm paper. Run a test print. Test the drawer only when connected to a compatible printer and you are authorized to open it.');
 if(user.pos){
   add('cashier-print','account','#register-hardware h2','Prepare your printer','Select the printer connection and paper size for this browser. Save and run a test print. Ask a manager for help with the cash drawer.');
   add('shift','shifts','[data-op=open],[data-op=close]','Count the opening float','Open a shift with the cash already in the drawer. Use Pay in and Pay out for other movements. After all pending sales sync, count cash and close the shift.');
   add('scan-art','pos','#product-search','Find the right item','Tap a category icon or search across all items. Scan a SKU and press Enter. Select variants and extras, then check quantities and available stock.');
   add('basket','pos','.ticket-head','Review the ticket','Tap a quantity to correct it. Add a customer before applying points.'+(user.preferences.held===false?'':' Use Hold to save a ticket and Held tickets to recall it.'));
   add('pay','pos','.pay-options','Confirm the payment','Check the total, select the payment type and enter cash tendered. For GCash or card, verify payment separately before entering the reference. Tap Checkout once and wait for confirmation.');
   add('cash-sync','pos','[data-queue-status]','If the internet drops','Keep this register open. For simple cash tickets choose Save pending cash. Check Pending cash before closing a shift. Reconnect to sync, then reprint from Transactions. Never charge twice.');
   add('returns','transactions','.pagehead h1','Find a receipt','Use Transactions to review or reprint a completed sale. '+(user.allow_returns?'Check the reason and returned stock before confirming a refund.':'Ask an authorized manager for refunds.'));
 }
 add('members','members','.pagehead h1','Recognize returning customers','Create a customer with a unique code or import a CSV using the template. Check their history before editing a record or offering loyalty rewards.');
 add('clock','clock','.pagehead h1','Record working hours','Clock in at the start of work and clock out at the end. Timecards track hours separately from drawer shifts. Starting a timecard requires Pro.');
 add('kitchen','kitchen','.pagehead h1','Follow kitchen orders','Check the branch and paid tickets. Move each order through preparation and completion as the kitchen works. Leave the page open to see updates.');
 if(user.tier!=='Free')add('reports','reports','[data-insight=export]','Review sales and margins','Choose dates and a sales breakdown. Check discounts and refunds, then select the columns you need and export a CSV. Dates use Philippine time.');
 if(isAdmin()){
   add('cash-audit','transactions','[data-cash-history]','Review cash conflicts','If a pending cash ticket fails to sync, help the cashier check Transactions before re-entering anything. Reconciliation history shows tickets that staff marked as settled separately.');
   add('csv','dashboard','#download-summary','Take a sales snapshot','Apply your date range and check the branch before downloading. Refresh updates the figures. Download sales CSV saves the current summary.');
   if(user.tier==='Business'&&user.role==='OWNER')add('goals','goals','[data-goal],.pagehead h1','Set a branch target','The owner enters a monthly sales goal per branch. Check remaining sales and the daily pace needed. Goals repeat each month until changed or set to zero.');
   if(user.role==='OWNER')add('plans','account','.plan-block h2','Compare your access','Free covers basic selling. Pro adds purchasing, timecards, integrations and detailed reports. Business adds branch sales targets. Owners can request a quote here without changing the subscription.');
 }
 if(['local','commands'].includes(user.assistant?.mode)){
   add('assistant-ask','account','#ezer-launch','Ask Ezer AI',user.role==='CASHIER'?'Ask “My sales yesterday” for your own net sales and order count at this branch. Questions use local records and never consume AI credits.':'Ask about sales or stock in your selected branch. Ask “Which branch has the lowest stock of Milk?” to compare locations. Questions use local records and never consume AI credits.');
   if(user.role==='OWNER'&&user.assistant.mode==='commands')add('assistant-create','account','#ezer-launch','Create items with a command','Only owners can choose Command. Give the category, item, price and cost or tracked ingredients. Each draft request uses one command credit. Check the preview and confirm within 10 minutes to save.');
 }
 add('lots-v1','lots','[data-growth=add]','Track expiration dates','Choose Add batch. Label units already on hand or receive a new delivery. Sales use the earliest expiry first. Discard expired units after checking the physical stock.');
 add('mail-v1','delivery','#gr-report','Schedule sales reports','Choose a period and delivery hour in Philippine time. Only the reviewed owner email receives reports. Select Off and save to stop delivery.');
 if(isAdmin()&&user.tier!=='Free')add('margin-health-v1','health','#price-watch h2','Catch a shrinking margin','Product profitability compares current costs with the last recipe save. Check cost increases and suggested prices, then review Items. The waste report totals losses for the selected branches.');
 add('health-v1','health','.gr-notes h2','Review Business Health','Check stock risks, upcoming expiry dates and changes in weekly sales. Follow each recommendation to the relevant page. These checks run locally, without AI charges.');
 if(user.tier==='Business'&&isAdmin()){
   add('performance-v1','health','#gr-staff h2','Check cashier differences','Compare this month’s sales, refunds and discounts. Flagged shifts have a difference between counted and expected cash. Open Shifts to investigate.');
   add('budget-v1','health','#gr-finance h2','Plan monthly expenses','Select one branch to review its budget. The owner can set the limit. Estimates project this month’s complete days through month end.');
   if(user.role==='OWNER')add('widgets-v1','dashboard','[data-growth=widgets]','Arrange your dashboard','Choose Customize dashboard to show, hide or reorder sections for this business. Restore defaults and save to undo changes.');
 }
 add('store-v1','store','#gr-store','Publish a pickup menu','Choose a permanent link name, products and pickup branches. Check Publish and save only when ready to share your public menu. Clear Publish to take it offline.');
 add('orders-v1','orders','.gr-orders','Manage pickup requests','Refresh to check new orders. Verify availability before accepting. Mark ready, then have the cashier load the order at pickup and collect payment. Only checkout deducts stock.');
 if(['local','commands'].includes(user.assistant?.mode)&&isAdmin())add('ask-health-v1','health','.gr-notes','Ask about store performance','Open Ezer AI and ask “Business health” or “Expiring stock”. These use your current branch selection and never use command credits.');
 add('help','help','[data-tour]','You’re ready','Return to Help to replay this walkthrough, read setup instructions or contact support. New lessons appear here automatically on your next sign-in. Finish to start using your workspace.');
 return all;
}

async function runGuide(replay=false){
 if(R('#walkthrough'))return;
 const key='ez-platform-guide-v1';
 let seen=user?.guide_steps||[];
 if(platform){try{seen=JSON.parse(localStorage.getItem(key)||'[]')}catch{seen=[]}}
 const lessons=guideLessons().filter(x=>replay||!seen.includes(x.id));
 if(!lessons.length)return;
 const initial=platform?adminView:view,oldTab=opsTab,oldStock=stockTab,oldList=libraryState;
 const dlg=document.createElement('dialog');
 dlg.id='walkthrough';dlg.setAttribute('aria-labelledby','lesson-title');dlg.setAttribute('aria-describedby','lesson-body');
 dlg.setAttribute('closedby','none');
 dlg.innerHTML=`<div id="spotlight"></div><section id="lesson">
   <div class="lesson-top"><span>${replay||!seen.length?'Getting started':'New in Ezermate'}</span><b id="lesson-step"></b></div>
   <progress aria-label="Guide progress" max="${lessons.length}"></progress>
   <div aria-live="polite"><h2 id="lesson-title"></h2><p id="lesson-body"></p></div>
   <footer><button type="button" data-back>Back</button><button type="button" class="primary" data-next>Next →</button></footer>
 </section>`;
 let i=0,busy=false;
 const box=R('#lesson',dlg),ring=R('#spotlight',dlg),next=R('[data-next]',dlg),back=R('[data-back]',dlg);
 document.body.append(dlg);
 document.documentElement.classList.add('guiding');root.inert=true;
 dlg.oncancel=e=>e.preventDefault();
 dlg.onkeydown=e=>{
   if(['Escape','PageUp','PageDown','Home','End','ArrowDown','ArrowUp'].includes(e.key))e.preventDefault();
   if(e.key==='Tab'){e.preventDefault();(document.activeElement===next&&!back.disabled?back:next).focus({preventScroll:true})}
   if(e.repeat&&['Enter',' '].includes(e.key))e.preventDefault();
 };
 for(const event of ['wheel','touchmove'])dlg.addEventListener(event,e=>e.preventDefault(),{passive:false});
 dlg.showModal();
 function place(){
   const el=R(lessons[i].focus,root)||R('.pagehead h1',root);
   const w=dlg.clientWidth,h=dlg.clientHeight,bh=box.offsetHeight;
   let y=(h-bh)/2;
   ring.hidden=true;
   if(el&&el.getClientRects().length){
     el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
     const b=el.getBoundingClientRect(),gap=20;
     if(b.top>=0&&b.bottom<=h&&b.width>0){
       const side=w>900&&b.left>box.offsetWidth+40;
       const right=w>900&&w-b.right>box.offsetWidth+40;
       const below=h-b.bottom>bh+gap+10,above=b.top>bh+gap+10;
       if(side||right||below||above){
         ring.hidden=false;
         Object.assign(ring.style,{left:(b.left-5)+'px',top:(b.top-5)+'px',width:(b.width+10)+'px',height:(b.height+10)+'px'});
         if(side||right){
           box.style.left=(side?b.left-box.offsetWidth-gap:b.right+gap)+'px';
           box.style.top=Math.max(10,Math.min(h-bh-10,(b.top+b.bottom-bh)/2))+'px';return;
         }
         y=below?b.bottom+gap:b.top-bh-gap;
       }
     }
   }
   box.style.left=(w-box.offsetWidth)/2+'px';box.style.top=Math.max(0,y)+'px';
 }
 const ro=new ResizeObserver(()=>{if(!busy)place()});ro.observe(dlg);ro.observe(box);
 async function draw(){
   busy=true;
   ring.hidden=true;
   const l=lessons[i];
   next.disabled=true;back.disabled=true;
   R('#lesson-step',dlg).textContent=(i+1)+' / '+lessons.length;
   R('progress',dlg).value=i+1;
   next.textContent=i===lessons.length-1?'Finish':'Next →';
   R('#lesson-title',dlg).textContent=l.title;R('#lesson-body',dlg).textContent=l.body;
   dlg.setAttribute('aria-busy','true');
   if(platform){adminView=l.page;platformView()}
   else{
     view=l.page;opsTab='';stockTab='overview';libraryState={...newList(),tab:l.tab||'list'};
     shell();
     if(view==='catalog'){version++;catalogView()}else await render();
   }
   await new Promise(requestAnimationFrame);
   place();dlg.removeAttribute('aria-busy');next.disabled=false;back.disabled=i===0;next.focus({preventScroll:true});busy=false;
 }
 async function finish(){
   busy=true;ring.hidden=true;next.disabled=back.disabled=true;
   const ids=[...new Set([...seen,...lessons.map(l=>l.id)])];
   if(platform){try{localStorage.setItem(key,JSON.stringify(ids))}catch{}adminView=initial;platformView()}
   else{
     if(!replay){
       try{await api('/guide','POST',{lessons:lessons.map(l=>l.id)});user.guide_steps=ids}
       catch{toast('Progress could not sync. The guide may repeat next time.')}
     }
     view=initial;opsTab=oldTab;stockTab=oldStock;libraryState=oldList;shell();await render();
   }
   ro.disconnect();dlg.close();dlg.remove();root.inert=false;document.documentElement.classList.remove('guiding');window.scrollTo(0,0);if(!platform&&user?.pos)resumeQueue();
 }
 back.onclick=()=>{if(!busy&&i>0){i--;draw()}};
 next.onclick=()=>{if(busy)return;if(i===lessons.length-1)return finish();i++;draw()};
 await draw();
}

// Pending cash is local to this browser, employee, workspace and branch.
// No payment reference, customer identity, credentials or discount note is stored.
const queuePrefix=()=>`ez.pending.${user.workspace_id}.${user.id}.${user.branch_id}.`;
function pendingCash(){
 if(!user?.pos)return [];
 try{
   const prefix=queuePrefix();
   return Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(k=>JSON.parse(localStorage.getItem(k)))
    .filter(r=>r?.sale?.queuedBy===user.id&&r.sale.branch===user.branch_id).sort((a,b)=>a.when-b.when);
 }catch{return []}
}
let syncing=false;
function cashReservations(){
 const reserved=new Map();
 for(const row of pendingCash()){
   for(const i of row.sale.items){
     const p=productBy(i.product);
     for(const part of p?(stockParts(p,i)||[]):[]){
       reserved.set(part.product,(reserved.get(part.product)||0)+Math.round(i.qty*part.qty*1000));
     }
   }
 }
 return reserved;
}
function paintQueue(){
 if(!user?.pos||view!=='pos')return;
 const btn=R('.register-head [data-queue-status]'),note=R('#connection-note');
 if(!btn||!note)return;
 const rows=pendingCash(),n=rows.length;
 R('[data-queue-label]',btn).textContent=syncing?'Syncing…':'Pending cash · '+n;
 note.hidden=navigator.onLine&&!n;
 note.className=note.hidden?'':'queue-alert';
 note.textContent=(navigator.onLine?'':'Offline · Keep this register open. ')+(n?money(rows.reduce((s,r)=>s+r.sale.expected,0))+' pending on this browser. '+(rows.some(r=>r.error)?'Review conflicts before closing.':'Sync before closing your shift.'):'Only simple cash tickets can be saved locally.');
}
function queueable(s){
 return s.payment==='CASH'&&!s.pickup&&!s.member&&!s.held&&!s.deal&&!s.discount&&!s.redeem&&!user.preferences.kitchen;
}
async function submitSale(sale){
 if(navigator.onLine){
   try{return await api('/checkout','POST',sale)}
   catch(e){
     if(e.status&&e.status<500)throw e;
     if(!queueable(sale))throw Error('No confirmation. Check Transactions before retrying this ticket. Do not collect payment twice.');
   }
 }
 if(!queueable(sale))throw Error('Reconnect for digital payments, kitchen orders, held tickets, discounts or loyalty.');
 if(!navigator.onLine&&user.expires_at&&Date.parse(user.expires_at)<=Date.now())throw Error('Reconnect to check your subscription before taking cash.');
 const cashier=user;
 const summary=sale.items.map(i=>i.qty+' × '+productBy(i.product).name).join(', ');
 const payload={...sale,reference:undefined,reason:undefined,queuedBy:user.id,originalShift:currentShift?.id||null};
 retailDialog('Save pending cash?',`<p>${esc(summary)}</p><h2>${money(sale.expected)} due · ${money(sale.tender-sale.expected)} change</h2>
 <p>The server has not confirmed this ticket. Save it on this browser only if you collected cash. It will retry with the same ticket ID on reconnect. Receipts, stock and reports update after confirmation, at sync time. Stock and price changes can require review.</p>
 <p>Keep this browser open. Do not clear its storage or enter the sale again.</p>
 <label class="check"><input type="checkbox" required> Cash received</label>`,async()=>{
   if(cashier!==user||requestId!==sale.request)throw Error('Review the original register ticket.');
   if(shortage(cart))throw Error('Review available stock before taking cash.');
   const key=queuePrefix()+sale.request;
   try{localStorage.setItem(key,JSON.stringify({when:Date.now(),sale:payload,summary}))}
   catch{throw Error('Storage unavailable. Keep this ticket and reconnect before proceeding.')}
   resetTicket();renderPos();toast('Pending cash saved on this browser.');
   if(navigator.onLine)resumeQueue();
 },'Save pending cash');
 return null;
}
function showQueue(){
 const rows=pendingCash();
 const d=retailDialog('Pending cash',`<p>These tickets are local to your register. Keep the browser open. Sign back in as the same cashier after a restart. Reprint confirmed sales from Transactions.</p>
 ${rows.map(r=>`<div class="queue-row"><b>${money(r.sale.expected)} · ${esc(localDate(r.when))}</b>
 <small>${esc(r.sale.request)} · Cash ${money(r.sale.tender)} · Change ${money(r.sale.tender-r.sale.expected)}</small>
 <p>${esc(r.summary)}</p>${r.error?`<p class="op-error">${esc(r.error)}</p><button type="button" data-review-cash="${esc(r.sale.request)}">Reconcile ticket</button>`:''}</div>`).join('')||'<p>No pending cash on this register.</p>'}
 ${rows.length?'<button type="button" class="primary" data-sync>Sync now</button>':''}`);
 const sync=R('[data-sync]',d);
 if(sync)sync.onclick=async()=>{sync.disabled=true;await resumeQueue(true);if(d.isConnected)showQueue()};
 d.querySelectorAll('[data-review-cash]').forEach(btn=>btn.onclick=()=>{
   const row=rows.find(r=>r.sale.request===btn.dataset.reviewCash);
   const key=queuePrefix()+row.sale.request;
   retailDialog('Reconcile '+money(row.sale.expected),`<p>${esc(row.summary)}</p><p>Check Transactions with your manager first. If the cash is accounted for separately, record the reason and receipt number. This permanently stops retries for this ID. It does not record a sale or change stock.</p>
   <label>Reason and receipt reference<input name="reason" maxlength="250" required></label>
   <label class="check"><input type="checkbox" required> I reconciled the cash and stock with my manager</label>`,async data=>{
     const result=await api('/cash-review','POST',{request:row.sale.request,queuedBy:row.sale.queuedBy,branch:row.sale.branch,confirmed:true,note:data.reason,amount:row.sale.expected});
     localStorage.removeItem(key);paintQueue();toast(result.id?'Already synced. See Transactions.':'Reconciliation recorded. No new sale created.');
   },'Confirm reconciliation');
 });
}
async function resumeQueue(manual=false){
 if(syncing||!user?.pos||!navigator.onLine||R('#walkthrough'))return;
 const rows=pendingCash().filter(r=>manual||!r.error);
 if(!rows.length)return;
 const signed=user,prefix=queuePrefix();let count=0;
 syncing=true;paintQueue();
 try{
   for(const row of rows){
     const key=prefix+row.sale.request;
     if(user!==signed||!localStorage.getItem(key))continue;
     try{
       const result=await api('/checkout','POST',row.sale);
       if(result.id){localStorage.removeItem(key);count++}
     }catch(err){
       if(!err.status||err.status>=500||err.status===401)break;
       if(localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({...row,error:err.message}));
     }
   }
   if(count&&user===signed){
     const fresh=await api('/catalog'+query({branch}));
     if(user!==signed)return;
     cat=fresh;
     if(view==='pos'&&!cart.size&&!submitting&&!R('dialog[open]'))renderPos();
     if(['shifts','transactions'].includes(view)&&!R('dialog[open]'))await render();
     toast(count+' cash ticket(s) confirmed. Receipts are in Transactions.');
   }else if(manual)toast('Check the connection and review any errors.');
 }catch{toast('Refresh and check Pending cash before closing the shift.')}
 finally{syncing=false;paintQueue()}
}
document.addEventListener('click',e=>{if(e.target.closest('[data-queue-status]'))showQueue()});
window.addEventListener('offline',paintQueue);
window.addEventListener('online',()=>{paintQueue();resumeQueue()});
window.addEventListener('storage',paintQueue);
setInterval(()=>{if(!platform&&user?.pos&&navigator.onLine&&!document.hidden)resumeQueue()},30000);
