'use strict';
// Signed-in register and back office. All mutations are validated again by the POS API.
const R = (selector,scope=document)=>scope.querySelector(selector);

const productBy=id=>cat.products.find(p=>p.id===id);
const memberBox=()=>'<label>Member code<input required name="code" maxlength="48" autocomplete="off" placeholder="e.g. CEBU-001"></label>';
const amountBox=(name,label,value='',min=0)=>`<label>${label}<input type="number" min="${min}" step=".01" name="${name}" value="${value}" required inputmode="decimal"></label>`;
const memoBox=(label,required=true)=>`<label>${label}<input name="note" maxlength="200" ${required?'required':''}></label>`;
const opButton=(action,title,extra='')=>`<button type="button" data-op="${action}" ${extra}>${title}</button>`;
const cell=(label,value,note='')=>`<div class="card stat"><small>${label}</small><b>${esc(value)}</b><p class="small muted">${esc(note)}</p></div>`;
const opIcon=name=>`<i data-retail-icon="${name}"></i>`;
function drawIcons(){
 if(!R("i[data-retail-icon]"))return;
 window.lucide?.createIcons({nameAttr:'data-retail-icon',attrs:{'aria-hidden':'true',class:'retail-icon','stroke-width':1.8}});
}
function retailDialog(title,body,action,saveLabel='Save'){
 document.getElementById('retail-dialog')?.remove();
 const d=document.createElement('dialog');
 d.id='retail-dialog';
 d.className='admin-dialog';
 d.setAttribute('aria-labelledby','op-title');
 d.innerHTML=`<div class="pagehead"><h2 id="op-title">${esc(title)}</h2><button type="button" aria-label="Close" data-dismiss>×</button></div>
 <form>${body}<div role="alert" class="op-error"></div>${action?`<div class="form-actions"><button type="button" data-dismiss>Cancel</button><button class="primary">${saveLabel}</button></div>`:''}</form>`;
 document.body.append(d);
 d.querySelectorAll('[data-dismiss]').forEach(btn=>btn.onclick=()=>d.close());
 d.onclose=()=>d.remove();
 const form=R('form',d);
 form.onsubmit=async e=>{
   e.preventDefault();
   if(!action||form.working)return;
   form.working=true;
   const buttons=[...form.querySelectorAll('button')];
   buttons.forEach(btn=>btn.disabled=true);
   try{
     await action(fields(form),form);
     if(d.isConnected)d.close();
   }catch(error){R('[role=alert]',d).textContent=error.message}
   finally{form.working=false;buttons.forEach(btn=>btn.disabled=false)}
 };
 drawIcons();
 d.showModal();
 return d;
}
function blankTicket(){
 return {member:null,redeem:0,discount:0,reason:'',held:null,label:'',payment:'CASH',ref:'',tender:null};
}
let ticketState=blankTicket(),currentShift=null,reportTab='items',memberList=[],ledger=[],branchStock=[],team=[],shiftRows=[];
function resetTicket(){
 cart.clear();requestId=null;ticketState=blankTicket();
}
function clearRetail(){
 ticketObserver?.disconnect();activeReport=null;
 resetTicket();currentShift=null;memberList=[];ledger=[];branchStock=[];team=[];shiftRows=[];
 filter=search='';reportTab='items';libraryState=newList();resetInsights();version++;
}
function lineKey(i){
 return [i.product,i.price??'',...(i.choices||[]).map(c=>c.id+':'+c.revision+':'+c.index)].join('_');
}
function cartItem(key,qty){
 const [product,price,...opts]=key.split('_');
 return {product,qty,...(price?{price:Number(price)}:{}),choices:opts.map(v=>{const [id,revision,index]=v.split(':');return {id,revision:+revision,index:+index}})};
}
const rowsOfCart=()=>[...cart].map(([k,n])=>cartItem(k,n));
function priced(i){
 const p=productBy(i.product),mods=[],groups=rulesFor(p);
 let invalid=!p?.active||p.details.ingredient||(p?.details.variable&&!i.price);
 for(const c of i.choices){
   const group=groups.find(x=>x.id===c.id&&x.revision===c.revision),opt=group?.settings.options[c.index];
   if(!opt)invalid=true;else mods.push({...opt,group:group.name});
 }
 if(groups.some(g=>g.settings.required&&!i.choices.some(x=>x.id===g.id)))invalid=true;
 const unitPrice=Number(p?.details.variable?i.price||0:p?.price_cents||0)+mods.reduce((sum,o)=>sum+o.price,0);
 return {invalid,p,mods,unitPrice,amount:Math.round(unitPrice*Math.round(i.qty*1000)/1000)};
}
function stockParts(p,i){
 const uses=priced({...i,choices:i.choices||[]}).mods.map(o=>o.use).filter(Boolean);
 const parts=new Map((p.details.recipe||[]).map(o=>[o.product,o.qty]));
 for(const u of uses)if(u.replace&&!parts.delete(u.replace))return null;
 for(const u of uses)parts.set(u.product,(parts.get(u.product)||0)+u.qty);
 const result=Array.from(parts,([product,qty])=>({product,qty}));
 if(p.track_stock)result.push({product:p.id,qty:1});
 return result;
}
function shortage(entries){
 const demand=cashReservations();
 for(const [key,n] of entries){
   const p=productBy(key.split('_')[0]);
   if(!p?.active)return true;
   const parts=stockParts(p,cartItem(key,n));
   if(!parts)return true;
   for(const part of parts){
     const component=productBy(part.product),qty=(demand.get(part.product)||0)+Math.round(n*part.qty*1000);
     if(!component?.active||qty>Math.round(component.stock*1000))return true;
     demand.set(part.product,qty);
   }
 }
 return false;
}
function totals(){
 const gross=rowsOfCart().reduce((n,i)=>n+priced(i).amount,0),offer=ticketState.deal?.settings;
 const discount=offer?.type==='fixed'?Math.min(gross,offer.value):Math.round(gross*(offer?.value??ticketState.discount)/100);
 const redeemed=Math.min(ticketState.redeem,Math.floor((gross-discount)/100));
 return {gross,discount,redeemed,total:gross-discount-redeemed*100};
}
function commitEdit(){
 requestId=null;ticketState.tender=null;ticketState.redeem=totals().redeemed;
 renderPos();
}
function addLines(items){
 const next=new Map(cart);
 for(const item of items){
   const key=lineKey(item),n=Number(((next.get(key)||0)+item.qty).toFixed(3));
   if(n>9999||priced(item).invalid)throw Error('Review item quantity and options.');
   next.set(key,n);
 }
 if(next.size>100||shortage(next))throw Error('Check stock or the 100-line ticket limit.');
 cart=next;commitEdit();
}
function increment(key,by){
 const next=new Map(cart),q=Number((next.get(key)+by).toFixed(3));
 if(q>0)next.set(key,q);else next.delete(key);
 if(by>0&&(q>9999||shortage(next)))throw Error('Unavailable quantity');
 cart=next;commitEdit();
}
function noStock(p){
 if(p.details.ingredient)return false;
 if(p.details.recipe?.length){
   const trial=new Map(cart);trial.set(p.id+'_',(trial.get(p.id+'_')||0)+1);
   if(!shortage(trial))return false;
   // An out-of-stock base recipe may still be made with a substitution.
   return !rulesFor(p).some(g=>g.settings.options.some((o,index)=>{
     if(!o.use?.replace)return false;
     const key=lineKey({product:p.id,choices:[{id:g.id,revision:g.revision,index}]});
     const swap=new Map(cart);swap.set(key,(swap.get(key)||0)+1);
     return !shortage(swap);
   }));
 }
 return p.track_stock&&Number(p.stock)<=qtyFor(p.id);
}
const qtyFor=id=>Number([...cart].reduce((sum,[key,n])=>key.startsWith(id+'_')?sum+n:sum,0).toFixed(3));
const sellPrice=p=>p.details.variable?'Price at sale':money(p.price_cents)+(p.details.unit&&p.details.unit!=='each'?' / '+p.details.unit:'');
function selectItem(key,exact=false,weight=""){
 const p=productBy(key);if(!p?.active||p.details.ingredient)return;
 const variants=exact||!p.variant_group?[p]:cat.products.filter(a=>a.active&&!a.details.ingredient&&a.variant_group===p.variant_group&&a.category_id===p.category_id);
 const extrasOf=a=>(a.extras||[]).map(productBy).filter(x=>x?.active&&!x.details.ingredient&&!x.details.variable&&!rulesFor(x).length&&(x.details.unit||'each')==='each');
 if(variants.length===1&&!extrasOf(p).length&&!p.details.variable&&!rulesFor(p).length&&(p.details.unit||'each')==='each'&&!p.details.description)return addLines([{product:key,qty:1,choices:[]}]);
 const choices=variants.map(a=>`<label class="pick"><input type="radio" name="sku" value="${a.id}" ${noStock(a)?'disabled':''} required>
 <span>${esc(a.name)}<small>${esc(a.sku)} · ${a.track_stock?Number(a.stock)+' available':a.details.recipe?.length?'Made to order':'Untracked'}</small></span><b>${sellPrice(a)}</b></label>`).join('');
 const selected=f=>{
   const b=fields(f);
   return {product:b.sku,qty:Number(b.measure||1),...(b.price?{price:cents(b.price)}:{}),choices:[...f.querySelectorAll('[data-option]:checked')].map(el=>({id:el.dataset.option,revision:+el.dataset.revision,index:+el.value}))};
 };
 const dlg=retailDialog(p.variant_group||p.name,choices+'<div id="pick-more"></div><div class="bill-row">Line total <strong id="line-preview"></strong></div>',(b,f)=>{
   const item=selected(f);
   if(priced(item).invalid)throw Error('Select required options');
   addLines([item,...new FormData(f).getAll('extra').map(product=>({product,qty:1,choices:[]}))]);
 },'Add to ticket');
 const f=R('form',dlg);
 function update(){
   const item=selected(f);
   const trial=new Map(cart),key=lineKey(item);
   trial.set(key,(trial.get(key)||0)+item.qty);
   const linked=rulesFor(productBy(item.product)).some(g=>g.settings.options.some(o=>o.use));
   if(linked){
     const unavailable=shortage(trial);
     R('.op-error',dlg).textContent=unavailable?'This combination is unavailable. Check the quantity or select another option.':'';
     R('.primary',dlg).disabled=unavailable;
   }else{R('.primary',dlg).disabled=false;R('.op-error',dlg).textContent=''}
   R('#line-preview').textContent=money(priced(item).amount+new FormData(f).getAll('extra').reduce((s,id)=>s+Number(productBy(id).price_cents),0));
 }
 function options(){
   const current=productBy(fields(f).sku);if(!current)return;
   const d=current.details,extras=extrasOf(current);
   R('#pick-more').innerHTML=(d.description?'<p>'+esc(d.description)+'</p>':'')+
    (d.variable?cashBox('price','Unit price (PHP)','','required'):'')+
    ((d.unit||'each')!=='each'?box('measure','Quantity in '+d.unit,weight,'number','required min=".001" max="9999" step=".001"'):'')+
    rulesFor(current).map(g=>`<h3>${esc(g.name)} · ${g.settings.required?'Required':'Optional'}</h3>`+
    (!g.settings.multiple&&!g.settings.required?`<label class="pick"><input type="radio" name="${g.id}" checked>None</label>`:'')+
    g.settings.options.map((o,k)=>`<label class="pick"><input type="${g.settings.multiple?'checkbox':'radio'}" name="${g.id}" data-option="${g.id}" data-revision="${g.revision}" value="${k}"><span>${esc(o.name)}</span><b>${o.price?'+'+money(o.price):'Free'}</b></label>`).join('')).join('')+
    (extras.length?'<h3>Add-ons · one each</h3>'+extras.map(a=>`<label class="pick"><input type="checkbox" name="extra" value="${a.id}" ${noStock(a)?'disabled':''}><span>${esc(a.name)}</span><b>+${money(a.price_cents)}</b></label>`).join(''):'');
   update();
 }
 const radio=R('[name=sku]:enabled',dlg);if(radio)radio.checked=true;
 options();dlg.oninput=e=>e.target.name==='sku'?options():update();
}

