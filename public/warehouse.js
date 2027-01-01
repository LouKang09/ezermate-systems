'use strict';
let stockTab='overview';
const stockTabs={overview:'Balances',orders:'Orders',work:'Stock work',history:'History',value:'Valuation',labels:'Labels'};
const stockTasks={
 Purchase:['truck','Purchase order','Buy from a supplier and receive in stages.'],
 Transfer:['arrow-right-left','Transfer order','Send stock now and confirm arrival later.'],
 Count:['scan-barcode','Inventory count','Scan or enter a full or partial count.'],
 Adjustment:['list-plus','Adjust stock','Log deliveries, loss, damage or corrections.'],
 Waste:['trash-2','Waste & spoilage','Record spills, spoilage and damage at current cost.'],
 Production:['factory','Production','Turn ingredients into finished stock.']
};
function printSection(html){
 R('#paper-output')?.remove();
 const out=document.createElement('div');out.id='paper-output';out.innerHTML=html;
 document.body.append(out);document.body.classList.add('paper-mode');
 try{window.print()}finally{document.body.classList.remove('paper-mode');out.remove()}
}
async function warehouseView(ticket){
 const tabs=fileTabs(stockTabs,stockTab,'stock-tab');
 if(stockTab==='overview'){
  await inventory(ticket);
  if(ticket===version)R('.pagehead',content()).insertAdjacentHTML('afterend',tabs);
  return;
 }
 content().innerHTML=page('Inventory',branchLabel(branch)==='—'?'Across all branches':branchLabel(branch))+tabs+'<div id="warehouse" class="studio">'+loadingMarkup()+'</div>';
 const el=R('#warehouse');
 if(stockTab==='labels')return labelsPanel(el);
 if(stockTab==='history'){
  const rows=await api('/movements'+query({branch}));
  const heads=['Date','Branch','Item','Type','Change','Balance','Staff','Details'];
  const history=rows.map(r=>[localDate(r.created_at),r.branch_name,r.name,r.kind,+r.delta,+r.balance,r.user_name,r.remarks]);
  el.innerHTML=`<section class="card"><div class="section-line"><h2>Latest 200 movements</h2><input type="search" placeholder="Find item, type or staff"><button>Export CSV</button></div><div class="results"></div></section>`;
  R('input',el).oninput=e=>{
   const list=history.filter(r=>r.join(' ').toLowerCase().includes(e.target.value.toLowerCase()));
   R('.results',el).innerHTML=list.length?table(heads,list.map(row=>row.map(esc))):empty('No matching movements');
   el.querySelector('.section-line button').onclick=()=>downloadRows([heads,...list],'inventory-history.csv');
  };
  R('input',el).dispatchEvent(new Event('input'));return;
 }
 const data=await api('/balances');if(ticket!==version)return;
 if(stockTab==='value')return valuePanel(el,data.filter(r=>!branch||r.branch_id===branch));
 const {vendors,docs}=await api('/warehouse');if(ticket!==version)return;
 const orders=stockTab==='orders';
 const picks=Object.entries(stockTasks).filter(([name])=>['Transfer','Purchase'].includes(name)===orders);
 const list=docs.filter(x=>picks.some(([k])=>k===x.kind)&&(!branch||x.branch_id===branch||x.destination===branch));
 const supplier=x=>vendors.find(v=>v.id===x.supplier)?.name||'';
 el.innerHTML=`<div class="action-grid">${picks.map(([kind,[icon,title,sub]])=>`<button data-doc="${kind}">${opIcon(icon)}<span>${title}<small>${sub}</small></span></button>`).join('')}</div>
 ${orders?`<section class="card"><div class="section-line"><h2>Suppliers · ${vendors.length}</h2>${task('vendor','+ Add supplier')}</div>
 ${vendors.length?`<details><summary>View directory</summary>${table(['Name','Contact','Orders'],vendors.map(v=>[esc(v.name),esc(v.contact),docs.filter(d=>d.supplier===v.id).length]))}</details>`:''}</section>`:''}
 <section class="card"><div class="section-line"><h2>${orders?'Purchase & transfer orders':'Stock records'}</h2><input type="search" placeholder="Search records or items"></div><div class="results"></div></section>`;
 if(user.tier==='Free'){
   R('.action-grid',el).outerHTML=lockedPanel('Pro','Create purchase orders, stock counts, batches and transfers. You can finish existing records or adjust stock in Balances.');
   R('[data-task=vendor]',el)?.remove();
 }
 drawIcons();
 function show(s){
  const results=list.filter(x=>[x.id,x.kind,x.creator,supplier(x),x.note,x.state,...x.lines.map(l=>l.name+' '+l.sku)].join(' ').toLowerCase().includes(s.toLowerCase()));
  R('.results',el).innerHTML=results.length?table(['Record','Location','Lines','Status','Created','Staff'],results.map(x=>[
   task('record',x.kind+' · '+x.id.slice(0,8),x.id),
   esc(branchLabel(x.branch_id)+(x.destination?' → '+branchLabel(x.destination):'')+(x.supplier?' · '+supplier(x):'')),x.lines.length,
   '<span class="pill">'+esc(x.state)+'</span>',localDate(x.created_at),esc(x.creator)])):empty(orders?'Start with a supplier or a branch transfer.':'Posted counts, adjustments and batches appear here.');
 }
 show('');R('input',el).oninput=e=>show(e.target.value);
 el.onclick=e=>{
  const btn=e.target.closest('button');if(!btn)return;
  const k=btn.dataset.doc;
  if(k){
   if(k==='Purchase'&&!vendors.length)return supplierDialog();
   if(k==='Transfer'&&cat.branches.length<2)return toast('Add another branch first');
   if(!data.length)return toast('Create a branch and a tracked item first');
   return stockEditor(k,data,vendors);
  }
  if(btn.dataset.task==='vendor')supplierDialog();
  if(btn.dataset.task==='record'){
   const doc=list.find(d=>d.id===btn.dataset.key);
   documentDialog(doc,supplier(doc));
  }
 };
}
function supplierDialog(){
 retailDialog('New supplier',box('name','Supplier name','','text','required')+box('contact','Phone, email or contact person','','text','maxlength="240"'),async b=>{
  await api('/warehouse/vendors','POST',b);await render();toast('Supplier saved. Open Purchase order to add items.');
 });
}
function stockEditor(kind,data,vendors){
 const waste=kind==='Waste';
 const count=kind==='Count',po=kind==='Purchase',build=kind==='Production',adjust=kind==='Adjustment',key=crypto.randomUUID();
 let lines=[];
 const d=retailDialog(stockTasks[kind][1],`<label>${kind==='Transfer'?'From':'Branch'}<select name="branch" required>${opt(cat.branches,branch||(cat.branches.length===1?cat.branches[0].id:''),'Choose branch')}</select></label>
 ${kind==='Transfer'?'<label>Send to<select name="destination" required></select></label>':''}
 ${po?'<label>Supplier<select name="supplier" required>'+opt(vendors)+'</select></label>':''}
 <p class="small muted">${waste?'Enter positive quantities to remove. For a specific or expired batch, use Inventory batches → Discard.':build?'First add the finished product, then everything consumed by this batch.':adjust?'Use a minus for damage or loss and a plus for new stock.':count?'Only listed products change. Scanning again adds one. Enter zero for an empty shelf.':po?'Enter each price per stock unit. Receiving a delivery can update ingredient costs across all branches.':'Dispatch removes stock here until the order is received or recalled.'}</p>
 <div class="op-tools"><input type="search" id="scan-stock" placeholder="Scan barcode or SKU + Enter" aria-label="Scan stock">
 ${count?task('full','List all'):''}</div><div id="stock-lines"></div>
 <label>Choose an item to add<select id="stock-item"></select></label><div id="stock-total"></div>
 ${waste?'<label>Reason<select name="reason">'+optionList({Spill:'Spill',Spoilage:'Spoilage',Damage:'Damage',Other:'Other'})+'</select></label>':''}
 ${box('note',waste?'What happened?':adjust?'Reason · damage, loss, delivery or correction':'Reference or note','','text','maxlength="180" '+(adjust||waste?'required':''))}`,async b=>{
   if(!lines.length)throw Error('Add products first');
   await api('/warehouse','POST',{...b,id:key,kind,lines:lines.map(x=>({id:x.id,qty:+x.qty,expected:+x.stock,cost:cents(x.cost)}))});
   await reload();toast(kind+' saved');
 },po?'Place order':kind==='Transfer'?'Dispatch':'Post '+kind.toLowerCase());
 const branchInput=R('[name=branch]',d),picker=R('#stock-item',d),scanner=R('#scan-stock',d),wrap=R('#stock-lines',d);
 const choices=()=>data.filter(x=>x.branch_id===branchInput.value);
 function update(){
  const inputs=lines.slice(1).reduce((s,l)=>s+l.qty*l.cost_cents,0);
  R('#stock-total',d).textContent=waste?'Loss at cost · '+money(lines.reduce((s,l)=>s+Math.round(l.qty*l.cost_cents),0)):po?'Order total · '+money(lines.reduce((s,l)=>s+Math.round(l.qty*cents(l.cost)),0)):build?'Ingredient cost · '+money(inputs)+(lines[0]?.qty>0?' · '+money(inputs/lines[0].qty)+' per output unit':''):lines.length+(lines.length===1?' item':' items');
 }
 function draw(){
  picker.innerHTML=opt(choices().filter(x=>!lines.some(l=>l.id===x.id)).map(x=>({...x,name:x.name+' · '+x.sku})), '',build&&!lines.length?'Select finished product':'Select a product');
  wrap.innerHTML=lines.map((l,i)=>`<div class="stock-line"><div><b>${build?i?'Use · ':'Make · ':''}${esc(l.name)}</b><small>${+l.stock} ${esc(l.unit)} on hand</small></div>
  ${box('quantity',count?'Actual':adjust?'Change':'Qty',l.qty,'number',`required data-qty="${i}" step="${l.unit==='each'?1:0.001}" ${adjust?'':'min="0"'}`)}
  ${po?cashBox('unitCost','Unit ₱',l.cost,`required data-cost="${i}"`):''}<button type="button" aria-label="Remove line" data-cut="${i}">×</button></div>`).join('');
  update();
 }
 function add(p){
  const existing=lines.find(x=>x.id===p.id);
  if(!existing&&lines.length>=500){R('[role=alert]',d).textContent='Post these 500 lines before continuing.';return}
  if(existing)existing.qty=+existing.qty+1;
  else lines.push({...p,qty:1,cost:Math.round(p.cost_cents)/100});
  draw();
 }
 function reset(){
  scanner.disabled=!branchInput.value;
  lines=[];
  if(kind==='Transfer')R('[name=destination]',d).innerHTML=opt(cat.branches.filter(x=>x.id!==branchInput.value));
  draw();
 }
 branchInput.onchange=reset;reset();
 picker.onchange=()=>{if(picker.value)add(choices().find(p=>p.id===picker.value))};
 scanner.onkeydown=e=>{
  if(e.key!=='Enter')return;e.preventDefault();
  const code=scanner.value.trim();
  const p=choices().find(p=>code&&(p.sku===code||productBy(p.id)?.details.barcode===code));
  R('[role=alert]',d).textContent=p?'':'No matching tracked item';
  if(p)add(p);scanner.value='';
 };
 wrap.oninput=e=>{
  const {qty,cost}=e.target.dataset;
  if(qty!==undefined)lines[qty].qty=e.target.value;
  if(cost!==undefined)lines[cost].cost=e.target.value;
  update();
 };
 wrap.onclick=e=>{
  if(e.target.dataset.cut===undefined)return;
  const i=+e.target.dataset.cut;
  if(build&&i===0&&lines.length>1){R('[role=alert]',d).textContent='Remove ingredients before the output.';return}
  lines.splice(i,1);draw();
 };
 if(count)R('[data-task=full]',d).onclick=()=>{
  if(!branchInput.value){R('[role=alert]',d).textContent='Select a branch first';return}
  if(choices().length>500){R('[role=alert]',d).textContent='Count in groups of up to 500 products.';return}
  for(const x of choices())if(!lines.some(l=>l.id===x.id))lines.push({...x,qty:''});
  draw();
 };
}
function documentDialog(x,supplier){
 const pending=['Ordered','Partial','In transit'].includes(x.state),po=x.kind==='Purchase';
 const ingredients=po&&x.lines.some(l=>l.received<l.qty&&productBy(l.id)?.details.ingredient);
 const loss=x.kind==='Waste';
 const cols=['SKU','Item','Unit','Quantity','Unit cost (PHP)',...(po?['Received']:loss?['Reason','Loss (PHP)']:['Before','Change'])];
 const rows=x.lines.map(l=>[l.sku,l.name,l.unit,l.qty,(l.cost/100).toFixed(2),...(po?[l.received]:loss?[l.reason,(l.loss/100).toFixed(2)]:[l.before,l.delta])]);
 const d=retailDialog(x.kind+' · '+x.id.slice(0,8),`<p>${esc([supplier,branchLabel(x.branch_id),x.destination?branchLabel(x.destination):'',x.state,x.note].filter(Boolean).join(' · '))}</p>
 ${table(cols,rows.map(r=>r.map(esc)))}
 ${po?'<b>Order total · '+money(x.lines.reduce((s,l)=>s+Math.round(l.qty*l.cost),0))+'</b>':''}
 ${loss?'<strong>Total loss · '+money(x.lines.reduce((s,l)=>s+l.loss,0))+'</strong>':''}
 ${task('export-order','Download CSV')}
 ${x.events.map(e=>`<small>${localDate(e.at)} · ${esc(e.by)} · ${e.cancel?'Closed':e.received.length?esc(e.received.map((n,i)=>x.lines[i].name+' × '+n).join(', ')):'Received'}</small>`).join('')}
 ${x.events.flatMap(e=>(e.updates||[]).map(a=>'<small>'+esc(a.name)+' · '+money(a.from)+' → '+money(a.to)+' / '+esc(a.unit)+'</small>')).join('')}
 ${pending&&po?'<h3>Receive now</h3>'+x.lines.map((l,i)=>box('receive'+i,esc(l.name),+(l.qty-l.received).toFixed(3),'number','required step=".001" min="0"')).join(''):''}
 ${pending&&ingredients?'<div class="recipe-totals">'+x.lines.filter(l=>l.received<l.qty&&productBy(l.id)?.details.ingredient).map(l=>{
    const previous=+productBy(l.id).cost_cents;
    return '<div class="bill-row"><span>'+esc(l.name)+'</span><strong>'+money(previous)+' → '+(l.cost?money(l.cost):'No change')+' / '+esc(l.unit)+'</strong></div>';
  }).join('')+'</div>'+tick('updateCosts','Update ingredient costs for all branches',true)+'<small>Use the order price per stock unit for received ingredients. Zero prices are ignored. Saved selling prices stay unchanged.</small>':''}
 ${pending?tick('cancel',po?'Close remaining quantities without receiving':'Recall to source instead of receiving'):''}`,pending?async b=>{
  await api('/warehouse','PATCH',{id:x.id,revision:x.revision,cancel:!!b.cancel,updateCosts:!!b.updateCosts,received:x.lines.map((_,i)=>+b['receive'+i])});await reload();toast('Order updated');
 }:null,'Confirm receipt');
 R('[data-task=export-order]',d).onclick=()=>downloadRows([['Order',x.id,supplier,branchLabel(x.branch_id),x.note],cols,...rows],'order-'+x.id.slice(0,8)+'.csv');
 if(pending)R('[name=cancel]',d).onchange=e=>{R('.primary',d).textContent=e.target.checked?po?'Close order':'Recall stock':'Confirm receipt'};
}
function valuePanel(el,data){
 const totals=[0,0,0],cols=['Branch','SKU','Product','On hand','Cost (PHP)','Retail (PHP)','Potential profit (PHP)'];
 const rows=data.map(p=>{
  const item=productBy(p.id),cost=Math.round(p.stock*p.cost_cents),retail=item.details.variable||item.details.ingredient?null:Math.round(p.stock*item.price_cents);
  const values=[cost,retail,retail===null?null:Math.round(retail/(1+(item.details.rate||0)/10000))-cost];
  return [p.branch,p.sku,p.name,+p.stock,...values.map((n,i)=>{if(n===null)return '—';totals[i]+=n;return (n/100).toFixed(2)})];
 });
 el.innerHTML=`<div class="metrics">${['Stock at cost','Retail value','Potential gross profit'].map((k,i)=>cell(k,money(totals[i]))).join('')}</div>
 <section class="card"><div class="section-line"><h2>Stock valuation</h2><button>Export CSV</button></div><p class="small muted">Active on-hand items at current catalog cost. Retail value and potential profit exclude stock-only ingredients and variable-price items. Profit excludes included tax and assumes full-price sales.</p>
 ${table(cols,rows.map(r=>r.map(esc)))}</section>`;
 R('button',el).onclick=()=>downloadRows([cols,...rows],'valuation.csv');
}
function labelsPanel(el){
 el.innerHTML=`<section class="card"><h2>Barcode labels</h2><div class="editor-grid"><label>Product<select id="label-product">${opt(cat.products.filter(x=>x.active))}</select></label>${box('copies','Copies',1,'number','min="1" max="100" required')}</div>
 <div class="label-preview"></div><p class="small muted">Code 128 uses the barcode or SKU. Print at actual size and test the first scan.</p><button class="primary">Print labels</button></section>`;
 const preview=R('.label-preview',el),btn=R('button',el);
 function show(){
  const p=productBy(R('select',el).value);
  btn.disabled=true;
  if(!p){preview.textContent='Add an active item first.';return}
  preview.innerHTML=`<div class="stock-label"><b>${esc(p.name)}</b><svg></svg>${p.details.variable?'':money(p.price_cents)}</div>`;
  try{
   JsBarcode(R('svg',preview),p.details.barcode||p.sku,{format:'CODE128',height:50,width:2});btn.disabled=false;
  }catch{preview.textContent='Use a printable ASCII barcode or SKU.'}
 }
 R('select',el).onchange=show;show();
 btn.onclick=()=>{const n=R('input',el);if(n.reportValidity())printSection(preview.innerHTML.repeat(+n.value))};
}
document.addEventListener('click',e=>{
 const key=e.target.closest('[data-stock-tab]')?.dataset.stockTab;
 if(key&&view==='inventory'){stockTab=key;render()}
});
