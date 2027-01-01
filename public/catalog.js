'use strict';
const catalogTabs={list:'Item list',categories:'Categories',modifier:'Modifiers',discount:'Discounts'};
const productRules=(kind)=>cat.rules.filter(r=>r.kind===kind);
const units=['each','kg','g','L','ml','m'];
const optionList=(values,selected)=>Object.entries(values).map(([k,label])=>`<option value="${esc(k)}" ${String(k)===String(selected)?'selected':''}>${esc(label)}</option>`).join('');
const box=(name,label,value='',type='text',attrs='')=>`<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${attrs}></label>`;
const tick=(name,label,checked=false,value='on')=>`<label class="check"><input type="checkbox" name="${name}" value="${esc(value)}" ${checked?'checked':''}>${esc(label)}</label>`;
const cashBox=(name,label,value='',attrs='')=>box(name,label,value,'number','min="0" step=".01" inputmode="decimal" '+attrs);
const thumb=(d,color)=>d.photo?`<img class="product-img" alt="" src="${esc(d.photo)}">`:`<i class="item-shape ${d.shape||'square'}" style="--item:${esc(color)}"></i>`;
// Purchases can be entered in retail pack units. Stock stays in kg, L or pieces.
const ingredientRate=p=>p?.details.pack?p.details.pack.price/p.details.pack.size:Number(p?.cost_cents||0);
const measureUnit=u=>({kg:'g',L:'ml'})[u]||u;
const measureFactor=(stock,portion)=>stock===portion?1:stock==='kg'||stock==='L'?1000:.001;
const measured=n=>Number(n.toFixed(6));
function editIngredient(p,insert){
 const d=p?.details||{},pack=d.pack,unit=d.unit||'kg';
 const measure=pack?.measure||unit;
 let sku=p?.sku;
 if(!sku){let i=1;do{sku='ING-'+String(i++).padStart(4,'0')}while(cat.products.some(x=>x.sku===sku||x.details.barcode===sku)||R('#item-editor [name=sku]')?.value===sku)}
 const dlg=retailDialog(p?'Edit ingredient':'Add ingredient',`
 <p class="muted small">Stock only · hidden at checkout. Save once and reuse in any recipe.</p>
 ${box('name','Ingredient name',p?.name,'text','required maxlength="120" placeholder="e.g. Espresso beans"')}
 <div class="editor-grid">${box('sku','SKU',sku,'text','required maxlength="80"')}
 <label>Category<select name="category">${opt(cat.categories,p?.category_id,cat.categories.some(c=>c.name==='Ingredients')?'':'Ingredients (create)')}</select></label></div>
 <div class="editor-grid">${box('size','Quantity per pack',pack?measured(pack.size*measureFactor(unit,measure)):1,'number','required min=".001" step=".001"')}
 <label>Pack unit<select name="measure">${optionList({kg:'Kilograms',g:'Grams',L:'Liters',ml:'Milliliters',each:'Pieces',m:'Meters'},measure)}</select></label></div>
 ${cashBox('packPrice','Cost of one pack (PHP)',pack?pack.price/100:'','required placeholder="Enter purchase cost"')}
 <div class="recipe-totals"><div class="bill-row"><span>Inventory cost</span><strong id="pack-rate"></strong></div>
 <span id="pack-help" class="small muted"></span></div>
 ${p?tick('active','Active in inventory',p.active):''}
 ${insert?'<small class="muted">Saving adds this ingredient to inventory even if you cancel the recipe.</small>':''}`,async b=>{
   const {stock,size}=normalized();
   const value=await api('/products',p?'PATCH':'POST',{id:p?.id,category:b.category,sku:b.sku,name:b.name,price:0,track:true,active:!p||!!b.active,color:p?.color||'#167968',
    details:{...d,ingredient:true,unit:stock,pack:{price:cents(b.packPrice),size,measure:b.measure}}});
   if(insert){await loadCatalog();if(view==='catalog')insert(value.id)}
   else await reload();
   toast('Ingredient saved');
 },'Save ingredient');
 const form=R('form',dlg),el=form.elements;
 if(!p)el.category.value=cat.categories.find(c=>c.name==='Ingredients')?.id||'';
 function normalized(){
   const u=el.measure.value,stock=({g:'kg',ml:'L'})[u]||u;
   return {stock,size:measured(Number(el.size.value)/measureFactor(stock,u))};
 }
 function preview(){
   const {stock,size}=normalized(),pieces=stock==='each',whole=pieces||stock!==el.measure.value;
   el.size.min=el.size.step=whole?'1':'.001';
   el.size.max=9999*measureFactor(stock,el.measure.value);
   R('#pack-rate',dlg).textContent=size>0&&el.packPrice.value!==''?money(cents(el.packPrice.value)/size)+' / '+stock:'—';
   R('#pack-help',dlg).textContent='Record stock in '+stock+' under Inventory. '+(size>0?'One pack adds '+size+' '+stock+'.':'');
 }
 form.oninput=form.onchange=preview;preview();
}

