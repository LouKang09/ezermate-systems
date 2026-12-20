/* Ezermate UI primitives: shadcn-inspired design, official Lucide icons.
   No authorization or business state is managed here. */
(() => {
'use strict';
const root=document.getElementById('root');
const navIcons={support:'messages-square',help:'circle-help',settings:'sliders-horizontal',apps:'blocks',kitchen:'chef-hat',clock:'timer',members:'contact',shifts:'clock',inquiries:'inbox',dashboard:'layout-dashboard',pos:'shopping-cart',transactions:'receipt-text',inventory:'boxes',catalog:'package',reports:'chart-no-axes-combined',expenses:'wallet',branches:'store',users:'users',account:'settings',accounts:'building-2',applications:'clipboard-list',payments:'credit-card',logs:'list-checks'};
const actionIcons={'refresh':'refresh-cw','platform-refresh':'refresh-cw','logout':'log-out','platform-logout':'log-out','collapse':'panel-left','admin-collapse':'panel-left','clear-cart':'trash-2','cancel-edit':'eraser','today':'calendar-days','week':'calendar-range','month':'calendar','close-sub':'x','close-receipt':'x','printer-settings':'printer','admin-prev':'chevron-left','admin-next':'chevron-right','new-payment':'plus','show-register':'user-plus','show-login':'log-in'};
const dataIcons={edit:'pencil',receipt:'receipt-text',manage:'settings-2',detail:'eye',review:'clipboard-check',access:'shield',staff:'user-cog',paymentAccount:'credit-card',user:'user-round-cog',minus:'minus'};
const textIcons={'Sign in':'log-in','Create account':'user-plus','Save category':'save','Save product':'save','Create branch':'plus','Create user':'user-plus','Save movement':'package-plus','Save expense':'save','Checkout':'credit-card','Save subscription':'save','Save review':'check','Save access':'shield-check','Record payment':'credit-card','Save changes':'save','Suspend access':'shield-off','Enable access':'shield-check','Apply':'check','Clear':'eraser','Cancel':'x'};
const statIcons={'On sale':'package-check','Low or empty':'package-minus','Below cost':'trending-down','Net sales':'banknote','Gross profit':'chart-line','Gross sales':'banknote','Orders':'shopping-bag','Cost of goods sold':'package','Operating expenses':'wallet','Estimated net':'chart-no-axes-combined','Low stock alerts':'triangle-alert','Tracked products':'boxes','Low stock':'triangle-alert','Verified collections this month':'banknote','Lifetime collections':'wallet','Estimated outstanding':'clock','Total businesses':'building-2','Active trials':'timer','Paid & active':'badge-check','Pending applications':'clipboard-list','Blocked / inactive':'shield-off'};
function icon(name){const el=document.createElement('i');el.setAttribute('data-ez-icon',name);el.className='ez-icon';el.setAttribute('aria-hidden','true');return el}
function add(el,name){if(!el||!name||el.dataset.ezDecorated)return;el.dataset.ezDecorated='true';el.prepend(icon(name))}
function renderIcons(){if(!window.lucide?.createIcons)return;const pending=document.querySelector('i[data-ez-icon]');if(!pending)return;window.lucide.createIcons({nameAttr:'data-ez-icon',attrs:{'aria-hidden':'true',focusable:'false','stroke-width':1.8}});document.querySelectorAll('svg[data-ez-icon]').forEach(n=>n.removeAttribute('data-ez-icon'))}
function enhance(){
 if(!root)return;
 document.querySelectorAll('.nav button').forEach(b=>{const key=b.dataset.adminView||b.dataset.view;const s=b.querySelector('.nav-icon');if(s&&!s.dataset.ezDecorated){s.textContent='';add(s,navIcons[key]||'circle');}if(b.classList.contains('active'))b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
 document.querySelectorAll('#root button,dialog button').forEach(b=>{
 if(b.dataset.ezDecorated||b.closest('.nav')||b.classList.contains('password-toggle')||b.classList.contains('tile')||b.hasAttribute('data-category')||b.classList.contains('ez-command-item'))return;
 let name=({new:'plus',export:'download',import:'upload',edit:'pencil',columns:'columns-3',reset:'rotate-ccw'})[b.dataset.library||b.dataset.insight];
 if(!name)name=b.hasAttribute('data-mobile-menu')?'panel-left':actionIcons[b.dataset.action];if(!name)for(const [key,value] of Object.entries(dataIcons))if(b.dataset[key]!==undefined){name=value;break}
 const label=b.textContent.trim();if(!name)name=textIcons[label];if(b.dataset.add&&b.closest('.qty'))name='plus';
 if(!name)return;
 if(['☰','✕','−','+'].includes(label)){b.textContent='';b.setAttribute('aria-label',b.getAttribute('aria-label')||({'☰':'Toggle navigation','✕':'Close','−':'Decrease quantity','+':'Increase quantity'}[label]));}
 else if(label.startsWith('↻ '))b.textContent=label.slice(2);
 else if(label.startsWith('+ '))b.textContent=label.slice(2);
 add(b,name);b.classList.add('ez-icon-button');
 if(b.classList.contains('toggle'))b.setAttribute('aria-expanded',String(!b.closest('.shell')?.classList.contains('collapsed')));
 });
 document.querySelectorAll('.stat').forEach(card=>{const title=card.querySelector('small');if(!title||card.dataset.ezDecorated)return;const n=statIcons[title.textContent.trim()];if(n)add(card,n)});
 document.querySelectorAll('.empty').forEach(el=>{if(el.dataset.ezDecorated)return;add(el,'inbox')});
 document.querySelectorAll('.notice').forEach(el=>{if(el.dataset.ezDecorated)return;add(el,el.classList.contains('bad')?'alert-circle':'info')});
 document.querySelectorAll('.pill').forEach(el=>{if(el.dataset.ezDecorated)return;const val=el.textContent.trim().toUpperCase();const bad=['BLOCKED','UNPAID','HOLD','REJECTED','EXPIRED','DISABLED','LOW STOCK','NOT CONFIRMED'].includes(val);const warn=['TRIAL','PENDING'].includes(val);if(bad)el.classList.add('bad');if(warn)el.classList.add('ez-warning');if(bad||warn||['PAID','ENABLED','ACTIVE','APPROVED','VERIFIED MANUALLY','MANUALLY CONFIRMED','AVAILABLE'].includes(val))add(el,bad?'circle-x':warn?'clock':'check-circle-2')});
 for(const input of document.querySelectorAll('#product-search,#account-search')){if(input.closest('.ez-search'))continue;const wrap=document.createElement('div');wrap.className='ez-search';input.before(wrap);wrap.append(icon('search'),input);if(!input.getAttribute('aria-label'))input.setAttribute('aria-label',input.placeholder||'Search')}
 const top=root.querySelector('.shell .top-right');if(top&&!top.querySelector('.ez-command-trigger')){
 const b=document.createElement('button');b.type='button';b.className='ez-command-trigger ez-icon-button';b.setAttribute('aria-label','Search pages (Ctrl or Command K)');b.title='Search pages (Ctrl/Command K)';b.append(icon('search'));const t=document.createElement('span');t.textContent='Search';b.append(t);const k=document.createElement('kbd');k.textContent=/Mac/i.test(navigator.platform)?'⌘ K':'Ctrl K';b.append(k);b.addEventListener('click',openCommand);top.prepend(b);
 }
 const toast=document.getElementById('toast');if(toast&&!toast.hidden&&!toast.querySelector('svg,.ez-icon'))toast.prepend(icon('message-square'));
 renderIcons();
}
let queued=false;
function schedule(){if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;enhance()})}
function openCommand(){
 const buttons=[...root.querySelectorAll('.shell .nav button[data-view],.shell .nav button[data-admin-view]')];if(!buttons.length||document.querySelector('dialog[open]'))return;
 const trigger=root.querySelector('.ez-command-trigger');const d=document.createElement('dialog');d.className='ez-command';d.setAttribute('aria-label','Search navigation');d.innerHTML='<div class="ez-command-head"><i data-ez-icon="search" class="ez-icon" aria-hidden="true"></i><input type="search" aria-label="Search available pages" placeholder="Search pages…" autocomplete="off"><button type="button" class="ez-command-close" aria-label="Close search"><i data-ez-icon="x" class="ez-icon" aria-hidden="true"></i></button></div><div class="ez-command-list" role="group" aria-label="Available pages"></div><div class="ez-command-foot"><span>Navigate with ↑ ↓</span><span>Enter to open · Esc to close</span></div>';
 const input=d.querySelector('input'),list=d.querySelector('.ez-command-list');let visible=[],selected=0;
 function draw(){list.replaceChildren();visible=buttons.filter(b=>b.querySelector('.nav-text')?.textContent.toLowerCase().includes(input.value.trim().toLowerCase()));selected=0;for(const [index,b] of visible.entries()){const option=document.createElement('button');option.type='button';option.className='ez-command-item';option.append(icon(navIcons[b.dataset.adminView||b.dataset.view]||'circle'));const text=document.createElement('span');text.textContent=b.querySelector('.nav-text').textContent;option.append(text);option.append(icon('arrow-up-right'));option.addEventListener('click',()=>{d.close();b.click()});list.append(option)}if(!visible.length){const e=document.createElement('p');e.className='ez-command-empty';e.textContent='No matching pages.';list.append(e)}mark();renderIcons()}
 function mark(){list.querySelectorAll('button').forEach((b,i)=>b.classList.toggle('selected',i===selected));list.querySelectorAll('button')[selected]?.scrollIntoView({block:'nearest'})}
 input.addEventListener('input',draw);
 d.addEventListener('keydown',e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(visible.length)selected=(selected+(e.key==='ArrowDown'?1:-1)+visible.length)%visible.length;mark()}else if(e.key==='Enter'&&document.activeElement===input&&visible.length){e.preventDefault();list.querySelectorAll('button')[selected]?.click()}});
 d.querySelector('.ez-command-close').addEventListener('click',()=>d.close());d.addEventListener('close',()=>{d.remove();if(trigger?.isConnected)trigger.focus()},{once:true});
 document.body.append(d);d.showModal();draw();input.focus();
}
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&root.querySelector('.shell .nav')&&!document.querySelector('dialog[open]')){e.preventDefault();openCommand()}});
function mobileClose(){const shell=root.querySelector('.shell.mobile-menu-open');if(!shell)return;shell.classList.remove('mobile-menu-open');shell.querySelector('[data-mobile-menu]')?.setAttribute('aria-expanded','false')}
document.addEventListener('click',e=>{const b=e.target.closest('[data-mobile-menu]');if(b){const shell=b.closest('.shell');const on=shell.classList.toggle('mobile-menu-open');b.setAttribute('aria-expanded',String(on));if(on)shell.querySelector('aside button')?.focus();return}if(root.querySelector('.shell.mobile-menu-open')&&!e.target.closest('aside'))mobileClose()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&root.querySelector('.shell.mobile-menu-open')){mobileClose();root.querySelector('[data-mobile-menu]')?.focus()}});
new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,characterData:true});enhance();
})();