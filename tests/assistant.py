"""Use a fresh local database and preload tests/assistant-mock.mjs on the Node server."""
import os, uuid, subprocess
from playwright.sync_api import sync_playwright
from hardware import origin, headers, password, owner, cashier, setup, finish_guide

with sync_playwright() as p:
    admin=p.request.new_context()
    setup(admin)
    def api(ctx,path,data=None,method=None,status=None):
        res=ctx.fetch(origin+'/api/pos/'+path,headers=headers,data=data,method=method or ('POST' if data is not None else 'GET'))
        assert (res.status==status if status else res.ok),(path,res.status,res.text())
        return res.json()
    def auth(email):
        ctx=p.request.new_context()
        api(ctx,'login',dict(email=email,password=password))
        return ctx
    def ask(ctx,text,status=None,**opts):
        actor=api(ctx,'me')['id']
        return api(ctx,'assistant/ask',dict(actor=actor,text=text,**opts),status=status).get('answer','')
    def change(mode,code=None):
        revision=api(admin,'platform/assistant')['revision']
        return api(admin,'platform/assistant',dict(mode=mode,revision=revision),'PATCH',code)
    def sql(query):
        assert '@127.0.0.1:' in os.environ['POS_DATABASE_URL']
        subprocess.run(['node','--input-type=module','-e',"""import pg from 'pg';
         const c=new pg.Client({connectionString:process.env.POS_DATABASE_URL});await c.connect();await c.query(process.argv[1]);await c.end()""",query],check=True)
    def sale(ctx,branch,item,n):
        api(ctx,'checkout',dict(branch=branch,request=str(uuid.uuid4()),items=[dict(product=item,qty=n)],payment='CASH',tender=999999))
    me=api(admin,'me')
    assert me['assistant']['mode']=='hold'
    ask(admin,'sales',403)
    api(admin,'branches',dict(name='East'))
    cat=api(admin,'catalog')
    br=next(x['id'] for x in cat['branches'] if x['name']=='Main')
    east=next(x['id'] for x in cat['branches'] if x['name']=='East')
    api(admin,'products',dict(name='Milk',sku='milk',cost=10000,price=11000,category=cat['categories'][0]['id'],details={'unit':'L'},track=True))
    milk=next(x['id'] for x in api(admin,'catalog')['products'] if x['name']=='Milk')
    for x,qty in [(br,5),(east,1)]:
        api(admin,'stock',dict(branch=x,product=milk,delta=qty,threshold=2,remarks='Test'))
    for name,role in [('second','CASHIER'),('manager','ADMIN')]:
        api(admin,'users',dict(branch=br,name=name,role=role,email=name+owner,password=password))
    first=auth(cashier)
    second=auth('second'+owner)
    manager=auth('manager'+owner)
    api(first,'platform/assistant',status=401)
    sale(first,br,cat['products'][0]['id'],1)
    sale(second,br,cat['products'][0]['id'],2)
    sql("update ez_sales set created_at=now()-interval '1 day'")
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox','--disable-gpu'])
    ctx=browser.new_context(storage_state=admin.storage_state(),viewport=dict(width=390,height=820),reduced_motion='reduce')
    page=ctx.new_page()
    page.set_default_timeout(5500)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(origin+'/pos')
    finish_guide(page)
    page.click('#ezer-launch')
    page.wait_for_selector('.ezer-wait')
    assert not page.locator('#ezer-chat textarea').count()
    page.screenshot(path='/tmp/ezerhold.png')
    page.goto(origin+'/admin-control')
    finish_guide(page)
    page.click("[data-mobile-menu]")
    page.click('nav [data-admin-view=assistant]')
    page.check('[value=local]')
    page.click('.ai-settings .primary')
    page.wait_for_selector('.ai-settings table')
    page.screenshot(path='/tmp/ezeradmin.png',full_page=True)
    assert api(admin,'platform/assistant')['mode']=='local'
    print('PASS default hold, admin release and mobile guide')
    assert '125.50' in ask(first,'What was the sales yesterday?')
    assert '251.00' in ask(second,'My sales yesterday')
    assert '376.50' in ask(admin,'Sales yesterday')
    assert '0.00' in ask(first,'my sales today')
    assert 'only' in ask(first,'How much were second’s sales yesterday?')
    assert 'only' in ask(first,'Low stock')
    ask(first,'sales yesterday',403,branch=east)
    ask(first,'sales yesterday',403,cashier=me['id'])
    ask(first,'sales yesterday',403,workspace=me['workspace_id'])
    assert 'East · 1 L' in ask(admin,'What branch has the lowest stock of milk?')
    assert 'East · 1 low' in ask(admin,'What branch has the lowest stocks?')
    assert '5 L' in ask(admin,'How many more stocks?',branch=br)
    assert 'read-only' in ask(admin,'Create coffee')
    assert api(admin,'platform/assistant')['usage']==[]
    api(admin,'assistant/draft',dict(actor=me['id'],text='Create Coffee'),status=403)
    # A second business must not see any sales, ingredient balances or drafts belonging to the first.
    other=owner.replace('@','-other@')
    api(admin,'register',dict(email=other,password=password,name='Other',business='Second shop'))
    other_id=next(x['id'] for x in api(admin,'platform/accounts') if x['owner_email']==other)
    api(admin,'platform/review',dict(workspace=other_id,decision='APPROVED',emailReviewed=True,remarks='test'),'PATCH')
    def plan(status):
        api(admin,'platform/subscription',dict(workspace=other_id,status=status,plan='Ezermate Free' if status=='FREE' else 'Trial',amount=0,remarks='test'),'PATCH')
    plan('FREE')
    other_ctx=auth(other)
    ask(other_ctx,'sales yesterday',403)
    plan('TRIAL')
    assert '0.00' in ask(other_ctx,'sales yesterday')
    assert 'no active' in ask(other_ctx,'stock for Milk')
    ask(other_ctx,'stock',404,branch=br)
    print('PASS separate cashiers, branches, workspaces, plans, net sales and local stock queries')
    mode=change('commands')
    rev=mode['revision']
    text='Create Coffee and add Caramel Latte for PHP 120 with 150 ml Milk'
    for c in [first,second,manager]:
        for op in ['draft','apply']:
            api(c,'assistant/'+op,dict(actor=api(c,'me')['id'],revision=rev,text=text),status=403)
    assert api(admin,'platform/assistant')['usage']==[]
    def draft():
        return api(admin,'assistant/draft',dict(actor=me['id'],revision=rev,text=text))
    d=draft()
    assert '15.00' in d['answer'] and '105.00' in d['answer']
    assert len(api(admin,'catalog')['categories'])==1
    payload=dict(actor=me['id'],revision=rev,id=d['id'])
    api(other_ctx,'assistant/apply',dict(payload,actor=api(other_ctx,'me')['id']),status=409)
    api(admin,'assistant/apply',dict(payload,price=1),status=400)
    change('hold')
    api(admin,'assistant/apply',payload,status=403)
    ask(first,'sales yesterday',403)
    rev=change('commands')['revision']
    api(admin,'assistant/apply',dict(payload,revision=rev),status=409)
    page.goto(origin+'/pos')
    finish_guide(page)
    page.click('#ezer-launch')
    page.wait_for_selector('.ai-tabs')
    page.click('.ai-actions button')
    page.wait_for_selector('.ai-feed p:nth-child(3)')
    assert '376.50' in page.inner_text('.ai-feed')
    page.click('.ai-tabs button:nth-child(2)')
    page.fill('#ai-text',text)
    page.click('#ezer-chat form button')
    page.wait_for_selector('.ai-actions .primary')
    page.screenshot(path='/tmp/ezerchat.png')
    page.click('.ai-actions .primary')
    page.wait_for_selector('#ezer-chat',state='detached')
    catalog=api(admin,'catalog')
    item=next(x for x in catalog['products'] if x['name']=='Caramel Latte')
    assert item['details']['recipe'][0]['qty']==.15
    sale(first,br,item['id'],1)
    assert '4.85 L' in ask(admin,'Stock for milk',branch=br)
    stats=api(admin,'platform/assistant')['usage'][0]
    assert int(stats['attempts'])==2 and int(stats['applied'])==1
    assert '120.00' in ask(first,'How much were my sales today?')
    receipt=api(first,'sales')[0]['id']
    api(admin,'returns',dict(sale=receipt,reason='Testing',restock=True,confirmed=True))
    assert '0.00' in ask(first,'Sales today') and '251.00' in ask(second,'Sales yesterday')
    for _ in range(8):
        api(admin,'assistant/draft',dict(actor=me['id'],revision=rev,text=text),status=409)
    api(admin,'assistant/draft',dict(actor=me['id'],revision=rev,text=text),status=429)
    assert '5 L' in ask(admin,'Stock for milk',branch=br)
    assert api(admin,'assistant/status')['used']==10
    print('PASS refund attribution, command cap and local questions after cap')
    assert not errors,errors
    print('PASS owner-only preview, hold invalidation, confirmation, recipe checkout, usage accounting')
    browser.close()