function portionOptions(stock){
 const pair={kg:['g','kg'],g:['g','kg'],L:['ml','L'],ml:['ml','L']}[stock]||[stock];
 return Object.fromEntries(pair.map(u=>[u,u==='each'?'pcs':u]));
}
function recipeRow(components,o={}){
 const stock=productBy(o.product)?.details.unit||'each',u=measureUnit(stock);
 return `<div class="part-row" data-stock="${stock}">
 <label>Ingredient<select name="component" required>${opt(components,o.product,'Choose tracked item')}</select></label>
 ${box('partQty','Batch qty',o.qty?measured(o.qty*measureFactor(stock,u)):'','number','required placeholder="Qty"')}
 <label>Unit<select name="portion">${optionList(portionOptions(stock),u)}</select></label>
 <button type="button" data-remove aria-label="Remove ingredient">×</button>
 <div class="part-sub"><span></span><strong></strong></div></div>`;
}
function readPortion(row,batch){
 const p=productBy(R('[name=component]',row).value),unit=R('[name=portion]',row),field=R('[name=partQty]',row);
 const stock=p?.details.unit||'each';
 if(row.dataset.stock!==stock){
   unit.innerHTML=optionList(portionOptions(stock),measureUnit(stock));row.dataset.stock=stock;
 }
 const factor=measureFactor(stock,unit.value);
 field.step=field.min=stock==='each'?'1':String(.001*factor);
 field.max=String(9999*factor*batch);
 const raw=Number(field.value)/factor/batch,qty=Number(raw.toFixed(stock==='each'?0:3));
 field.setCustomValidity(p&&Math.abs(raw-qty)>1e-9?'Adjust the batch so each serving uses whole pieces or up to three decimals in '+stock+'.':'');
 const rate=ingredientRate(p),pack=p?.details.pack;
 R('.part-sub span',row).textContent=p?(pack?money(pack.price)+' / '+measured(pack.size*measureFactor(stock,pack.measure||stock))+' '+(stock==='each'?(pack.size===1?'pc':'pcs'):pack.measure||stock):money(rate)+' / '+stock)+(rate?'':' · Check zero cost'):'';
 R('.part-sub strong',row).textContent=p?(batch>1?measured(qty*factor)+' '+(unit.value==='each'?(qty===1?'pc':'pcs'):unit.value)+' · ':'')+money(qty*rate):'';
 return {product:p?.id,qty};
}


const itemCost=p=>Number(p.cost_cents);
const marginPct=(price,cost,rate=0)=>price?((1/(1+rate/10000)-cost/price)*100).toFixed(1)+'%':'—';
const itemMargin=p=>p.details.variable?'—':marginPct(Number(p.price_cents),itemCost(p),p.details.rate);
const categoryName=p=>cat.categories.find(c=>c.id===p.category_id)?.name||'';
const rulesFor=p=>(p?.details?.modifiers||[]).map(k=>cat.rules.find(r=>r.id===k&&r.active)).filter(Boolean);
const statusOf=p=>!p.active?'Archived':!p.track_stock?p.details.recipe?.length?'Recipe':'Untracked':p.onHand<=0?'Empty':p.low?(branch?'Low':'Low · '+p.alertCount+(p.alertCount===1?' branch':' branches')):'In stock';
const newList=()=>({tab:'list',term:'',category:'',filter:'',page:0,size:10,sort:'name',desc:false,selected:new Set()});
let libraryState=newList();
const fileTabs=(values,current,attr)=>`<div class="studio-tabs">${Object.entries(values).map(([k,v])=>`<button type="button" data-${attr}="${k}" aria-pressed="${current===k}">${v}</button>`).join('')}</div>`;
const actionBtn=(key,label,attrs='')=>`<button type="button" data-library="${key}" ${attrs}>${label}</button>`;
const pager=(s,count,attr)=>`<div class="studio-pager"><span>${count?1+s.page*s.size:0}–${Math.min(count,(s.page+1)*s.size)} of ${count}</span>
 <select aria-label="Rows per page" id="${attr}-size">${optionList({10:'10 rows',25:'25 rows',50:'50 rows'},s.size)}</select>
 <button data-${attr}-page="-1" ${s.page?'':'disabled'}>Previous</button><button data-${attr}-page="1" ${(s.page+1)*s.size>=count?'disabled':''}>Next</button></div>`;