function tileList(){
 const entries=new Map();
 const term=search.trim().toLowerCase();
 for(const p of cat.products){
   if(!p.active||p.details.ingredient)continue;
   if(term?![p.sku,p.name,p.variant_group,p.details.barcode].some(v=>v?.toLowerCase().includes(term)):filter&&filter!==p.category_id)continue;
   const key=p.variant_group?p.category_id+':'+p.variant_group:p.id;
   if(!entries.has(key))entries.set(key,[]);
   entries.get(key).push(p);
 }
 return [...entries.values()].map(list=>{
   const p=list[0],qty=+list.reduce((s,a)=>s+qtyFor(a.id),0).toFixed(3);
   const category=cat.categories.find(a=>a.id===p.category_id);
   const disabled=list.every(noStock);
   const price=Math.min(...list.map(a=>Number(a.price_cents)));
   const stock=disabled?'Unavailable':user.preferences.low&&list.some(x=>x.track_stock&&+x.stock<=+x.low_threshold)?'Low stock · '+Number(p.stock):list.length>1?list.length+' variants':p.track_stock?Number(p.stock)+(p.details.unit&&p.details.unit!=='each'?' '+p.details.unit:'')+' in stock':p.details.recipe?.length?'Recipe':'Stock not tracked';
   return `<button class="tile merch" aria-pressed="${qty>0}" data-choose="${p.id}" style="--item:${esc(p.color)}" ${disabled?'disabled':''}>
     <span class="item-group">${esc(category?.name)}${qty?`<strong>${qty}</strong>`:''}</span>
     ${thumb(p.details,p.color)}<b title="${esc(p.details.description)}">${esc(list.length>1?p.variant_group:p.name)}</b>
     <span class="item-price">${list.length>1?list.some(a=>a.details.variable)?'View prices':'From '+money(price):sellPrice(p)}</span>
     <small>${esc(stock)}${p.extras?.length||rulesFor(p).length?' · Options':''}</small></button>`;
 }).join('')||empty('No matching items. Search by name or scan an exact SKU.');
}
let ticketObserver=null;
function renderPos(){
 ticketObserver?.disconnect();
 const {gross,total,discount,redeemed}=totals(),state=ticketState;
 const prefs=user.preferences,methods=prefs.payments||['CASH','GCASH','CARD','OTHER'];
 if(!methods.includes(state.payment))state.payment=methods[0];
 syncMirror();
 const qty=cart.size,cash=state.payment==='CASH';
 const invalid=shortage(cart)||rowsOfCart().some(i=>priced(i).invalid);
 const productRows=rowsOfCart().map(i=>{
   const {p,mods,unitPrice,amount}=priced(i),product=lineKey(i),qty=i.qty;
   return `<div class="cart-line"><div><strong>${esc(p?.name||'Unavailable item')}</strong>
   <small>${mods.map(m=>esc(m.name)).join(' · ')}</small>
   <p class="muted small">${money(unitPrice)} × ${qty} ${p?.details.unit&&p.details.unit!=='each'?p.details.unit:''} · <b>${money(amount)}</b></p></div>
   <div class="qty"><button data-minus="${product}" aria-label="Decrease quantity">−</button>
   <button data-op="qty" data-id="${product}" aria-label="Set quantity">${qty}</button>
   <button data-add="${product}" aria-label="Increase quantity" ${!p||noStock(p)?'disabled':''}>+</button></div></div>`;
 }).join('');
 const tender=state.tender??(total/100).toFixed(2);
 const oldScroll=R('.ticket-items')?.scrollTop||0;
 content().innerHTML=`<div class="register-head"><div><h1>Point of Sale</h1><button class="shift-link" ${prefs.shifts===false?"hidden":""} data-view="shifts">${currentShift?'● Shift open':'Open shift'} →</button></div>
 <div class="op-tools">${canView('orders')?go('orders','Online orders'):''}<button type="button" data-queue-status>${opIcon('cloud-upload')}<span data-queue-label>Pending cash</span></button>${prefs.display?task('mirror','Customer display'):''}${prefs.held===false?'':opButton('recall',opIcon('folders')+' Held tickets')}
 <button data-view="account" data-action="printer-settings">Printer settings</button></div></div>
 <div id="connection-note" hidden></div>
 <div class="register-layout">
 <section class="shop"><input type="search" id="product-search" aria-label="Search products or scan SKU" placeholder="Find an item or scan a SKU" value="${esc(search)}" autocomplete="off">
 <div class="categories">${[{id:'',name:'All items'},...cat.categories.filter(c=>cat.products.some(p=>p.active&&!p.details.ingredient&&p.category_id===c.id))].map(c=>`<button data-category="${c.id}" class="${filter===c.id?'active':''}">${c.photo?thumb(c,c.color):""}${esc(c.name)}</button>`).join('')}</div>
 ${prefs.warn&&cat.products.some(noStock)?'<details><summary>Unavailable items · '+cat.products.filter(noStock).length+'</summary>'+cat.products.filter(noStock).map(x=>esc(x.name)).join(', ')+'</details>':''}
 <div id="merch" class="tiles">${tileList()}</div></section>
 <section class="card register-ticket" id="current-ticket">
 <div class="ticket-head"><h2>${esc(state.label||'Current ticket')} <small>· ${qty}</small></h2>
 <div>${prefs.held===false||state.pickup?'':opButton('hold','Hold',cart.size?'':'disabled')} ${opButton('clear','Clear')}</div></div>
 <div class="ticket-tools">${opButton('attach',opIcon('user-round-plus')+' '+(state.member?esc(state.member.name)+' · '+state.member.points+' pts':'Add customer'))}
 ${user.discount_limit?opButton('discount',state.deal?esc(state.deal.name):state.discount?state.discount+'% off':'Discount'):''}</div>
 <div class="ticket-items">${productRows||empty('Tap an item or scan its SKU to start a sale.')}</div>
 ${invalid?'<p role="alert" class="op-error">Check stock or remove unavailable items.</p>':''}
 ${discount||redeemed?`<div class="bill-row">Subtotal <span>${money(gross)}</span></div>
 <div class="bill-row">Discounts & rewards <span>−${money(discount+redeemed*100)}</span></div>`:''}
 <div class="bill-row due">Total due <strong id="bill-total">${money(total)}</strong></div>
 <form data-form="checkout">${prefs.dining?'<label>Dining option<select name="dining">'+optionList({"Dine in":"Dine in",Takeout:"Takeout",Delivery:"Delivery"},state.dining)+'</select></label>':''}
 <label class="method-label">Payment method<select id="payment" name="payment">${methods.map(v=>`<option ${state.payment===v?'selected':''}>${v}</option>`).join('')}</select></label>
 <div class="pay-options">${methods.map(v=>opButton('pay',({CASH:'Cash',GCASH:'GCash',CARD:'Card',OTHER:'Other'})[v],`data-method="${v}" aria-pressed="${state.payment===v}"`)).join('')}</div>
 <label id="tender-field" ${cash?'':'hidden'}>Cash tendered (PHP)<input name="tender" type="number" inputmode="decimal" step=".01" value="${esc(tender)}" min="${(total/100).toFixed(2)}" ${cash?'required':'disabled'}></label>
 <div id="cash-tools" ${cash?'':'hidden'}><div class="quick-cash">${[...new Set([total,...[10000,20000,50000,100000].filter(n=>n>total)])].map((n,i)=>opButton('cash',i?'₱'+n/100:'Exact',`data-cents="${n}"`)).join('')}</div>
 <div class="bill-row">Change <strong id="change">${money(Math.max(0,cents(tender)-total))}</strong></div></div>
 <label id="reference-field" ${cash?'hidden':''}>Payment reference<input name="reference" maxlength="120" value="${esc(state.ref)}" ${cash?'':'required'}></label>
 <button class="primary charge" ${!cart.size||invalid?'disabled':''}>Checkout · ${money(total)}</button></form>
 </section></div>
 ${qty?opButton('jump','View ticket · '+qty+' &nbsp; '+money(total),'class="primary ticket-jump"'):''}`;
 paintQueue();
 R('.ticket-items').scrollTop=oldScroll;
 const jump=R('.ticket-jump');
 if(jump&&window.IntersectionObserver){
   ticketObserver=new IntersectionObserver(([entry])=>{
     const visible=entry.isIntersecting||entry.boundingClientRect.top<0;
     jump.classList.toggle('viewing-ticket',visible);
     jump.innerHTML=visible?'↑ Back to items':'View ticket · '+qty+' &nbsp; '+money(total);
   },{rootMargin:'0px 0px -95px 0px'});
   ticketObserver.observe(R('.ticket-head'));
 }
 drawIcons();
}
function setPay(method){
 ticketState.payment=method;requestId=null;
 R('#payment').value=method;
 const cash=method==='CASH';
 R('#tender-field').hidden=R('#cash-tools').hidden=!cash;
 R('[name=tender]').required=cash;
 R('[name=tender]').disabled=!cash;
 R('#reference-field').hidden=cash;
 R('[name=reference]').required=!cash;
 document.querySelectorAll('[data-method]').forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.method===method));
}
function discountDialog(){
 const offers=productRules('discount').filter(r=>r.active),gross=totals().gross;
 const allowed=d=>(!d.restricted||user.restricted)&&gross>=d.minimum&&(!d.start||d.start<=day())&&(!d.end||d.end>=day())&&(d.type==='fixed'?d.value*100<=gross*user.discount_limit:d.value<=user.discount_limit);
 const dlg=retailDialog('Ticket discount',`<label>Offer<select name="offer"><option value="">Manual or none</option>${offers.map(r=>{
   const d=r.settings;
   return `<option value="${r.id}" ${r.id===ticketState.deal?.id?'selected':''} ${allowed(d)?'':'disabled'}>${esc(r.name)} · ${d.value===null?'Enter at sale':d.type==='fixed'?money(d.value):d.value+'%'}${d.minimum?' · min '+money(d.minimum):''}${allowed(d)?'':' · unavailable'}</option>`;
 }).join('')}</select></label><div id="open-discount"></div><div id="custom-discount">
 <label>Percentage · limit ${user.discount_limit}%<input type="number" name="percent" min="0" max="${user.discount_limit}" value="${ticketState.discount}" required></label>
 <label>Reason<input name="reason" maxlength="200" value="${esc(ticketState.reason)}"></label></div><p class="small muted">Offers depend on the date, ticket value and your discount limit.</p>`,b=>{
   if(!b.offer&&Number(b.percent)&&!b.reason.trim())throw Error('Enter the reason for this discount');
   const chosen=offers.find(r=>r.id===b.offer);
   if(chosen?.settings.value===null){
    const fixed=chosen.settings.type==='fixed',value=fixed?cents(b.open):+b.open;
    if(!value||value>(fixed?gross*user.discount_limit/100:user.discount_limit))throw Error('Amount exceeds your ticket limit');
    ticketState.deal={...chosen,settings:{...chosen.settings,value}};
   }else ticketState.deal=chosen;ticketState.discount=b.offer?0:Number(b.percent);ticketState.reason=b.offer?'':b.reason;commitEdit();
 },'Apply discount');
 const select=R('[name=offer]',dlg);
 const toggle=()=>{
   const d=offers.find(x=>x.id===select.value)?.settings;
   R('#custom-discount').hidden=!!select.value;
   R('#open-discount').innerHTML=d?.value===null?box('open',d.type==='fixed'?'Amount (₱)':'Percentage','','number',d.type==='fixed'?'required step=".01" min=".01"':'required step="1" min="1"'):'';
 };
 select.onchange=toggle;toggle();
}
function memberFields(m={}){
 return `<label>Name<input name="name" value="${esc(m.name)}" required maxlength="120"></label>
 <label>Member code<input name="code" value="${esc(m.code)}" required maxlength="48" placeholder="e.g. CEBU-001"></label>
 ${customerFields(m)}`;
}
function editMember(m){
 retailDialog(m?'Edit customer':'New customer',memberFields(m),async b=>{
   const result=await api('/members',m?'PATCH':'POST',{...b,id:m?.id});
   if(view==='pos'){ticketState.member=result;ticketState.redeem=0;commitEdit()}
   else await render();
 });
}
function attachMember(){
 const m=ticketState.member,max=m?Math.min(Math.max(0,Number(m.points)),Math.floor((totals().gross-totals().discount)/100)):0;
 if(!m){
   const d=retailDialog('Add customer',memberBox()+opButton('new-member','Create customer'),async b=>{
     ticketState.member=await api('/members'+query({code:b.code}));commitEdit();
   },'Find & attach');
   return;
 }
 retailDialog(m.name,`<p>${esc(m.code)} · ${m.points} points</p>
 ${user.points_rate?`<label>Redeem points · ₱1 each, up to ${max}<input type="number" name="points" min="0" max="${max}" value="${ticketState.redeem}"></label>`:'<p>Rewards are disabled.</p>'}
 ${opButton('detach','Remove from ticket')}`,b=>{ticketState.redeem=Number(b.points||0);commitEdit()},'Update ticket');
}
async function heldTickets(){
 const token=version,items=await api('/held');
 if(token!==version)return;
 const d=retailDialog('Held tickets',items.map(a=>`<div class="held-line"><div><b>${esc(a.label)}</b><p class="small muted">${esc(localDate(a.created_at))} · ${a.items.length} products</p></div>
 ${opButton('resume','Resume','data-id="'+a.id+'"')} ${opButton('discard','Discard','data-id="'+a.id+'"')}</div>`).join('')||empty('No tickets on hold.'));
 d.tickets=items;
}
function holdTicket(){
 const request=ticketState.held||crypto.randomUUID();
 retailDialog('Hold ticket',`<label>Ticket name<input name="label" required maxlength="80" placeholder="Table or pickup number" value="${esc(ticketState.label)}"></label>
 <p class="small muted">Saves items, quantities, choices and entered prices. Stock stays available. Recheck prices, customer and discounts when resuming.</p>`,async b=>{
   await api('/held','POST',{request,update:!!ticketState.held,label:b.label,items:rowsOfCart()});
   resetTicket();renderPos();toast('Ticket held');
 },'Hold ticket');
}

