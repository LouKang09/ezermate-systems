'use strict';
const releaseModes={hold:'On hold',local:'Local questions',commands:'Questions + owner commands'};

async function assistantSettings(el){
 const pageRoot=document.createElement('div');
 pageRoot.className='ai-settings';
 el.innerHTML=page('Ezer AI','Platform controls · All workspaces');
 el.append(pageRoot);
 pageRoot.textContent='Checking release settings…';
 try{
   const settings=await api('/platform/assistant');
   if(!pageRoot.isConnected)return;
   const {mode,configured,usage,changes}=settings;
   const copy={
     hold:'Show only a coming-soon message in the chatbox. Block questions and commands.',
     local:'Answer sales, stock, expiry and Business Health questions from store records. Cashiers see only their own sales in their assigned branch. No OpenAI calls.',
     commands:'Include local questions. Let owners send catalog instructions to OpenAI and confirm drafts. Each attempt can incur a charge.'
   };
   pageRoot.innerHTML=`<section class="card"><div class="section-line"><h2>Release mode</h2><span class="pill">`+esc(releaseModes[mode])+`</span></div>
     <p class="muted">Applies to Pro, Business and active trials. Free accounts stay locked.</p>
     <form>`+Object.entries(releaseModes).map(([value,label])=>`<label class="ai-choice">
       <input type="radio" name="release" value="`+value+'" '+(value===mode?'checked ':'')+(value==='commands'&&!configured?'disabled':'')+`>
       <span><strong>`+label+'</strong><small>'+copy[value]+'</small></span></label>').join('')+`
       <p class="muted">`+(configured?'Server key configured.':'Owner commands locked. Configure EZER_OPENAI_API_KEY on the server first.')+`</p>
       <p class="small">Changing mode cancels pending drafts. An API request already sent may still be billed.</p>
       <label hidden id="ai-confirm"><input type="checkbox"> I approve paid owner commands across eligible accounts.</label>
       <p role="alert"></p><button class="primary" disabled>Save release mode</button>
     </form></section>
     <section class="card"><h2>Command usage</h2><p class="muted">This month · Manila time. Draft attempts per business · Trial 10 / Pro 100 / Business 300. Local questions are unlimited.</p>`+
     (usage.length?table(['Business','Attempts','Applied','Input tokens','Output tokens'],usage.map(x=>[esc(x.name),x.attempts,x.applied,x.inputs??'—',x.outputs??'—'])):'<p>No commands this month.</p>')+
     '</section><section class="card"><h2>Release history</h2>'+ (changes.length?table(['Changed','Release mode'],changes.map(x=>[esc(localDate(x.changed_at)),releaseModes[x.mode]])):'<p>No changes yet.</p>')+'</section>';
   const f=pageRoot.querySelector('form'),btn=f.querySelector('button'),ack=f.querySelector('#ai-confirm'),box=ack.querySelector('input');
   const update=()=>{
     ack.hidden=f.elements.release.value!=='commands'||mode==='commands';
     btn.disabled=f.elements.release.value===mode||(!ack.hidden&&!box.checked);
   };
   f.onchange=update;
   f.onsubmit=async e=>{
     e.preventDefault();
     if(btn.disabled)return;
     btn.disabled=true;
     try{
       await api('/platform/assistant','PATCH',{mode:f.elements.release.value,revision:settings.revision});
       if(pageRoot.isConnected)assistantSettings(el);
       toast('Ezer AI release mode saved');
     }catch(err){f.querySelector('[role=alert]').textContent=err.message;update()}
   };
 }catch(err){pageRoot.textContent=err.message}
}

function mountAssistant(){
 if(!user?.access||platform||user.role==='CASHIER'&&!user.pos)return;
 const launcher=document.createElement('button');
 launcher.id='ezer-launch';
 launcher.setAttribute('aria-label','Open Ezer AI');
 launcher.setAttribute('aria-haspopup','dialog');
 launcher.innerHTML='<i data-ez-icon="message-circle" aria-hidden="true"></i><span>Ezer AI</span>';
 root.append(launcher);
 launcher.onclick=async()=>{
   if(root.querySelector('#ezer-chat'))return;
   const actor=user.id;
   const dlg=document.createElement('dialog');
   dlg.id='ezer-chat';dlg.setAttribute('aria-label','Ezer AI');
   dlg.innerHTML=`<div class="ezer-bar"><i data-ez-icon="sparkles" aria-hidden="true"></i><strong>Ezer AI</strong>
    <button aria-label="Close chat" type="button"><i data-ez-icon="x" aria-hidden="true"></i></button></div>
    <div class="ezer-body"><p role="status">Checking availability…</p></div>`;
   root.append(dlg);
   dlg.onclose=()=>dlg.remove();
   dlg.querySelector('button').onclick=()=>dlg.close();
   dlg.showModal();
   const body=dlg.querySelector('.ezer-body');
   try{
     const state=await api('/assistant/status');
     if(!dlg.isConnected)return;
     if(state.mode==='hold'){
       body.innerHTML='<div class="ezer-wait"><i data-ez-icon="construction" aria-hidden="true"></i><h2>We’re building Ezer AI</h2><p>This feature is still in development.</p></div>';
       return;
     }
     if(state.mode==='upgrade'){body.textContent='Ezer AI is available on Pro and Business. Visit Account to review plans.';return}
     assistantChat(dlg,body,state,actor);
   }catch(err){body.textContent=err.message}
 };
}

