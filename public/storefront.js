'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const icons = () => window.lucide?.createIcons({attrs:{'aria-hidden':true}});
  const pesos = n => '₱' + n.toLocaleString('en-PH');
  const examples = [
    ['Mabolo Café', [
      ['bubble-tea','Milk tea',95], ['croissant','Croissant',75], ['hot-beverage','Latte',110],
      ['shortcake','Cake slice',125], ['cup-with-straw','Iced tea',60], ['cookie','Cookie',45]
    ]],
    ['Cebu Apparel', [
      ['t-shirt','Basic tee',299], ['billed-cap','Cap',199], ['handbag','Handbag',799],
      ['running-shoe','Sneakers',999], ['socks','Socks',89], ['sunglasses','Shades',159]
    ]],
    ['Mandaue Mart', [
      ['bread','Bread',75], ['glass-of-milk','Milk',95], ['egg','Egg',9],
      ['canned-food','Sardines',25], ['banana','Banana',12], ['chocolate-bar','Chocolate',55]
    ]]
  ];
  const fresh = () => ({stock:[5,4,8,3,6,7], cart:[1,1,0,0,0,0], payment:'Cash', sales:0, count:0, units:0});
  const stores = examples.map(fresh);
  let index = 0;
  const total = () => stores[index].cart.reduce((sum,q,i) => sum + q*examples[index][1][i][2],0);
  function render() {
    const [shop,items] = examples[index];
    const {stock,cart,payment,sales,count,units} = stores[index];
    $('shop').textContent = shop;
    document.querySelectorAll('[data-store]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.store)===index));
    document.querySelectorAll('[data-pay]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.pay===payment));
    $('products').innerHTML = items.map(([icon,name,price],i) =>
      `<button data-add="${i}" ${cart[i]>=stock[i]?'disabled':''} aria-label="Add ${name}, ${pesos(price)}, ${stock[i]} in stock">
        <img src="/items/${icon}.svg" alt=""><b>${name}</b><span>${pesos(price)}</span>
        ${cart[i]?`<small>${cart[i]}</small>`:''}${!stock[i]?'<small>Sold out</small>':''}</button>`
    ).join('');
    $('lines').innerHTML = items.map(([,name,price],i)=>cart[i] ?
      `<div class="line"><span>${name}</span><b>${pesos(price*cart[i])}</b>
       <div><button data-sub="${i}" aria-label="Remove one ${name}">−</button>${cart[i]}<button data-add="${i}" aria-label="One more ${name}" ${cart[i]>=stock[i]?'disabled':''}>+</button></div></div>`:''
    ).join('') || '<p>Tap an item to get started.</p>';
    $('sum').textContent = pesos(total());
    $('sell').disabled = $('clear').disabled = !total();
    $('orders').textContent = count + (count===1?' order':' orders');
    $('units').textContent = units + (units===1?' unit sold':' units sold');
    $('turnover').textContent = pesos(sales);
  }
  function complete() {
    const s = stores[index], amount = total();
    if (!amount) return;
    s.sales += amount;
    s.count++;
    const sold = s.cart.map((q,i)=>{
      if (!q) return '';
      s.stock[i] -= q;
      s.units += q;
      return `<li><b>${q} × ${examples[index][1][i][1]}</b><span>Stock ${s.stock[i]+q} → ${s.stock[i]}</span></li>`;
    }).join('');
    s.cart.fill(0);
    render();
    $('result').innerHTML = `<i data-lucide="circle-check"></i><h3>Sample sale complete</h3>
      <p>${pesos(amount)} · ${s.payment} · No payment taken</p><ul>${sold}</ul>
      <b>Demo sales so far · ${pesos(s.sales)}</b><a class="btn" href="/pos#register">Request a trial</a>
      <button id="again">Back to the demo</button>`;
    icons();
    $('result').hidden=false;
    $('result').focus({preventScroll:true});
    $('result').scrollIntoView({block:'nearest'});
    $('hint').textContent = 'Sample inventory and sales updated.';
  }
  function closeResult() {
    $('result').hidden=true;
    $('hint').textContent='Tap an item to add it. Complete a sale to see stock change.';
  }
  $('playground').addEventListener('click',e=>{
    const b=e.target.closest('button');
    if (!b) return;
    if (b.id==='sell') return complete();
    const s=stores[index], d=b.dataset;
    closeResult();
    if (b.id==='reset') stores[index]=fresh();
    if (b.id==='clear') s.cart.fill(0);
    if (d.store!==undefined) index=Number(d.store);
    if (d.pay) s.payment=d.pay;
    const i=Number(d.add??d.sub);
    if (Number.isInteger(i)) {
      s.cart[i]=Math.min(s.stock[i],Math.max(0,s.cart[i]+(d.add!==undefined?1:-1)));
      $('hint').textContent=examples[index][1][i][1]+' · '+s.stock[i]+' in stock · '+s.cart[i]+' in order';
    }
    const scroll=$('lines').scrollTop;
    const group=b.closest('#products')?'products':'lines';
    render();
    $('lines').scrollTop=scroll;
    if(b.id==='again') $('reset').focus({preventScroll:true});
    if(Number.isInteger(i)) {
      const sel=d.add!==undefined?'add':'sub';
      const next=$(group).querySelector(`[data-${sel}="${i}"]:enabled`) ||
        $('lines').querySelector(`[data-sub="${i}"]`) || $('products').querySelector(`[data-add="${i}"]`);
      next?.focus({preventScroll:true});
    }
  });
  function menu(open) {
    $('menu').setAttribute('aria-expanded',open);
    $('nav').classList.toggle('open',open);
  }
  document.addEventListener('click',e=>{
    menu(!!e.target.closest('#menu') && !$('nav').classList.contains('open'));
    const intent=e.target.closest('[data-intent],[data-plan]');
    if(intent){
      form.elements.service.value=intent.dataset.intent||'POS & sales management';
      form.elements.interest.value=intent.dataset.plan||'Help me choose';
      showInterest();
    }
  });
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape') return;
    if($('nav').classList.contains('open')) {menu(false); $('menu').focus();}
    if(!$('result').hidden) {closeResult(); $('reset').focus({preventScroll:true});}
  });
  $('try').onclick=()=>{
    closeResult();
    $('playground').classList.remove('highlight');
    requestAnimationFrame(()=> $('playground').classList.add('highlight'));
    $('hint').textContent='Choose Café, Retail or Grocery. Tap products, then complete a sale.';
    document.querySelector('[data-store][aria-pressed=true]').focus({preventScroll:true});
  };
  const revealPlans=()=>{if(location.hash==='#donmac') $('donmac').open=true;};
  window.addEventListener('hashchange',revealPlans);
  revealPlans();
  for(const card of document.querySelectorAll('#pricing .includes')){
    const panels=[...card.querySelectorAll('details')];
    const expand=card.querySelector('button');
    const plan=card.closest('article').querySelector('h3').textContent;
    const sync=()=>{
      const action=panels.every(p=>p.open)?'Collapse all':'Expand all';
      expand.textContent=action;
      expand.setAttribute('aria-label',action+' '+plan+' features');
    };
    expand.hidden=false;
    expand.onclick=()=>{
      const open=!panels.every(p=>p.open);
      panels.forEach(p=>p.open=open);
      sync();
    };
    panels.forEach(p=>p.addEventListener('toggle',sync));
    sync();
  }
  const form=$('inquiry-form');
  const showInterest=()=>$('plan-interest').style.display=form.elements.service.value==='POS & sales management'?'':'none';
  form.elements.service.onchange=showInterest;
  form.addEventListener('reset',()=>requestAnimationFrame(showInterest));
  showInterest();
  form.onsubmit=async e=>{
    e.preventDefault();
    const button=form.querySelector('button');
    if(button.disabled) return;
    const data=Object.fromEntries(new FormData(form));
    data.message=['Branches: '+data.branches,data.industry&&'Business type: '+data.industry,
      data.counters&&'Counters: '+data.counters,data.service==='POS & sales management'&&'Plan interest: '+data.interest,data.message].filter(Boolean).join('\n');
    data.saveInquiry=true;
    button.disabled=true;
    $('status').textContent='Sending…';
    try {
      const response=await fetch('/api/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
      const result=await response.json();
      if(!response.ok||!result.ok){
        $('status').textContent=result.message||'Could not send. Please email us directly.';
        return;
      }
      form.reset();
      $('status').textContent='Inquiry received. We’ll reply to '+data.email+'.';
    } catch {
      $('status').textContent='We could not confirm your request. Please email inquiries@ezermatesystems.com.';
    } finally { button.disabled=false; }
  };
  render();
  icons();
  // Maintain the existing first-party visitor counter without advertising traffic.
  fetch('/api/visitors',{cache:'no-store'}).catch(()=>{});
})();

// A missing or unpublished amount always leaves the quote request available.
fetch('/api/pos/offer',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(offer=>{
  if(!offer)return;
  const amount=Number(offer.monthly_cents);
  if(amount>0){
    document.getElementById('price').textContent=new Intl.NumberFormat('en-PH',{
      style:'currency',currency:'PHP',minimumFractionDigits:amount%100?2:0
    }).format(amount/100)+' / month';
  }
  if(offer.details)document.getElementById('scope').textContent=offer.details;
}).catch(()=>{});