async function membersPage(token){
 const data=await api('/members');
 if(token!==version)return;
 memberList=data;
 content().innerHTML=page('Customers','Customer history and rewards across your business',rowTools(task('import-members','Import CSV'),opButton('new-member','+ New customer','class="primary"')))+
 `<div class="metrics">
 ${cell('Members',data.length)}${cell('Repeat customers',data.filter(m=>m.visits>1).length,'Two or more purchases')}
 ${cell('Available points',data.reduce((s,m)=>s+Math.max(0,Number(m.points)),0),'Across all branches')}</div>
 <section class="card"><div class="section-line"><div><h2>Rewards · ${user.points_rate?user.points_rate+'%':'Off'}</h2>
 <p class="small muted">Earn whole points on the amount paid. One point gives ₱1 off a future ticket. Returns reverse rewards.</p></div>
 ${user.role==='OWNER'?opButton('rate','Reward settings'):''}</div></section>
 <section class="card"><div class="section-line"><h2>Customer directory</h2><input id="member-search" type="search" placeholder="Name, contact or code" aria-label="Search customers"></div><div id="member-rows"></div></section>`;
 showMembers('');
}
function showMembers(term){
 const rows=memberList.filter(m=>[m.name,m.code,m.contact,...Object.values(m.profile||{})].some(s=>s.toLowerCase().includes(term.toLowerCase())));
 R('#member-rows').innerHTML=rows.length?table(['Name','Member ID','Contact','Visits','Net spend','Points','Last visit',''],rows.map(m=>[esc(m.name),esc(m.code),esc(m.contact||'—'),m.visits,money(m.spent),m.points,esc(localDate(m.last_visit)),rowTools(opButton('history','History','data-id="'+m.id+'"'),opButton('edit-member','Edit','data-id="'+m.id+'"'))])):empty('No matching customers.');
}
async function shiftsPage(token){
 const data=await api('/shifts'+query({branch}));
 if(token!==version)return;
 shiftRows=data;
 const cashier=!isAdmin(),live=cashier?data.find(x=>!x.ended):null;
 currentShift=live;
 content().innerHTML=page('Shifts',cashier?'Count your drawer at the start and end of a shift.':'Review cash drawers and differences by cashier.',opButton('refresh','Refresh'))+
 (cashier?(live?`<section class="card"><div class="section-line"><div><h2>Shift open</h2><p class="small muted">Since ${esc(localDate(live.started))}</p></div><div class="op-tools">
 ${opButton('in','Pay in')}${opButton('out','Pay out')}${opButton('close','Close shift','class="primary"')}</div></div></section>
 <div class="metrics">${cell('Opening cash',money(live.opening))}${cell('Cash sales',money(live.cash),'Cash refunds '+money(live.refunds))}${cell('Expected cash',money(live.expected),'Net cash movements '+money(live.adjustments))}</div>`:
 `<section class="card section-line"><div><h2>Start your shift</h2><p class="muted">Sales made before opening stay outside the drawer count.</p></div>${opButton('open','Open shift','class="primary"')}</section>`):'')+
 `<section class="card"><h2>Shift history</h2>${data.length?table(['Cashier','Branch','Started','Closed','Expected','Counted','Difference',''],data.map(h=>[
 esc(h.cashier),esc(h.branch_name),esc(localDate(h.started)),h.ended?esc(localDate(h.ended)):'<span class="pill">Open</span>',money(h.expected),h.ended?money(h.counted):'—',
 h.ended?`<span class="pill ${Number(h.counted)!==Number(h.expected)?'bad':''}">${money(h.counted-h.expected)}</span>`:'—',opButton('shift-detail','Details','data-id="'+h.id+'"')])):empty('No shifts yet.')}</section>`;
}
function shiftForm(kind){
 if(['open','close'].includes(kind)&&pendingCash().length)return showQueue();
 const h=currentShift,request=crypto.randomUUID(),title={open:'Open shift',close:'Close shift',in:'Pay in',out:'Pay out'}[kind];
 const d=retailDialog(title,amountBox('amount',kind==='open'?'Opening float (PHP)':kind==='close'?'Counted cash (PHP)':'Amount (PHP)','',['in','out'].includes(kind) ? 0.01 : 0)+
 (kind==='open'?'':memoBox(kind==='close'?'Closing note (optional)':'Reason',kind!=='close'))+
 (kind==='close'?`<p>Expected ${money(h.expected)} · Difference <strong id="difference">—</strong></p>`:''),
 async b=>{if(['open','close'].includes(kind)&&pendingCash().length)throw Error('Sync pending cash first');await api('/shifts','POST',{request,kind,shift:h?.id,amount:cents(b.amount),expected:h?.expected,note:b.note});await render()},title);
 if(kind==='close')R('[name=amount]',d).oninput=e=>R('#difference',d).textContent=money(cents(e.target.value)-Number(h.expected));
}
function shiftDetail(h){
 retailDialog(h.cashier+' · '+h.branch_name,table(['Drawer','Amount'],[
 ['Opening',money(h.opening)],['Cash sales',money(h.cash)],['Cash refunds',money(-h.refunds)],['Pay in less pay out',money(h.adjustments)],['Expected',money(h.expected)],
 ['Counted',h.ended?money(h.counted):'—'],['Difference',h.ended?money(h.counted-h.expected):'—'],['Noncash sales',money(h.digital)]])+
 `<p>${esc(h.note)}</p><h3>Cash movements</h3>`+(h.entries.length?table(['Time','Reason','Amount'],h.entries.map(x=>[esc(localDate(x.created_at)),esc(x.reason),money(x.delta)])):empty('No manual cash movements.')));
}
function permissions(person){
 retailDialog('Cashier access · '+person.name,`<label>Maximum ticket discount (%)<input type="number" name="limit" min="0" max="100" required value="${person.discount_limit}"></label>
 <label class="check"><input type="checkbox" name="returns" ${person.allow_returns?'checked':''}> Record full refunds on own sales</label>
 ${tick('restricted','May apply restricted offers',person.restricted)}<p class="small muted">A zero discount limit disables discounts. Permissions apply to this cashier only.</p>`,
 async b=>{await api('/rights','PATCH',{user:person.id,limit:Number(b.limit),restricted:!!b.restricted,returns:b.returns==='on'});await render()});
}
async function ledgerPage(token){
 const data=await api('/sales'+query({branch}));
 if(token!==version)return;
 ledger=data;
 content().innerHTML=page('Transactions','Latest 200 receipts · '+(isAdmin()?'selected branches':'your own sales'),'<div class="op-tools">'+(isAdmin()?'<button data-cash-history>Cash reconciliations</button>':'<button data-queue-status>Pending cash</button>')+opButton('refresh','Refresh')+'</div>')+
 `<section class="card"><div class="section-line"><input type="search" id="ledger-search" placeholder="Receipt, payment reference or cashier" aria-label="Search receipts">
 <select id="ledger-type" aria-label="Transaction filter"><option value="">All receipts</option><option value="returns">Refunded</option><option>CASH</option><option>GCASH</option><option>CARD</option><option>OTHER</option></select></div>
 <div id="ledger-body"></div></section>`;
 showLedger();
}
function showLedger(){
 const term=R('#ledger-search').value.trim().toLowerCase(),kind=R('#ledger-type').value;
 const rows=ledger.filter(x=>(!kind||(kind==='returns'?x.returned_at:x.payment===kind))&&[x.id,x.reference,x.cashier,x.branch].some(v=>v?.toLowerCase().includes(term)));
 R('#ledger-body').innerHTML=rows.length?table(['Time','Receipt','Branch','Cashier','Payment','Paid','Status','Actions'],rows.map(s=>[
 esc(localDate(s.created_at)),esc(s.id.slice(0,8)),esc(s.branch),esc(s.cashier),esc(s.payment)+'<small>'+esc(s.reference)+'</small>',money(s.total_cents)+
 (Number(s.discount_cents)?'<small>Discount '+money(s.discount_cents)+' · '+esc(s.discount_reason)+'</small>':'')+
 (Number(s.redeemed)?'<small>'+s.redeemed+' points used</small>':''),
 s.returned_at?'<span class="pill bad">Refunded</span><small>'+esc(localDate(s.returned_at))+' · '+esc(s.return_reason)+' · '+esc(s.returned_by)+(s.restocked?' · Tracked items restocked':' · No restock')+'</small>':'<span class="pill">Paid</span>',
 `<div class="op-tools"><button data-receipt="${s.id}">View / print</button>${!s.returned_at&&(isAdmin()||user.allow_returns)?opButton('return','Refund','data-id="'+s.id+'"'):''}</div>`])):empty('No matching transactions.');
}
function returnDialog(s){
 retailDialog('Record full refund',`<p><b>${esc(s.id.slice(0,8))} · ${esc(s.payment)} · ${money(s.total_cents)}</b></p>
 <p>Return the payment separately. This reverses the entire sale and rewards in your records.</p>
 ${memoBox('Return reason')}
 <label class="check"><input type="checkbox" name="restock"> Restock tracked items and bundle components as sold</label>
 ${isAdmin()&&s.open_shift&&s.payment==='CASH'?`<label class="check"><input type="checkbox" name="drawer"> Deduct from ${esc(s.cashier)}’s current shift</label>`:''}
 <label class="check"><input required name="confirmed" type="checkbox"> I returned ${money(s.total_cents)} to the customer.</label>`,async b=>{
   await api('/returns','POST',{sale:s.id,reason:b.note,restock:b.restock==='on',confirmed:b.confirmed==='on',shift:b.drawer?s.open_shift:null});
   await reload();toast('Refund recorded');
 },'Record refund');
}
async function stockOverview(token){
 const data=await api('/balances');
 if(token!==version)return;
 branchStock=data;
 const low=data.filter(p=>Number(p.stock)<=Number(p.low_threshold)).length;
 content().innerHTML=page('Inventory','All branches · select a branch to adjust or transfer stock',opButton('refresh','Refresh'))+
 `<div class="metrics">${cell('Tracked items',new Set(data.map(p=>p.id)).size)}${cell('Low or empty',low,'Branch and item combinations')}${cell('Stock at cost',money(data.reduce((s,p)=>s+p.stock*p.cost_cents,0)))}</div>
 <section class="card"><div class="section-line"><h2>Restock planner</h2>
 <div class="op-tools"><select id="coverage" aria-label="Days of supply"><option value="7">7 days</option><option value="14" selected>14 days</option><option value="30">30 days</option></select>
 ${opButton('export-stock','Download CSV')}</div></div>
 <p class="small muted">Suggested quantities use each branch’s last 28 days of sales, excluding refunded purchases. The target is projected demand plus your low stock threshold. Review seasonal changes and incoming orders before buying.</p>
 <div class="section-line"><input id="stock-search" type="search" aria-label="Search inventory" placeholder="Search branch, product or SKU">
 <label class="check"><input id="only-low" type="checkbox"> Low stock only</label></div><div id="stock-list"></div></section>`;
 showStock();
}
function planStock(){
 const term=R('#stock-search').value.toLowerCase(),low=R('#only-low').checked;
 const rows=branchStock.filter(p=>(!low||Number(p.stock)<=Number(p.low_threshold))&&[p.branch,p.name,p.sku].some(v=>v.toLowerCase().includes(term)));
 const days=Number(R('#coverage').value);
 return rows.map(p=>{
   const scale=p.unit==='each'?1:1000;
   return {...p,suggest:Math.max(0,Math.ceil((p.sold*days/28+Number(p.low_threshold)-Number(p.stock))*scale-1e-8)/scale)};
 })
    .sort((x,y)=>y.suggest-x.suggest);
}
function showStock(){
 const rows=planStock();
 R('#stock-list').innerHTML=rows.length?table(['Branch','Item','SKU','Unit','On hand','Low at','Used · 28d','Suggested','Est. purchase',''],rows.map(p=>[
  esc(p.branch),esc(p.name),esc(p.sku),p.unit,Number(p.stock)<=Number(p.low_threshold)?'<span class="pill bad">'+Number(p.stock)+'</span>':Number(p.stock),Number(p.low_threshold),
  Number(p.sold),'<b>'+p.suggest+'</b>',money(p.suggest*p.cost_cents),opButton('select-branch','Manage','data-id="'+p.branch_id+'" data-item="'+p.id+'"')])):empty('No matching stock.');
}
function transferDialog(){
 const request=crypto.randomUUID(),source=branch;
 const goods=cat.products.filter(p=>p.active&&p.track_stock&&Number(p.stock)>0).map(p=>({...p,name:p.name+' · '+Number(p.stock)+' '+(p.details.unit||'each')+' on hand'}));
 retailDialog('Transfer stock',`<p>From <b>${esc(cat.branches.find(x=>x.id===source)?.name)}</b>. Both branch balances change immediately.</p>
 <label>To branch<select name="destination" required>${opt(cat.branches.filter(x=>x.id!==source),'','Select a branch')}</select></label>
 <label>Item<select name="product" required>${opt(goods,'','Select an in-stock item')}</select></label>
 <label>Quantity<input type="number" name="qty" min=".001" step=".001" required></label>${memoBox('Transfer note')}`,
 async b=>{await api('/transfer','POST',{...b,request,qty:Number(b.qty),source});await reload();toast('Stock transferred')},'Transfer stock');
}