async function chooseTemplate(){
 try{
   const templates=await api('/products/templates');
   if(view!=='catalog')return;
   const dlg=retailDialog('Business templates',`<label>Business type<select name="template">${optionList(Object.fromEntries(Object.entries(templates).map(([k,s])=>[k,s.title])))}</select></label>
    <div class="recipe-totals" id="starter-preview"></div>
    ${tick('draft','Include the example item and its ingredients')}
    <small class="muted">The example starts off sale. Ingredients start with zero cost and stock. Set your own costs, quantities and selling price before making it available. Existing names are protected.</small>`,async b=>{
     const out=await api('/products/templates','POST',{template:b.template,draft:!!b.draft});
     libraryState={...newList(),tab:out.id?'list':'categories'};
     await reload();if(out.id&&view==='catalog')editItem(out.id);
     toast(out.added+' categories added'+(out.id?' · Example saved off sale':''));
   },'Apply template');
   const select=R('select',dlg);
   select.onchange=()=>{
     const template=templates[select.value];
     R('#starter-preview',dlg).innerHTML=`<strong>Categories</strong><div>${esc(template.groups.join(' · '))}</div>
       <small>Matching categories are reused.</small><strong>Optional example · ${esc(template.item)}</strong>
       <div>${esc(template.parts.map(([n,u,q])=>n+' · '+measured(q*measureFactor(u,measureUnit(u)))+' '+measureUnit(u)).join(' / ')||'Tracked retail item')}</div>`;
   };select.onchange();
 }catch(err){toast(err.message)}
}
function catalogView(){
 const s=libraryState,tab=s.tab,list=tab==='list',category=tab==='categories';
 const noun=list?'item':category?'category':tab;
 const help={list:'Manage prices, availability and how items appear at the counter.',categories:'Organize the register and compare sales by category.',modifier:'Build reusable choices like sweetness or extra toppings. Assign them when editing an item.',discount:'Set up ticket offers. Each cashier’s discount limit still applies.'};
 const actions=`<div class="op-tools">${category?actionBtn('template','Business templates'):''}${list?actionBtn('import','Import CSV')+actionBtn('export','Export CSV')+actionBtn('ingredient','+ Add ingredient'):''}${actionBtn('new','+ Add '+noun,'class="primary"')}</div>`;
 content().innerHTML=page('Items',help[tab],actions)+fileTabs(catalogTabs,tab,'item-tab')+'<div id="item-space" class="studio"></div>';
 const body=R('#item-space');
 if(!list){
   const data=category?cat.categories:productRules(tab);
   body.innerHTML=`<div class="rule-board">${data.map(r=>{
     const count=cat.products.filter(p=>category?p.category_id===r.id:p.details.modifiers?.includes(r.id)).length;
     const d=r.settings;
     const desc=category?count+' items':tab==='modifier'?[(d.required?'Required':'Optional'),d.multiple?'Multiple choices':'Single choice',count+' items'].join(' · '):[d.value===null?'Set at sale':d.type==='fixed'?money(d.value):d.value+'%',d.minimum?'From '+money(d.minimum):'Any ticket',d.start||'Any start',d.end||'No expiry'].join(' · ');
     return `<section class="card rule-card"><div class="section-line"><h2>${category?thumb(r,r.color):''}${esc(r.name)}</h2>
       ${!category?'<span class="pill '+(!r.active?'bad':'')+'">'+(r.active?'Enabled':'Paused')+'</span>':''}</div>
       <p class="muted">${esc(desc)}</p>${tab==='modifier'?d.options.map(o=>`<div class="bill-row"><span>${esc(o.name)}</span><b>${o.price?'+'+money(o.price):'Free'}</b></div>`).join(''):''}
       <div class="op-tools">${actionBtn('edit','Edit','data-id="'+r.id+'"')}${category?actionBtn('browse','View items','data-id="'+r.id+'"')+actionBtn('in-category','+ Add item','data-id="'+r.id+'"'):''}</div></section>`;
   }).join('')}</div>`+(data.length?'':`<section class="card studio-empty"><h2>Add your first ${noun}</h2><p>${help[tab]}</p>${actionBtn('new','+ Add '+noun,'class="primary"')}</section>`);
   return;
 }
 const products=cat.products,live=products.filter(x=>x.active&&!x.details.ingredient);
 s.selected=new Set();
 body.innerHTML=`<div class="metrics">${cell('On sale',live.length,products.length+' items in your catalog')}
 ${cell('Low or empty',products.filter(x=>x.active&&x.low).length,branch?'Selected branch':'At one or more branches')}
 ${cell('Below cost',live.filter(x=>!x.details.variable&&Number(x.price_cents)/(1+(x.details.rate||0)/10000)<itemCost(x)).length,'At current unit costs')}</div>
 <section class="card"><div class="studio-tools"><input type="search" id="catalog-filter" placeholder="Name, SKU, barcode or group" aria-label="Search catalog" value="${esc(s.term)}">
 <select id="item-category" aria-label="Category">${opt(cat.categories,s.category,'All categories')}</select>
 <select id="item-status" aria-label="Stock and status">${optionList({'':'Any status',active:'On sale',ingredient:'Ingredients only',recipe:'Recipes',low:'Low or empty',empty:'Out of stock',negative:'Below cost',archived:'Archived'},s.filter)}</select></div>
 <div id="bulk-items"></div><div id="item-results"></div></section>`;
 R('#catalog-filter').oninput=e=>{s.term=e.target.value;s.page=0;showItems()};
 R('#item-category').onchange=e=>{s.category=e.target.value;s.page=0;showItems()};
 R('#item-status').onchange=e=>{s.filter=e.target.value;s.page=0;showItems()};
 showItems();
}
function filteredItems(){
 const s=libraryState;
 const value=p=>({name:p.name,sku:p.sku,category:categoryName(p),price:+p.price_cents,cost:itemCost(p),margin:parseFloat(itemMargin(p))||0,stock:p.onHand})[s.sort];
 return cat.products.filter(p=>!s.category||s.category===p.category_id).filter(p=>!s.term||[p.name,p.sku,p.details.barcode,p.variant_group].some(t=>t?.toLowerCase().includes(s.term.toLowerCase().trim())))
  .filter(p=>!s.filter||({active:p.active&&!p.details.ingredient,ingredient:p.details.ingredient,recipe:p.details.recipe?.length,low:p.low,empty:p.track_stock&&p.onHand<=0,archived:!p.active,negative:parseFloat(itemMargin(p))<0})[s.filter])
  .sort((x,y)=>(s.desc?-1:1)*(typeof value(x)==='number'?value(x)-value(y):String(value(x)).localeCompare(String(value(y)),'en',{numeric:true})));
}
function showItems(){
 const s=libraryState,rows=filteredItems();
 s.page=Math.min(s.page,Math.max(0,Math.ceil(rows.length/s.size)-1));
 const items=rows.slice(s.page*s.size,(s.page+1)*s.size);
 const head=Object.entries({name:'Item',sku:'SKU',category:'Category',price:'Price',cost:'Cost',margin:'Margin',stock:'On hand'}).map(([k,label])=>`<button class="studio-sort" data-sort-item="${k}">${label} ${s.sort===k?s.desc?'↓':'↑':''}</button>`);
 R('#item-results').innerHTML=items.length?studioTable(['<input type="checkbox" aria-label="Select this page" id="check-page">',...head,'Status',''],items.map(p=>[
  `<input type="checkbox" aria-label="Select ${esc(p.name)}" data-mark="${p.id}" ${s.selected.has(p.id)?'checked':''}>`,
  `<div class="item-label">${thumb(p.details,p.color)}<b>${esc(p.name)}<small>${esc(p.details.ingredient?'Ingredient · stock only':p.variant_group)}</small></b></div>`,esc(p.sku),esc(categoryName(p)),p.details.ingredient?'—':p.details.variable?'At sale':money(p.price_cents),money(itemCost(p)),
  `<b class="${parseFloat(itemMargin(p))<0?'loss':''}">${itemMargin(p)}</b>`,p.track_stock?p.onHand+' '+(p.details.unit||'each'):'—',`<span class="pill ${p.low||!p.active?'bad':''}">${statusOf(p)}</span>`,
  '<div class="op-tools">'+actionBtn('edit','Edit','data-id="'+p.id+'"')+(p.details.ingredient?'':actionBtn('duplicate','Duplicate','data-id="'+p.id+'"'))+'</div>']))+pager(s,rows.length,'items'):empty(cat.products.length?'No matches. Change your filters.':'Your catalog is ready. Start by adding an item.');
 const update=()=>{
   if(R('#check-page'))R('#check-page').checked=items.every(p=>s.selected.has(p.id));
   R('#bulk-items').innerHTML=s.selected.size?`<div class="op-tools"><b>${s.selected.size} selected</b>${actionBtn('bulk','Change category or availability')}${actionBtn('unmark','Clear')}</div>`:'';
 };
 update();
 R('#item-results').onchange=e=>{
   const el=e.target;
   if(el.id==='items-size'){s.size=+el.value;s.page=0;return showItems()}
   if(el.id==='check-page'){for(const p of items)s.selected[el.checked?'add':'delete'](p.id);return showItems()}
   if(el.dataset.mark){s.selected[el.checked?'add':'delete'](el.dataset.mark);update()}
 };
}
function stockOption(o){
 const items=cat.products.filter(x=>x.active&&x.track_stock).map(p=>({id:p.id,name:p.name+' · '+p.sku}));
 return `<details class="use-option" ${o.use?'open':''}><summary>Ingredient use${o.use?' · linked':' (optional)'}</summary>
 <div class="editor-grid"><label>Consume<select name="use">${opt(items,o.use?.product,'No stock change')}</select></label>
 <label>Replace entire base portion<select name="replace">${opt(items,o.use?.replace,'Add to recipe')}</select></label>
 ${box('useQty','Quantity per item',o.use?measured(o.use.qty*measureFactor(productBy(o.use.product).details.unit,measureUnit(productBy(o.use.product).details.unit))):'','number','placeholder="Quantity"')}
 <label>Unit<select name="useUnit"></select></label></div>
 <small class="muted" data-use-help></small></details>`;
}
function refreshUse(row){
 const pick=n=>R('[name='+n+']',row);
 const item=productBy(pick('use').value),stock=item?.details.unit||'each',unit=pick('useUnit'),field=pick('useQty');
 if(unit.dataset.stock!==stock){
   unit.innerHTML=optionList(portionOptions(stock),measureUnit(stock));unit.dataset.stock=stock;
 }
 const factor=measureFactor(stock,unit.value);
 field.required=!!item;field.disabled=unit.disabled=pick('replace').disabled=!item;
 field.min=field.step=stock==='each'?'1':String(.001*factor);field.max=String(9999*factor);
 const qty=measured(Number(field.value)/factor);
 R('[data-use-help]',row).textContent=item?'Ingredient cost · '+money(ingredientRate(item)*qty)+' per item. Only enter additional costs above.':'Choose a tracked item to deduct stock with this option.';
 return item?{product:item.id,qty,replace:pick('replace').value||null}:undefined;
}
function editRule(id){
 const tab=libraryState.tab,category=tab==='categories',modifier=tab==='modifier',r=(category?cat.categories:cat.rules).find(x=>x.id===id),d=r?.settings||{};
 const option=o=>`<div class="choice-row">${box('choice','Option',o.name,'text','required maxlength="60"')}${cashBox('price','Add ₱',(o.price||0)/100,'required')}${cashBox('cost','Other cost ₱',(o.cost||0)/100,'required')}<div class="move-choice"><button type="button" aria-label="Move up" data-up>↑</button><button type="button" aria-label="Move down" data-down>↓</button><button type="button" aria-label="Remove option" data-remove>×</button></div>${stockOption(o)}</div>`;
 const body=box('name','Name',r?.name,'text','required maxlength="80"')+(category?box('color','Category color',r?.color||'#176cbd','color')+categoryPalette()+artPicker('category')+(r?'':tick('addFirst','Add an item after saving')):
  tick('active','Enabled',r?.active!==false)+(modifier?`<div class="op-tools">${tick('required','Require a choice',d.required)}${tick('multiple','Allow multiple options',d.multiple)}</div>
  <div id="option-set">${(d.options||[{},{}]).map(option).join('')}</div><button type="button" id="append-option">+ Add option</button>
  <p class="small muted">Link an ingredient to add a shot or swap milk. Swaps remove the full original portion. Assign linked groups only to compatible items sold by piece.</p>`:
  `<label>Discount type<select name="type">${optionList({percent:'Percentage',fixed:'Fixed amount in PHP'},d.type)}</select></label>
  ${cashBox('value','Value · leave blank to enter at sale',d.value==null?'':d.type==='percent'?d.value:d.value/100)}${tick('restricted','Require restricted discount access',d.restricted)}
  ${cashBox('minimum','Minimum spend (PHP)',(d.minimum||0)/100,'required')}
  <div class="editor-grid">${box('start','Starts',d.start,'date')}${box('end','Ends',d.end,'date')}</div><p class="small muted">Optional dates use Philippine time. Only one discount applies per ticket.</p>`));
 const dlg=retailDialog((r?'Edit ':'Add ')+(category?'category':tab),body,async (b,f)=>{
   const options=modifier?[...f.querySelectorAll('.choice-row')].map(row=>({name:R('[name=choice]',row).value,price:cents(R('[name=price]',row).value),cost:cents(R('[name=cost]',row).value),use:refreshUse(row)})):undefined;
   if(f.querySelector('[data-working]'))throw Error('Wait for the image to finish.');
   const payload=category?{name:b.name,color:b.color,id,photo:categoryArt()}:{id,kind:tab,revision:r?.revision,name:b.name,active:!!b.active,required:!!b.required,multiple:!!b.multiple,options,type:b.type,restricted:!!b.restricted,value:b.value===''?null:b.type==='percent'?Number(b.value):cents(b.value),minimum:cents(b.minimum),start:b.start,end:b.end};
   await api(category?'/categories':'/rules',r?'PATCH':'POST',payload);
   if(category&&b.addFirst){
     await loadCatalog();
     libraryState={...newList(),category:cat.categories.find(c=>c.name===b.name.trim())?.id||''};
     editItem();
   }else await reload();
   toast('Saved '+b.name);
 });
 const categoryArt=category?bindArtwork(dlg,'category',r?.photo,R('[name=name]',dlg)):null;
 if(modifier){
   dlg.querySelectorAll('.choice-row').forEach(refreshUse);
   R('#option-set').oninput=e=>{const row=e.target.closest('.choice-row');if(row)refreshUse(row)};
   R('#append-option').onclick=()=>{
     R('#option-set').insertAdjacentHTML('beforeend',option({}));
     refreshUse(R('.choice-row:last-child',dlg));
   };
   dlg.onclick=e=>{
     const row=e.target.closest('.choice-row');if(!row)return;
     if(e.target.hasAttribute('data-remove'))row.remove();
     if(e.target.hasAttribute('data-up'))row.previousElementSibling?.before(row);
     if(e.target.hasAttribute('data-down'))row.nextElementSibling?.after(row);
   };
 }else if(!category){
   const type=R('[name=type]',dlg),v=R('[name=value]',dlg);
   type.onchange=()=>{v.min=type.value==='percent'?1:0.01;v.step=type.value==='percent'?1:0.01;v.max=type.value==='percent'?100:1000000};
   type.onchange();
 }
}
function editItem(key,copy=false){
 const original=productBy(key);
 if(original?.details.ingredient)return editIngredient(original);
 const p=copy?{...original,sku:'',name:'',details:{...original.details,barcode:''}}:original,d=p?.details||{},sku=()=>{let n=10001;while(cat.products.some(x=>x.sku===String(n)||x.details.barcode===String(n)))n++;return String(n)};
 if(copy){key=undefined;p.sku=sku()}
 if(copy==='duplicate'){p.name=original.name.slice(0,112)+' (copy)';p.variant_group=''}
 let photo=d.photo||'';
 const components=()=>cat.products.filter(x=>x.id!==key&&x.active&&x.track_stock).map(x=>({id:x.id,name:x.name+' · '+x.sku}));
 const part=o=>recipeRow(components(),o);
 const mods=productRules('modifier');
 const other=cat.products.filter(x=>x.id!==key&&!x.details.ingredient);
 content().innerHTML=page(copy==='duplicate'?'Duplicate item':copy?'Add variant':p?'Edit item':'Add item','Your saved changes apply to all branches.',actionBtn('cancel','Back to items'))+
 `<form id="item-editor"><div class="studio">
 <section class="card"><h2>Item details</h2><div class="editor-grid">
 ${box('name','Item name',p?.name,'text','required maxlength="120" placeholder="e.g. House blend"')}
 <label>Category<select name="category" required>${opt(cat.categories,p?.category_id||libraryState.category,'Choose category')}<option value="new">+ Create category</option></select></label>
 ${box('newCategory','New category','','text','maxlength="120"')}
 <div id="quick-art">${artPicker('quick')}</div>
 ${box('sku','SKU',p?.sku||sku(),'text','required maxlength="80"')}
 ${box('barcode','Barcode',d.barcode,'text','maxlength="80" placeholder="Scan or enter code"')}</div>
 <label>Description<textarea name="description" rows="2" maxlength="600" placeholder="Notes shown in the item details at checkout">${esc(d.description)}</textarea></label>
 ${tick('active','Available for sale',p?.active!==false)}</section>
 <section class="card"><h2>Pricing & inventory</h2><div class="editor-grid">
 <label>Sell by<select name="unit">${optionList({each:'Piece',kg:'Weight · kg',g:'Weight · g',L:'Volume · L',ml:'Volume · ml',m:'Length · m'},d.unit)}</select></label>
 ${cashBox('price','Price per unit (PHP)',p?p.price_cents/100:'','placeholder="Blank for price at checkout"')}
 ${cashBox('cost','Unit cost (PHP)',p?p.cost_cents/100:0,'required')}
 <label>Inventory & costing<select name="inventory">${optionList({tracked:'Track stock',none:'Do not track',recipe:'Recipe / bundle'},d.recipe?.length?'recipe':p&&!p.track_stock?'none':'tracked')}</select></label></div>
 <small id="recipe-hint" class="muted">Making drinks or food? Choose Recipe / bundle under Inventory & costing to calculate ingredient costs.</small>
 <div id="bundle">
 <h3>Recipe & batch yield</h3>
 ${box('batch','Servings per batch',d.batch||1,'number','min="1" max="9999" step="1" required')}
 <p class="small muted">Enter the full batch quantities. Leave servings at 1 for a single drink. Costs and deductions below are per serving.</p>
 <div id="component-list">${(d.recipe||[]).map(o=>part({...o,qty:o.qty*(d.batch||1)})).join('')}</div>
 <div class="op-tools"><button type="button" id="more-parts">+ Use existing</button><button type="button" id="new-ingredient">+ New ingredient</button></div>
 ${cashBox('extraCost','Other cost per item (PHP)',(d.extraCost||0)/100,'placeholder="0.00"')}
 <small class="muted">For prep or packaging without stock tracking. Count each cost once.</small>
 <div class="recipe-totals" aria-live="polite">
 <div class="bill-row"><span>Ingredients</span><b id="recipe-parts"></b></div>
 <div class="bill-row"><span>Total cost per item</span><b id="recipe-total"></b></div>
 <div class="bill-row"><span>Gross profit before discounts</span><b id="recipe-profit"></b></div>
 </div></div>
 <div id="yield-info" hidden><button type="button" id="check-yield">Check servings in stock</button><div id="yield-result" class="small" aria-live="polite"></div></div>
 <div class="recipe-totals pricing-goal">
 ${cashBox('marginGoal','Target gross margin (%)',d.target==null?'':d.target/100,'max="99.99" placeholder="Optional"')}
 <div class="bill-row"><span>Suggested price</span><strong id="price-advice">—</strong></div>
 <div class="small" id="margin-message" aria-live="polite"></div>
 <button type="button" id="use-advice" hidden>Use suggested price</button></div>
 <details ${d.taxName?'open':''}><summary>Included tax · optional</summary><div class="editor-grid">${box('taxName','Tax label',d.taxName,'text','maxlength="50"')}${cashBox('rate','Rate (%)',(d.rate||0)/100,'max="100"')}</div><p class="small muted">The rate is already included in the entered price. Leave blank if unassigned.</p></details></section>
 <section class="card"><h2>Variants & choices</h2>${box('group','Variant group',p?.variant_group,'text','maxlength="80" placeholder="Group items like small and large"')}
 <p class="small muted">Items in the same group and category share a register tile. Save and add a variant to reuse these settings.</p>
 <h3>Modifier groups</h3><div class="extras">${mods.map(m=>tick('modifier',m.name+(!m.active?' · Paused':''),d.modifiers?.includes(m.id),m.id)).join('')||'<p class="muted small">Create reusable choices under Items → Modifiers.</p>'}</div>
 <details ${p?.extras?.length?'open':''}><summary>Separate add-on items</summary><div class="extras">${other.filter(x=>!x.details.variable&&!rulesFor(x).length&&(x.details.unit||'each')==='each'||p?.extras.includes(x.id)).map(x=>tick('extra',x.name+' · '+money(x.price_cents),p?.extras.includes(x.id),x.id)).join('')}</div></details></section>
 </div><div class="studio editor-side"><section class="card"><h2>Register preview</h2><div id="tile-preview"></div><div class="bill-row"><span>Unit margin</span><strong id="preview-margin"></strong></div>
 <div class="editor-grid">${box('color','Tile color',p?.color||'#3156cd','color')}<label>Shape<select name="shape">${optionList({square:'Square',circle:'Circle',diamond:'Diamond',hexagon:'Hexagon'},d.shape)}</select></label></div>
 ${artPicker('item')}</section>
 <section class="card"><div role="alert" class="op-error"></div><button class="primary" type="submit">Save item</button>
 <button type="submit" value="another">Save & add another</button><button type="submit" value="variant">Save & add variant</button>${actionBtn('cancel','Cancel')}</section></div></form>`;
 const form=R('#item-editor'),el=form.elements,notice=R('.op-error',form);
 if(!cat.categories.length){el.category.value='new';el.newCategory.value='General'}
 if(d.variable)el.price.value='';
 const recipe=()=>[...form.querySelectorAll('.part-row')].map(row=>readPortion(row,Math.max(1,+el.batch.value||1)));
 let estimateRevision=0;
 R('#check-yield').onclick=async()=>{
   const result=R('#yield-result'),ticket=++estimateRevision;
   const rows=recipe();
   if(!rows.length||!el.batch.checkValidity()||rows.some(o=>!o.product||!o.qty)||new Set(rows.map(o=>o.product)).size!==rows.length||form.querySelector('.part-row :invalid')){
     result.textContent='Check ingredient quantities, duplicates and batch size first.';return;
   }
   result.textContent='Checking stock…';
   try{
     const balances=await api('/balances');
     if(ticket!==estimateRevision)return;
     const amounts=new Map(balances.map(p=>[p.branch_id+p.id,Math.round(p.stock*1000)]));
     result.innerHTML=cat.branches.filter(x=>!branch||branch===x.id).map(x=>{
       const limiting=rows.map(o=>({name:productBy(o.product)?.name,count:Math.floor((amounts.get(x.id+o.product)||0)/Math.round(o.qty*1000))})).sort((a,b)=>a.count-b.count)[0];
       return `<p><b>${esc(x.name)} · ${limiting.count} servings</b> · Limited by ${esc(limiting.name)}</p>`;
     }).join('')||'Add a branch to check stock.';
   }catch(e){if(ticket===estimateRevision)result.textContent=e.message}
 };
 R('#use-advice').onclick=()=>{el.price.value=(+R('#use-advice').dataset.amount/100).toFixed(2);update()};
 let manualCost=d.recipe?.length?'0':el.cost.value,manualUnit=el.unit.value;
 function update(){
   const isNew=el.category.value==='new',bundle=el.inventory.value==='recipe';
   el.newCategory.closest('label').hidden=!isNew;el.newCategory.required=isNew;
   if(!el.cost.readOnly){manualCost=el.cost.value;manualUnit=el.unit.value}
   estimateRevision++;R('#yield-result').textContent='';R('#yield-info').hidden=!bundle;
   R('#recipe-hint').hidden=bundle;R('#bundle').hidden=!bundle;el.cost.readOnly=bundle;
   R('#bundle').querySelectorAll('input,select').forEach(x=>x.disabled=!bundle);
   if(bundle){
     el.unit.value='each';
     const parts=Math.round(recipe().reduce((sum,r)=>sum+r.qty*ingredientRate(productBy(r.product)),0));
     const total=parts+cents(el.extraCost.value);
     el.cost.value=(total/100).toFixed(2);
     const price=cents(el.price.value),profit=Math.round(price/(1+cents(el.rate.value)/10000))-total;
     R('#recipe-parts').textContent=money(parts);
     R('#recipe-total').textContent=money(total);
     R('#recipe-profit').textContent=el.price.value===''?'Price at sale':money(profit)+' · '+marginPct(price,total,cents(el.rate.value));
     R('#recipe-profit').classList.toggle('loss',el.price.value!==''&&profit<0);
   }else if(el.unit.disabled){el.cost.value=manualCost;el.unit.value=manualUnit}
   el.unit.disabled=bundle;
   const price=el.price.value,variable=price==='';
   const goal=el.marginGoal.value,netShare=1/(1+cents(el.rate.value)/10000),available=netShare-Number(goal)/100;
   const amount=Math.ceil(cents(el.cost.value)/available-1e-8);
   const valid=goal!==''&&available>0&&amount>0&&amount<=100000000;
   const below=valid&&!variable&&cents(price)<amount;
   const hint=R('#margin-message');
   hint.textContent=goal===''?'Enter a target to calculate a selling price.':available<=0?'Lower the target for this tax rate.':!valid?'Check your cost and target.':(below?'Below target. ':'')+'Includes assigned tax, before modifiers and discounts.';
   hint.classList.toggle('loss',below);
   R('#price-advice').textContent=valid?money(amount):'—';
   R('#use-advice').hidden=!valid||cents(price)===amount;R('#use-advice').dataset.amount=amount;
   R('#preview-margin').textContent=variable?'Variable':marginPct(cents(price),cents(el.cost.value),cents(el.rate.value));
   R('#new-ingredient').disabled=R('#more-parts').disabled=form.querySelectorAll('.part-row').length>=30;
   R('#quick-art').hidden=!isNew;
   R('#tile-preview').innerHTML=`<div class="merch" style="--item:${esc(el.color.value)}">${thumb({photo,shape:el.shape.value},el.color.value)}
    <strong>${esc(el.namedItem('name').value||'Your item')}</strong><span>${variable?'Price at sale':money(cents(price))} / ${el.unit.value}</span></div>`;
 }
 form.oninput=update;
 form.onchange=update;
 function addPart(product){
   if(form.querySelectorAll('.part-row').length>=30){toast('Maximum 30 ingredients per item');return}
   R('#component-list').insertAdjacentHTML('beforeend',part({product}));update();
   R('.part-row:last-child '+(product?'input':'select'),form).focus();
 }
 R('#more-parts').onclick=()=>addPart();
 R('#new-ingredient').onclick=()=>editIngredient(null,id=>{
   if(!form.isConnected)return;
   const category=el.category.value;
   el.category.innerHTML=opt(cat.categories,category,'Choose category')+'<option value="new">+ Create category</option>';
   el.category.value=category;
   for(const pick of form.querySelectorAll('[name=component]'))pick.innerHTML=opt(components(),pick.value,'Choose tracked item');
   addPart(id);
 });
 form.onclick=e=>{if(e.target.hasAttribute('data-remove')){e.target.closest('.part-row').remove();update()}};
 const quickArt=bindArtwork(form,'quick','',el.newCategory);
 bindArtwork(form,'item',photo,el.namedItem('name'),value=>{photo=value;update()});
 update();
 form.onsubmit=async e=>{
   e.preventDefault();
   if(form.querySelector('[data-working]')||form.working)return;
   const variant=e.submitter?.value==='variant',b=fields(form),data=new FormData(form);
   notice.textContent='';form.working=true;
   try{
     if(variant&&!b.group.trim())throw Error('Enter a shared variant group first.');
     if(b.inventory==='recipe'){
       const rows=recipe();
       if(!rows.length)throw Error('Add at least one ingredient to the recipe.');
       if(new Set(rows.map(x=>x.product)).size!==rows.length)throw Error('Combine duplicate ingredients in a single row.');
     }
     if(b.category==='new'){
       await api('/categories','POST',{name:b.newCategory,color:b.color,photo:quickArt()});
       await loadCatalog();b.category=cat.categories.find(x=>x.name===b.newCategory.trim()).id;
       el.category.add(new Option(b.newCategory,b.category));el.category.value=b.category;update();
     }
     const saved=await api('/products',key?'PATCH':'POST',{id:key,category:b.category,sku:b.sku,name:b.name,price:cents(b.price),cost:cents(b.cost),group:b.group,color:b.color,active:!!b.active,track:b.inventory==='tracked',extras:data.getAll('extra'),
      details:{target:b.marginGoal===''?null:cents(b.marginGoal),batch:+b.batch||1,description:b.description,barcode:b.barcode,unit:b.unit||'each',variable:b.price==='',extraCost:cents(b.extraCost||0),recipe:b.inventory==='recipe'?recipe():[],photo,shape:b.shape,modifiers:data.getAll('modifier'),taxName:b.taxName,rate:cents(b.rate)}});
     libraryState=newList();await loadCatalog();
     if(view!=='catalog')return;
     if(variant)editItem(saved.id,true);else if(e.submitter?.value==='another'){libraryState.category=b.category;editItem()}else await itemLibrary(version);
     window.scrollTo(0,0);toast('Item saved');
   }catch(err){notice.textContent=err.message;notice.scrollIntoView({block:'center'})}
   finally{form.working=false}
 };
 window.scrollTo(0,0);form.elements.namedItem('name').focus({preventScroll:true});
}

