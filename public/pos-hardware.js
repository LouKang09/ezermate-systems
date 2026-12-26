/* Register-local settings. USB devices remain in memory for the selected workspace. */
(() => {
'use strict';
const modes=['browser','usb','rawbt'];
const defaults={mode:'browser',width:80,drawer:'off',automatic:false};
const key=id=>'ezermate:hardware:'+id;
function settings(id){
  let value;
  try {value=JSON.parse(localStorage.getItem(key(id)))} catch {}
  if(!value || !modes.includes(value.mode))return {...defaults};
  return {
    mode:value.mode,width:value.width===58?58:80,
    drawer:value.mode!=='browser' && ['2','5'].includes(value.drawer)?value.drawer:'off',
    automatic:value.mode==='usb' && value.automatic===true
  };
}

// Only generated formatting can contain line breaks. Never copy control bytes from a catalog.
function clean(v,raw){
  const text=String(v??'').replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g,' ').trim();
  return raw?text.replaceAll('₱','PHP ').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^ -~]/g,'?'):text;
}
function format(r,width,raw=false){
  const columns=width===58?32:42;
  const currency=v=>(raw?'PHP ':'₱')+(Number(v)/100).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
  const output=[];
  const rule=()=>output.push('-'.repeat(columns));
  function line(value,center=false){
    let str=clean(value,raw);
    while(str.length>columns){
      const split=str.lastIndexOf(' ',columns);
      const end=split>columns/2?split:columns;
      output.push(str.slice(0,end));
      str=str.slice(end).trimStart();
    }
    output.push((center?' '.repeat(Math.floor((columns-str.length)/2)):'')+str);
  }
  function pair(label,value){
    const amount=clean(value,raw),left=clean(label,raw);
    if(left.length+amount.length>=columns){line(left);line(amount.padStart(columns));return}
    output.push(left+amount.padStart(columns-left.length));
  }
  line(r.business,true);line(r.branch,true);rule();
  line(r.test?'PRINTER TEST - NO SALE':'SALES RECEIPT',true);
  if(!r.test)line(r.id);
  line(new Date(r.created_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'}));
  if(r.dining)line(r.dining,true);line('Cashier: '+r.cashier);rule();
  for(const item of r.items){
    line(item.name);
    for(const option of item.options||[])line('  + '+option);
    pair(Number(item.qty)+(item.unit&&item.unit!=='each'?' '+item.unit:'')+' x '+currency(item.unit_cents),currency(item.amount??Number(item.qty)*Number(item.unit_cents)));
  }
  rule();
  if(r.returned_at)line('*** REFUNDED ***',true);
  if(Number(r.discount_cents))pair('Discount','-'+currency(r.discount_cents));
  if(Number(r.redeemed))pair('Points used','-'+currency(r.redeemed*100));
  if(Number(r.earned))pair('Points earned',String(r.earned));
  if(Number(r.included_tax))pair('Included tax',currency(r.included_tax));
  pair('TOTAL',currency(r.total_cents));pair('Payment',r.payment);
  if(r.payment==='CASH'){
    pair('Tender',currency(r.tender_cents));
    pair('Change',currency(Number(r.tender_cents)-Number(r.total_cents)));
  }
  rule();line(r.test?'Check alignment and paper width':r.footer||'Thank you!',true);
  return output.join('\n');
}
function encode(r,prefs,kick){
  const bytes=r?new TextEncoder().encode(format(r,prefs.width,true)+'\n\n\n\n'):[];
  const pulse=kick && ['2','5'].includes(prefs.drawer)?[27,112,prefs.drawer==='5'?1:0,50,200]:[];
  return new Uint8Array([27,64,...pulse,...bytes]);
}
function rawIntent(bytes){
  let binary='';
  for(const value of bytes)binary+=String.fromCharCode(value);
  return 'intent:base64,'+btoa(binary)+'#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;';
}
let device=null,workspace=null;
function clear(){
  device=null;workspace=null;
  document.getElementById('receipt-dialog')?.remove();
  document.querySelector('.receipt-print')?.remove();
}
async function selectPrinter(id){
  if(!navigator.usb)throw Error('Direct USB is unavailable. Use browser printing or RawBT on Android.');
  const selected=await navigator.usb.requestDevice({filters:[{classCode:7}]});
  device=selected;
  workspace=id;
  return selected;
}
const connected=id=>workspace===id?device:null;
navigator.usb?.addEventListener('disconnect',e=>{
  if(device===e.device){
    device=null;workspace=null;
    const status=document.querySelector('#hardware-form .hw-message');
    if(status)status.textContent='Printer disconnected. Select the USB printer again.';
  }
});
function findPort(configuration){
  for(const face of configuration.interfaces){
    for(const alt of face.alternates){
      if(alt.interfaceClass!==7)continue;
      const endpoint=alt.endpoints.find(ep=>ep.type==='bulk' && ep.direction==='out');
      if(endpoint)return {face:face.interfaceNumber,alt:alt.alternateSetting,endpoint:endpoint.endpointNumber};
    }
  }
}
let busy=false;
async function usbWrite(printer,bytes,beforeWrite){
  if(busy)throw Error('Printer is busy. Wait for the current job to finish.');
  busy=true;
  try {
    await printer.open();
    const config=[printer.configuration,...printer.configurations].find(c=>c && findPort(c));
    if(!config)throw Error('Select a USB printer with a writable printer interface.');
    if(printer.configuration?.configurationValue!==config.configurationValue)await printer.selectConfiguration(config.configurationValue);
    const port=findPort(config);
    await printer.claimInterface(port.face);
    if(printer.configuration.interfaces.find(i=>i.interfaceNumber===port.face)?.alternate.alternateSetting!==port.alt){
      await printer.selectAlternateInterface(port.face,port.alt);
    }
    beforeWrite();
    // A failed transfer may have reached the printer. Never replay a job automatically.
    for(let i=0;i<bytes.length;i+=1024){
      const part=bytes.subarray(i,i+1024);
      const result=await printer.transferOut(port.endpoint,part);
      if(result.status!=='ok'||result.bytesWritten!==part.length)throw Error('Incomplete USB transfer.');
    }
  } finally {
    if(printer.opened)await printer.close().catch(()=>{});
    busy=false;
  }
}
function printBrowser(r,width){
  document.querySelector('.receipt-print')?.remove();
  const paper=document.createElement('pre');
  paper.className='receipt-print roll-'+width;
  paper.textContent=format(r,width);
  document.body.append(paper);
  window.addEventListener('afterprint',()=>paper.remove(),{once:true});
  window.print();
}
// Device hand-off happens on a user gesture for pairing and Android app launches.
async function send(id,prefs,r,kick,mark,automatic=false){
  if(prefs.mode==='browser'){
    if(kick||!r)throw Error('A direct ESC/POS connection is required for the drawer.');
    printBrowser(r,prefs.width);
    return 'Choose the matching paper roll in the print dialog.';
  }
  const bytes=encode(r,prefs,kick);
  if(prefs.mode==='rawbt'){
    if(!/android/i.test(navigator.userAgent))throw Error('RawBT requires Android. Choose USB or browser printing.');
    mark();
    window.location.href=rawIntent(bytes);
    return 'Check the RawBT app and printer. Delivery is not confirmed.';
  }
  if(automatic&&!connected(id))throw Error('USB printer disconnected. Tap the print button to select a printer.');
  const printer=connected(id)||await selectPrinter(id);
  try{
    await usbWrite(printer,bytes,mark);
    return 'USB command sent. Check the printer'+(kick?' and drawer':'')+'.';
  }catch(e){
    if(printer===device && !busy)device=null;
    throw Error('USB printing failed. Check the cable and printer access, or use browser printing.');
  }
}
function explain(error){
  return error.name==='NotFoundError'?'No printer selected.':error.message;
}
const printerName=id=>connected(id)?.productName|| (connected(id)?'USB printer selected':'Select a printer when prompted.');
function mount(container,user){
  const id=user.workspace_id,manager=['OWNER','ADMIN'].includes(user.role);
  const saved=settings(id);
  container.innerHTML=`<div class="pagehead"><div><h2>${manager?'Thermal printer &amp; cash drawer':'Receipt printer'}</h2>
    <p class="muted small">These settings are saved for this business in this browser.</p></div></div>
    <form id="hardware-form">
      <div class="hardware-grid">
        <label>Printer connection<select name="mode">
          <option value="browser">Browser / system printer</option>
          <option value="usb">Direct USB · ESC/POS</option>
          <option value="rawbt">Android · RawBT</option>
        </select></label>
        <label>Paper roll<select name="width"><option value="58">58 mm</option><option value="80">80 mm</option></select></label>
        <label id="drawer-field">Printer drawer port<select name="drawer">
          <option value="off">Disabled</option><option value="2">Pin 2</option><option value="5">Pin 5</option>
        </select></label>
      </div>
      <label id="auto-field" class="check"><input type="checkbox" name="automatic"> Print automatically after a new sale over USB</label>
      <p id="printer-guide" class="muted small"></p>
      <p id="drawer-guide" class="muted small"></p>
      <div class="form-actions">
        <button type="submit" class="primary">Save settings</button>
        <button type="button" id="choose-usb">Select USB printer</button>
        <button type="button" id="test-print">Test print</button>
        <button type="button" id="test-drawer">Test drawer</button>
      </div>
      <p class="hw-message" role="status"></p>
    </form>`;
  const form=container.querySelector('form'),fields=form.elements;
  const get=selector=>container.querySelector(selector);
  const status=get('[role=status]');
  fields.mode.value=saved.mode;fields.width.value=saved.width;
  fields.drawer.value=saved.drawer;fields.automatic.checked=saved.automatic;
  fields.drawer.disabled=fields.automatic.disabled=!manager;
  function values(){
    const mode=fields.mode.value;
    return {mode,width:Number(fields.width.value),drawer:mode==='browser'?'off':fields.drawer.value,
      automatic:mode==='usb'&&fields.automatic.checked};
  }
  function update(){
    const {mode,drawer,automatic}=values();
    get('#drawer-field').hidden=!manager||mode==='browser';
    get('#auto-field').hidden=!manager||mode!=='usb';
    get('#choose-usb').hidden=mode!=='usb';
    get('#test-drawer').hidden=!manager||drawer==='off';
    get('#printer-guide').textContent=mode==='browser'?
      'Select your installed printer and matching paper size in the print dialog. Turn off headers and footers. Browser mode sends no drawer command.':
      mode==='rawbt'?
      'Install and configure RawBT on Android. Use a USB OTG adapter or pair a supported printer in RawBT. Tapping Print shares receipt data with the app.':
      (navigator.usb?'Connect a USB ESC/POS printer. On Android, use a USB OTG adapter. Select the printer once per session. '+printerName(id):'This browser does not support WebUSB. Choose browser printing or Android RawBT.');
    get('#drawer-guide').textContent=mode==='browser'?'':(manager?'Use the printer’s drawer port and match the pin to its manual. ':'Ask an owner or admin to configure the drawer. ')+
      (drawer==='off'?'Drawer disabled.':(automatic?'Automatically opens':'Use Print & open drawer')+' on new cash sales only. Disable automatic drawer kicks in the driver or app.');
  }
  update();
  form.onchange=()=>{update();status.textContent='Save to apply these settings. Tests use the displayed settings.'};
  form.onsubmit=e=>{
    e.preventDefault();
    try{
      const next=values();
      if(!manager){
        const allowed=settings(id);
        if(next.mode!==allowed.mode){next.drawer='off';next.automatic=false}
        else {next.drawer=allowed.drawer;next.automatic=allowed.automatic}
      }
      localStorage.setItem(key(id),JSON.stringify(next));
      fields.drawer.value=next.drawer;fields.automatic.checked=next.automatic;
      update();status.textContent='Register settings saved.';
    }catch{status.textContent='Could not save. Allow local storage in this browser.'}
  };
  async function action(fn){
    const buttons=[...form.querySelectorAll('button')];
    buttons.forEach(b=>b.disabled=true);
    try{status.textContent=await fn()}catch(e){status.textContent=explain(e)}
    finally{buttons.forEach(b=>b.disabled=false);update()}
  }
  get('#choose-usb').onclick=()=>action(async()=>{await selectPrinter(id);return 'Selected. Use Test print to verify the connection.'});
  get('#test-print').onclick=()=>action(()=>send(id,values(),{
    business:'Ezermate POS',branch:'Test register',cashier:'Test',test:true,
    created_at:Date.now(),payment:'CASH',total_cents:12550,tender_cents:20000,
    items:[{name:'Sample item',qty:2,unit_cents:6275}]
  },false,()=>{}));
  get('#test-drawer').onclick=()=>{
    if(!manager||values().drawer==='off'||!window.confirm('Open the connected cash drawer now for a hardware test?'))return;
    action(()=>send(id,values(),null,true,()=>{}));
  };
}
function openReceipt(r,user,fresh=false){
  document.querySelector('#receipt-dialog')?.remove();
  const prefs=settings(user.workspace_id);
  const direct=prefs.mode!=='browser';
  let allowKick=direct && fresh && user.role==='CASHIER' && r.payment==='CASH' && prefs.drawer!=='off';
  const dialog=document.createElement('dialog');
  dialog.id='receipt-dialog';
  dialog.setAttribute('aria-labelledby','receipt-title');
  dialog.innerHTML=`<div class="pagehead"><h2 id="receipt-title">${fresh?'Sale saved':'Receipt'}</h2>
    <span class="pill">${prefs.width} mm · ${{browser:'Browser',usb:'USB',rawbt:'RawBT'}[prefs.mode]}</span></div>
    <pre class="receipt"></pre><div class="form-actions">
    <button id="hw-print" class="primary" data-action="receipt-print">Print</button>
    <button id="paper-only">Print only</button>
    <button id="drawer-only">Open drawer only</button>
    <button id="fallback">Browser print</button>
    <button id="dismiss">Close</button></div>
    <p role="status" class="hw-message"></p>`;
  const get=s=>dialog.querySelector(s),status=get('[role=status]');
  get('.receipt').textContent=format(r,prefs.width);
  get('.receipt').classList.add('roll-'+prefs.width);
  get('#fallback').hidden=!direct;
  function labels(){
    get('#hw-print').textContent=allowKick?'Print & open drawer':'Print';
    get('#drawer-only').hidden=get('#paper-only').hidden=!allowKick;
  }
  labels();
  if(prefs.mode==='rawbt')status.textContent='Printing shares the receipt with the RawBT app on this Android device.';
  document.body.append(dialog);
  let sending=false;
  async function print(kick,automatic=false,drawerOnly=false){
    if(sending || (kick&&!allowKick))return;
    sending=true;
    dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
    status.textContent='Preparing receipt…';
    let attempted=false;
    try{
      status.textContent=await send(user.workspace_id,prefs,drawerOnly?null:r,kick,()=>{
        attempted=true;
        // Retire the drawer option before transferring bytes, including uncertain failures.
        allowKick=false;
      },automatic);
    }catch(e){
      status.textContent=explain(e)+(attempted?' Check the device before reprinting.':'')+' The sale is saved.';
    }finally{
      sending=false;
      labels();
      dialog.querySelectorAll('button').forEach(b=>b.disabled=false);
    }
  }
  get('#hw-print').onclick=()=>print(allowKick);
  get('#paper-only').onclick=()=>print(false);
  get('#drawer-only').onclick=()=>print(true,false,true);
  get('#fallback').onclick=()=>{allowKick=false;labels();printBrowser(r,prefs.width)};
  get('#dismiss').onclick=()=>dialog.close();
  dialog.onclose=()=>{dialog.remove();document.querySelector('.receipt-print')?.remove()};
  dialog.showModal();
  if(fresh&&prefs.automatic)print(allowKick,true);
}
window.EzHardware={mount,openReceipt,clear};
})();