let activeReport=null;
function dashboard(r,states){
 activeReport=r;
 const profit=Number(r.revenue)-Number(r.cost)-Number(r.tax)-Number(r.expenses);
 const single=from===to,unit=single?'hour':'day',a=EzAppearance.normalize(user.appearance);
 const series=EzAppearance.series((single?r.hourly:r.daily).map(x=>({...x,amount:x.collected})),unit,from,to);
 const period=[cat.branches.find(b=>b.id===branch)?.name||'All branches',from,to];
 const stock=cat.products.filter(p=>p.track_stock&&p.active&&Number(p.stock)<=Number(p.low_threshold));
 const overview=view==='dashboard';
 const periodDays=1+(Date.parse(to)-Date.parse(from))/86400000;
 const comparison=money(r.previous)+' in previous '+(periodDays===1?'day':periodDays+' days');
 const breakdown=`<section class="card breakdown"><div class="section-line"><h2>Performance</h2>
 <div class="op-tools">${Object.entries({items:'Items',staff:'Employees',branches:'Branches',payments:'Payments',categories:'Categories',daily:'Daily'}).map(([k,title])=>opButton('report-tab',title,`data-id="${k}" aria-pressed="${reportTab===k}"`)).join('')}</div></div>
 <div id="report-rows"></div></section>`;
 const trends=`<div class="trend-grid"><section class="card"><h2>Sales collected</h2><p class="muted small">${single?'Hourly · Manila time':'Daily'} · Before returns</p>
 ${EzAppearance.chart(series,unit,'amount',a.chart,'Collected')}</section>
 <section class="card"><h2>Payment mix</h2><p class="muted small">Before returns</p>
 ${EzAppearance.chart(r.payments,'payment','collected','donut','Payment methods',['donut','bar'])}</section></div>`;
 const secondary=`<div class="trend-grid"><section class="card"><h2>Branch comparison</h2>
 ${EzAppearance.chart(r.branches,'branch_name','collected','bar','Collected by branch',['bar','donut'])}</section>
 <section class="card"><h2>Category mix</h2>${EzAppearance.chart(r.categories,'category_name','collected','donut','Gross before returns',['donut','bar'])}</section></div>`;
 content().innerHTML=page(overview?'Dashboard':'Sales reports',period[0]+' · Philippine time',
 `<div class="op-tools sales-tools"><button data-action="refresh">↻ Refresh</button><button id="download-summary" class="primary">Download sales CSV</button></div>`)+
 (overview?renewalPrompt()+(states?setupGuide(states):''):'')+
 `<div class="card range-bar">${dates()}</div>
 <div class="metrics metrics-four">
 ${cell('Net sales',money(r.revenue),comparison)}
 ${cell('Orders',r.orders,'Average sale '+money(r.orders?Math.round(r.collected/r.orders):0))}
 ${cell('Gross profit',money(r.revenue-r.cost-r.tax),'Product costs '+money(r.cost))}
 ${cell('Estimated net',money(profit),'Expenses '+money(r.expenses))}
 </div><div class="card deductions">
 <span>Gross sales <b>${money(r.gross)}</b></span><span>Discounts <b>${money(r.discounts)}</b></span>
 <span>Included tax <b>${money(r.tax)}</b></span><span>Points used <b>${money(r.rewards)}</b></span><span>Refunds <b>${money(r.refunds)}</b></span>
 <button data-view="inventory">${branch?stock.length+' low stock alerts':'Branch stock'} →</button></div>
 ${overview?trends+breakdown:breakdown+trends}${secondary}`;
 R('#download-summary').onclick=()=>exportSummary(r,profit,...period);
 showReport();
}
function showReport(){
 const rows=activeReport[reportTab];
 const product=reportTab==='items',category=reportTab==='categories';
 R('#report-rows').innerHTML=!rows.length?empty('No activity in this period.'):
 (product||category?'<p class="small muted">Item and category figures include returns and exclude ticket-level discounts and rewards.</p>'+table(
  [product?'Product':'Category','Net units','Before discounts',...(product?['Product cost','Margin before discounts']:[])],
  rows.map(x=>[esc(product?x.name:x.category_name),x.units,money(x.amount),...(product?[money(x.cost),money(x.amount-x.cost)]:[])])):
 table(['Group','Orders','Gross','Discounts & points','Refunds','Net sales','Gross profit'],rows.map(x=>[
 esc(x.label),x.orders,money(x.gross),money(x.discounts+x.rewards),money(x.refunds),money(x.amount),money(x.amount-x.cost-(x.tax||0))])));
}
async function runOperation(btn){
 const key=btn.dataset.id,op=btn.dataset.op;
 switch(op){
 case 'jump':R(btn.classList.contains('viewing-ticket')?'.register-head':'#current-ticket').scrollIntoView({block:'start',behavior:'smooth'});break;
 case 'cash':R('[name=tender]').value=(Number(btn.dataset.cents)/100).toFixed(2);R('[name=tender]').dispatchEvent(new Event('input',{bubbles:true}));break;
 case 'pay':setPay(btn.dataset.method);break;
 case 'clear':if(!cart.size||confirm('Clear the current ticket? Held copies stay available.')){resetTicket();renderPos()}break;
 case 'qty':{
   const p=productBy(key.split('_')[0]);
   retailDialog(p?.name||'Quantity',`<label>Quantity · 0 removes the item<input name="qty" type="number" min="0" step="${p?.details.unit&&p.details.unit!=='each'?'.001':'1'}" max="${p?.track_stock?Math.min(9999,p.stock):9999}" required value="${cart.get(key)}"></label>`,
   b=>{if(Number(b.qty))cart.set(key,Number(b.qty));else cart.delete(key);commitEdit()});break;
 }
 case 'hold':holdTicket();break;
 case 'recall':await heldTickets();break;
 case 'resume':{
   const d=btn.closest('dialog'),item=d.tickets.find(x=>x.id===key);
   if(cart.size&&!confirm('Replace your current ticket with this held order?'))break;
   resetTicket();cart=new Map(item.items.map(x=>[lineKey(x),x.qty]));
   ticketState.label=item.label;ticketState.held=key;d.close();await reload();break;
 }
 case 'discard':if(confirm('Discard this saved ticket?')){await api('/held','POST',{request:key,discard:true});if(ticketState.held===key){ticketState.held=null;ticketState.label='';renderPos()}await heldTickets()}break;
 case 'attach':attachMember();break;
 case 'detach':ticketState.member=null;ticketState.redeem=0;btn.closest('dialog').close();commitEdit();break;
 case 'new-member':editMember();break;
 case 'history':{
   const person=memberList.find(x=>x.id===key),token=version;
   const data=await api('/members/history'+query({id:key}));
   if(version!==token)return;
   retailDialog(person.name+' · '+person.points+' pts','<p class="small muted">Last 50 purchases · refunded receipts reverse points</p>'+
    (data.length?table(['Time','Branch','Payment','Amount','Points',''],data.map(s=>[
      esc(localDate(s.created_at)),esc(s.branch),s.payment,s.returned_at?'Refunded':money(s.total_cents),
      s.returned_at?'Reversed':(s.earned-s.redeemed),'<button type="button" data-receipt="'+s.id+'">Receipt</button>'])):empty('No purchases yet.')));
   break;
 }
 case 'edit-member':editMember(memberList.find(x=>x.id===key));break;
 case 'rate':retailDialog('Reward settings',`<label>Points earned (% of purchase)<input type="number" name="rate" min="0" max="100" required value="${user.points_rate}"></label>
  <p class="small muted">At 2%, a ₱150 purchase earns 3 points. Zero pauses earning and redemption while preserving balances.</p>`,
  async b=>{await api('/points','PATCH',{rate:Number(b.rate)});user.points_rate=Number(b.rate);await render()});break;
 case 'discount':discountDialog();break;
 case 'return':returnDialog(ledger.find(s=>s.id===key));break;
 case 'transfer':transferDialog();break;
 case 'rights':permissions(team.find(x=>x.id===key));break;
 case 'refresh':await reload();break;
 case 'export-stock':downloadRows([['Branch','Item','SKU','Unit','On hand','Threshold','Used in 28 days','Days of supply','Suggested units','Estimated purchase (PHP)'],
  ...planStock().map(p=>[p.branch,p.name,p.sku,p.unit,p.stock,p.low_threshold,p.sold,R('#coverage').value,p.suggest,(p.suggest*p.cost_cents/100).toFixed(2)])],'ezermate-stock-'+day()+'.csv');break;
 case 'select-branch':{
  branch=key;await reload();
  const select=R('[data-form=stock] [name=product]');
  if(select){select.value=btn.dataset.item;select.dispatchEvent(new Event('change',{bubbles:true}))}
  break;
 }
 case 'shift-detail':shiftDetail(shiftRows.find(x=>x.id===key));break;
 case 'open':case 'close':case 'in':case 'out':shiftForm(op);break;
 case 'report-tab':reportTab=key;document.querySelectorAll('[data-op="report-tab"]').forEach(el=>el.setAttribute('aria-pressed',el===btn));showReport();break;
 }
}
document.addEventListener('click',async e=>{
 const btn=e.target.closest('button');
 if(!btn||!user||submitting||platform)return;
 try{
   if(btn.dataset.choose)selectItem(btn.dataset.choose);
   if(btn.dataset.op)await runOperation(btn);
 }catch(e){toast(e.message)}
});
document.addEventListener('input',e=>{
 const el=e.target;
 if(el.id==='member-search')showMembers(el.value);
 if(el.id==='ledger-search')showLedger();
 if(el.id==='stock-search')showStock();
 if(el.id==='product-search'){search=el.value;R('#merch').innerHTML=tileList()}
 if(el.closest('[data-form=checkout]')){
   if(el.name==='tender'){
     ticketState.tender=el.value;
     R('#change').textContent=money(Math.max(0,cents(el.value)-totals().total));
   }
   if(el.name==='reference')ticketState.ref=el.value;
 }
});
document.addEventListener('change',e=>{
 if(e.target.id==='ledger-type')showLedger();
 if(e.target.id==='only-low'||e.target.id==='coverage')showStock();
 if(e.target.name==='dining'){ticketState.dining=e.target.value;requestId=null}if(e.target.id==='payment')setPay(e.target.value);
});
document.addEventListener('keydown',e=>{
 if(e.target.id!=='product-search'||e.key!=='Enter'||submitting)return;
 e.preventDefault();
 const match=cat.products.find(p=>p.active&&!p.details.ingredient&&(p.sku===e.target.value.trim()||p.details.barcode&&p.details.barcode===e.target.value.trim()));
 if(!match)return scanWeight(e.target.value.trim());
 try{
   search='';filter='';selectItem(match.id,true);
   if(!R('#retail-dialog'))R('#product-search').focus();
 }catch(err){toast(err.message)}
});