const csvColumns=['Name','SKU','Category','Price','Cost','Barcode','Unit','Track','Group','Description','Active','Tax name','Tax percent'];
function parseCatalog(text,columns=csvColumns){
 const rows=[];let row=[],field='',quoted=false;
 for(let i=0;i<text.length;i++){
   const c=text[i];
   if(c==='"'){
     if(quoted&&text[i+1]==='"'){field+='"';i++}else quoted=!quoted;
   }else if(!quoted&&c===','){row.push(field.trim());field=''}
   else if(!quoted&&(c==='\n'||c==='\r')){row.push(field.trim());if(row.some(Boolean))rows.push(row);row=[];field=''}
   else field+=c;
 }
 row.push(field.trim());if(row.some(Boolean))rows.push(row);
 if(quoted||rows.shift()?.join('|')!==columns.join('|'))throw Error('Use the template column headings in the same order.');
 if(!rows.length||rows.length>150)throw Error('Import 1–150 rows per file.');
 if(columns!==csvColumns)return rows;
 const codes=new Set(cat.products.flatMap(p=>[p.sku,p.details.barcode]).filter(Boolean));
 return rows.map((cells,index)=>{
   const [name,sku,category,price,cost,barcode,unit,track,group,description,active,taxName,rate]=cells;
   const catId=cat.categories.find(c=>c.name===category)?.id;
   const fail=msg=>{throw Error('Row '+(index+2)+' · '+msg)};
   if(cells.length!==csvColumns.length||!name||!sku||!catId)fail('Check the item name, SKU and existing category.');
   if(codes.has(sku)||barcode&&codes.has(barcode))fail('Duplicate SKU or barcode.');
   codes.add(sku);if(barcode)codes.add(barcode);
   if(!units.includes(unit||'each')||![price,cost,rate].every(x=>!x||/^\d+(\.\d{1,2})?$/.test(x))||![track,active].every(x=>/^(yes|no)$/i.test(x)))fail('Check unit, amounts and yes/no values.');
   return {name,sku,category:catId,price:cents(price),cost:cents(cost),track:track.toLowerCase()==='yes',active:active.toLowerCase()==='yes',group,details:{barcode,description,unit:unit||'each',variable:price==='',taxName,rate:cents(rate)}};
 });
}
function importItems(){
 let rows;
 const dlg=retailDialog('Import new items',`<p>Use existing category names and unique SKUs. Upload up to 150 rows. Blank prices prompt at checkout. Photos, recipes and modifiers are managed in the editor.</p>
 <button type="button" id="csv-template">Get CSV template</button><label>CSV file<input type="file" required accept=".csv" id="csv-upload"></label><div id="csv-preview"></div>`,async()=>{
   if(!rows)throw Error('Choose a valid file first.');
   if(new TextEncoder().encode(JSON.stringify(rows)).length>250000)throw Error('Split this file into smaller batches.');
   await api('/products/import','POST',{rows});libraryState=newList();await reload();toast(rows.length+(rows.length===1?' item imported':' items imported'));
 },'Import items');
 R('#csv-template').onclick=()=>downloadRows([csvColumns,['Sample','SKU-001',cat.categories[0]?.name||'Category','99','40','','each','yes','','','yes','','']],'ezermate-template.csv');
 R('#csv-upload').onchange=async e=>{
   rows=null;R('#csv-preview').textContent='';R('.op-error',dlg).textContent='';
   const file=e.target.files[0];if(!file)return;
   try{
     if(file.size>250000)throw Error('File is too large. Use a smaller batch.');
     const parsed=parseCatalog(await file.text());if(file!==e.target.files[0])return;
     rows=parsed;
     R('#csv-preview').innerHTML='<b>'+rows.length+' new items</b>'+table(['Name','SKU','Price'],rows.map(p=>[esc(p.name),esc(p.sku),p.details.variable?'At sale':money(p.price)]));
   }catch(err){R('.op-error',dlg).textContent=err.message}
 };
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('button');if(!btn||view!=='catalog'||!isAdmin()||platform)return;
 const s=libraryState,a=btn.dataset;
 if(a.itemTab){s.tab=a.itemTab;catalogView()}
 if(a.sortItem){s.desc=s.sort===a.sortItem?!s.desc:false;s.sort=a.sortItem;s.page=0;showItems()}
 if(a.itemsPage){s.page+=+a.itemsPage;showItems()}
 switch(a.library){
 case 'cancel':catalogView();break;
 case 'template':chooseTemplate();break;
 case 'duplicate':editItem(a.id,'duplicate');break;
 case 'ingredient':editIngredient();break;
 case 'in-category':libraryState={...newList(),category:a.id};editItem();break;
 case 'new':case 'edit':s.tab==='list'?editItem(a.id):editRule(a.id);break;
 case 'browse':libraryState={...newList(),category:a.id};catalogView();break;
 case 'unmark':s.selected.clear();showItems();break;
 case 'bulk':retailDialog('Update '+s.selected.size+' items',`<label>Category<select name="category">${opt(cat.categories,'','Keep current')}</select></label>
 <label>Availability<select name="active"><option value="">Keep current</option><option value="yes">Available</option><option value="no">Archive</option></select></label>`,async b=>{
   await api('/products/bulk','PATCH',{ids:[...s.selected],category:b.category,active:b.active?b.active==='yes':undefined});await reload();
 });break;
 case 'import':importItems();break;
 case 'export':downloadRows([csvColumns,...filteredItems().map(p=>[p.name,p.sku,categoryName(p),p.details.variable?'':p.price_cents/100,itemCost(p)/100,p.details.barcode||'',p.details.unit||'each',p.track_stock?'yes':'no',p.variant_group,p.details.description||'',p.active?'yes':'no',p.details.taxName||'',(p.details.rate||0)/100])],'ezermate-items-'+day()+'.csv');break;
 }
});
async function itemLibrary(token){
 const rows=branch?[]:await api('/balances');
 if(token!==version)return;
 const totals=new Map();
 for(const r of rows){
   const s=totals.get(r.id)||{qty:0,low:false,count:0};
   s.qty+=+r.stock;if(Number(r.stock)<=Number(r.low_threshold)){s.count++;s.low=true}totals.set(r.id,s);
 }
 for(const p of cat.products){
   p.onHand=branch?Number(p.stock):Number((totals.get(p.id)?.qty||0).toFixed(3));
   p.alertCount=totals.get(p.id)?.count||0;
   p.low=p.track_stock&&(branch?p.onHand<=+p.low_threshold:totals.get(p.id)?.low||false);
 }
 catalogView();
}