function assistantChat(dlg,body,state,actor){
 const owner=state.mode==='commands',mine=user.role==='CASHIER';
 const questions=mine?['My sales today','My sales yesterday','My sales this week']:['Sales yesterday','Business health','Expiring stock','Low stock','What branch has the lowest stocks?'];
 const scope=mine?'Your sales only':cat.branches.find(b=>b.id===branch)?.name||'All branches';
 body.innerHTML=`<div class="ai-tabs"><button type="button" aria-pressed="true">Ask</button>`+
   (owner?'<button type="button" aria-pressed="false">Command</button>':'')+`</div>
   <div class="ai-feed" role="log" aria-live="polite"></div>
   <div class="ai-actions"></div>
   <form><label for="ai-text"></label><textarea required id="ai-text" rows="2" autocomplete="off"></textarea>
     <button class="primary"></button></form>`;
 const [ask,cmd]=body.querySelectorAll('.ai-tabs button');
 const feed=body.querySelector('.ai-feed'),actions=body.querySelector('.ai-actions'),form=body.querySelector('form');
 const input=form.querySelector('textarea'),send=form.querySelector('button'),label=form.querySelector('label');
 let command=false,busy=false,draft=null;
 function message(text,cls=''){
   const p=document.createElement('p');p.textContent=text;p.className=cls;feed.append(p);
   feed.scrollTop=feed.scrollHeight;
 }
 function action(text,fn){
   const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;actions.append(b);return b;
 }
 function sync(){
   ask.disabled=busy;if(cmd)cmd.disabled=busy;
   send.disabled=input.disabled=busy||command&&state.used>=state.limit;
   label.textContent=command?'Drafts this month · '+state.used+' / '+state.limit:'Local question · No AI credits';
   send.textContent=busy?'Working…':command?'Use 1 credit to preview':'Ask';
   form.hidden=!!draft;
   feed.scrollTop=feed.scrollHeight;
 }
 function start(isCommand){
   command=isCommand;draft=null;actions.replaceChildren();feed.replaceChildren();input.value='';
   ask.setAttribute('aria-pressed',String(!command));cmd?.setAttribute('aria-pressed',String(command));
   input.maxLength=command?1200:500;
   input.placeholder=command?'Create Coffee and add a Latte for ₱120, cost ₱45':mine?'My sales yesterday':'Stock for Milk';
   message(command?'Create one category and up to 10 items. Include price and cost or existing tracked ingredients with units. Only your instruction is sent to OpenAI. Each attempt uses a credit. Review before saving.':
     scope+' · Philippine time\n'+(mine?'Ask about your sales today, yesterday, this week or this month.':'Ask about business health, expiry, sales or stock. Include a product name or SKU to compare its quantity across branches.'));
   if(!command)questions.forEach(t=>action(t,()=>{if(!busy){input.value=t;form.requestSubmit()}}));
   sync();
 }
 ask.onclick=()=>start(false);if(cmd)cmd.onclick=()=>start(true);
 start(false);
 async function request(apply){
   if(busy)return;
   const text=input.value.trim();
   if(!apply&&!text)return;
   busy=true;sync();
   if(!apply)message(text,'ezer-mine');
   try{
     const result=await api('/assistant/'+(apply?'apply':command?'draft':'ask'),'POST',apply?
       {actor,id:draft,revision:state.revision}:command?{actor,text,revision:state.revision}:{actor,text,branch});
     if(apply){
       if(user?.id===actor&&root.querySelector('#content')){
         dlg.close();toast(result.answer);
         await loadCatalog();
         if(view==='catalog'&&user?.id===actor)await render();
       }
       return;
     }
     if(!dlg.isConnected)return;
     if(!command){message(result.answer);input.value='';return}
     state.used=result.used;draft=result.id;
     message('Review · expires in 10 minutes\n\n'+result.answer);
     actions.replaceChildren();
     action('Cancel',()=>{if(!busy)start(true)});
     action('Edit',()=>{if(!busy){draft=null;actions.replaceChildren();sync();input.focus()}});
     action('Confirm & create',()=>request(true)).className='primary';
   }catch(err){
     message(err.message,'ai-error');
     if(command&&!apply){
       try{const updated=await api('/assistant/status');state.used=updated.used??state.limit}catch{}
     }
   }finally{busy=false;sync()}
 }
 form.onsubmit=e=>{e.preventDefault();request(false)};
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit()}};
}
