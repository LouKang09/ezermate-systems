'use strict';
(()=>{
const el=id=>document.getElementById(id);
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const price=c=>new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(c/100);
const shop=new URLSearchParams(location.search).get('shop');
const cart=new Map(),form=el('basket');
let data,key,total,busy=false;
const image=src=>typeof src==='string'&&/^(data:image\/(jpeg|png|webp);base64,|\/items\/[a-z-]+\.svg$)/.test(src)?`<img alt="" src="${safe(src)}">`:'';
async function api(branch,body){
 const response=await fetch('/api/pos/store?'+new URLSearchParams({shop,branch}),{credentials:'omit',cache:'no-store',method:body?'POST':'GET',
   headers:{'Content-Type':'application/json','X-Ez-Pos':'1'},body:body?JSON.stringify(body):undefined});
 const result=await response.json();
 if(!response.ok)throw Error(result.error);
 return result;
}
function renderMenu(){
 const groups=new Map(),search=el('find').value.toLowerCase().trim();
 for(const p of data.products){
   if(!(p.category+' '+p.name).toLowerCase().includes(search))continue;
   if(!groups.has(p.category))groups.set(p.category,[]);
   groups.get(p.category).push(`<button type="button" class="product" data-add="${p.id}" ${p.available?'':'disabled'}>
   <span class="art">${image(p.photo)||safe(p.name[0].toUpperCase())}</span><b>${safe(p.name)}</b><span>${safe(p.description)}</span>
   <span class="row"><strong>${price(p.price)}</strong><span>${p.available?'Add +':'Sold out'}</span></span></button>`);
 }
 el('menu').innerHTML=[...groups].map(([k,items])=>`<h2>${safe(k)}</h2><div class="products">${items.join('')}</div>`).join('')||'<p>No items found.</p>';
}
function paint(){
 total=0;
 let count=0;
 el('lines').innerHTML=[...cart].map(([id,qty])=>{
   const p=data.products.find(p=>p.id===id);
   total+=p.price*qty;count+=qty;
   return `<div class="line"><div class="row"><b>${safe(p.name)}</b><b>${price(p.price*qty)}</b></div>
   <div class="step"><button type="button" aria-label="Remove one ${safe(p.name)}" data-remove="${id}">−</button>${qty}<button type="button" aria-label="Add one ${safe(p.name)}" data-add="${id}">+</button></div></div>`;
 }).join('')||'<p>Choose an item from the menu.</p>';
 el('count').textContent=count;
 el('total').textContent=price(total);
 form.querySelector('.primary').disabled=!count||busy;
}
async function load(branch=''){
 el('shop').hidden=true;el('status').textContent='Opening shop…';
 try{
   data=await api(branch);
   key=crypto.randomUUID();cart.clear();
   if(/^#[0-9a-f]{6}$/i.test(data.accent))document.documentElement.style.setProperty('--accent',data.accent);
   document.title=data.name+' · Pickup';
   el('brand').innerHTML=image(data.logo)+'<b>'+safe(data.name)+'</b>';
   el('name').textContent=data.name;el('info').textContent=data.intro;
   el('location').innerHTML=data.locations.map(b=>`<option value="${b.id}" ${b.id===data.branch?'selected':''}>${safe(b.name)}</option>`).join('');
   const location=data.locations.find(l=>l.id===data.branch);
   el('address').textContent=location.address;el('branch').textContent=location.name;
   renderMenu();paint();el('shop').hidden=false;el('status').textContent='';
 }catch{el('status').textContent='This shop is unavailable. Check the store link or try again later.'}
}
el('location').onchange=e=>{
 if(cart.size&&!confirm('Changing location clears your items. Continue?')){e.target.value=data.branch;return}
 load(e.target.value);
};
el('find').oninput=renderMenu;
el('shop').onclick=e=>{
 const b=e.target.closest('button');
 if(!b||busy||!(b.dataset.add||b.dataset.remove))return;
 const id=b.dataset.add||b.dataset.remove,n=(cart.get(id)||0)+(b.dataset.add?1:-1);
 if(n>99||(!cart.has(id)&&cart.size>=40)){alert('Maximum 40 products and 99 units each.');return}
 if(n)cart.set(id,n);else cart.delete(id);
 key=crypto.randomUUID();paint();
};
form.onsubmit=async e=>{
 e.preventDefault();
 if(busy||!cart.size)return;
 const contact=new FormData(form);busy=true;el('location').disabled=true;paint();el('error').textContent='';
 try{
   const {code}=await api(data.branch,{branch:data.branch,request:key,name:contact.get('customer'),phone:contact.get('phone'),items:[...cart].map(([id,qty])=>({id,qty})),total});
   el('shop').innerHTML=`<div class="thanks"><h1>Request received</h1><h2>Pickup #${safe(code)}</h2><p>${safe(data.name)} · ${safe(el('branch').textContent)} · ${price(total)} due at pickup</p><p>Keep this reference. Wait for store confirmation before travelling. No payment has been taken.</p></div>`;
   el('count').parentElement.remove();window.scrollTo(0,0);
 }catch(err){el('error').textContent=err.message;busy=false;el('location').disabled=false;paint()}
};
load();
})();
