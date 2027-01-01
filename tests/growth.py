"""Run against a fresh local database with tests/mail-mock.mjs preloaded."""
import json, os, uuid, subprocess
from pathlib import Path
from datetime import date, datetime, timedelta, timezone
from playwright.sync_api import sync_playwright, expect
from hardware import origin, headers, password, owner, cashier, setup, finish_guide

today=datetime.now(timezone(timedelta(hours=8))).date()
uid=lambda:str(uuid.uuid4())
with sync_playwright() as p:
    admin=p.request.new_context()
    setup(admin)
    def api(path,data=None,status=None,ctx=admin,method=None):
        r=ctx.fetch(origin+'/api/pos/'+path,headers=headers,data=data,method=method or ('GET' if data is None else 'POST'))
        assert (r.ok if status is None else r.status==status),(path,r.status,r.text())
        return r.json()
    w=api('me')['workspace_id']
    def plan(name):
        api('platform/subscription',dict(workspace=w,plan='Ezermate '+name,amount=0,status='FREE' if name=='Free' else 'PAID',remarks='QA',expiresAt=None if name=='Free' else '2035-12-30'),method='PATCH')
    plan('Free')
    for path in ['health','lots','shop','widgets','orders','mail']:api('growth/'+path,status=403)
    plan('Pro')
    api('growth/shop',status=403)
    staff=p.request.new_context()
    api('login',dict(email=cashier,password=password),ctx=staff)
    visitor=p.request.new_context()
    cat=api('catalog')
    br=cat['branches'][0]['id']
    api('products',dict(name='Coffee',sku='coffee',cost=4000,price=11000,category=cat['categories'][0]['id'],track=True,details=dict(photo='/items/hot-beverage.svg')))
    item=next(x['id'] for x in api('catalog')['products'] if x['name']=='Coffee')
    def lot(name,n,days,mode='receive',**data):
        return dict(branch=br,product=item,qty=n,expires=str(today+timedelta(days=days)),code=name,mode=mode,**data)
    for args in [('Expired',4,-2),('Late',3,25),('Soon',2,2)]:
        api('growth/lots',lot(*args))
    api('growth/lots',lot('Duplicate',1,5,'label'),409)
    def sale(n,**more):
        return dict(branch=br,items=[dict(product=item,qty=n)],request=uid(),payment='CASH',tender=11000*n,**more)
    api('checkout',sale(6),409,staff)
    receipt=api('checkout',sale(3),ctx=staff)
    assert [float(x['qty']) for x in api('growth/lots')]==[4,2]
    api('returns',dict(sale=receipt['id'],reason='test',restock=True,confirmed=True))
    assert [float(x['qty']) for x in api('growth/lots')]==[4,2,3]
    api('growth/lots',lot('Expired',1,-2,'discard',reason='Expired'))
    assert api('growth/health')['products']['loss']==4000
    api('branches',dict(name='East'))
    east=next(x['id'] for x in api('catalog')['branches'] if x['name']=='East')
    api('transfer',dict(request=uid(),source=br,destination=east,product=item,qty=1,note='Test'))
    assert api('growth/lots?branch='+east)[0]['code']=='Soon'
    health=api('growth/health')
    assert 'Expired' in health['notes'][0]['label']
    assert 'staff' not in health
    api('growth/mail',dict(frequency='daily',hour=0))
    print('PASS plan checks, FEFO, expired stock, restock, transfers and health')
    plan('Business')
    for path in ['health','lots','shop','widgets','mail']:api('growth/'+path,status=403,ctx=staff)
    api('growth/budget',dict(branch=br,month=str(today)[:7],amount=5000))
    api('expenses',dict(branch=br,amount=7000,description='Test electricity'))
    assert any('Over budget' in n['label'] for n in api('growth/health?branch='+br)['notes'])
    assert api('growth/health')['budget'] is None
    api('growth/budget',dict(branch=east,month=str(today)[:7],amount=1000))
    assert api('growth/health')['budget']==6000
    api('growth/widgets',dict(widgets=['health','metrics']))
    api('growth/widgets',dict(widgets=['health','health']),400)
    drawer=uid()
    api('shifts',dict(kind='open',request=drawer,amount=5000),ctx=staff)
    api('shifts',dict(kind='close',shift=drawer,expected=5000,amount=4500),ctx=staff)
    assert int(api('growth/health')['staff'][0]['difference'])==-500
    public='store?shop=cebu-test'
    api(public,status=404,ctx=visitor)
    api('growth/shop',dict(enabled=True,slug='cebu-test',locations=[br],products=[item],intro='Pickup at the counter'))
    m=api(public,ctx=visitor)
    assert len(m['products'])==1 and 'cost' not in str(m) and len(m['locations'])==1
    api(public+'&branch='+east,status=404,ctx=visitor)
    body=dict(name='Ana',phone='09111111111',branch=br,items=[dict(id=item,qty=1)],total=1,request=uid())
    api(public,body,409,visitor)
    api(public,dict(body,items=[dict(id=item,qty=20)],total=220000),409,visitor)
    body['total']=11000
    assert api(public,body,ctx=visitor)==api(public,body,ctx=visitor)
    order,=api('growth/orders',ctx=staff)
    api('growth/orders?branch='+east,status=403,ctx=staff)
    api('growth/orders',dict(id=order['id'],branch=br,status='Accepted'),ctx=staff)
    api('checkout',sale(2,pickup=order['id']),409,staff)
    api('checkout',sale(1,pickup=order['id']),ctx=staff)
    api('checkout',sale(1,pickup=order['id']),409,staff)
    assert api('growth/orders')[0]['status']=='Paid'
    second=p.request.new_context()
    api('users',dict(branch=br,name='Second',role='CASHIER',email='two-'+owner,password=password))
    api('login',dict(email='two-'+owner,password=password),ctx=second)
    assert api('growth/orders',ctx=second)==[]
    print('PASS checkout totals, order privacy, duplicate order and payment guards')
    api('platform/assistant',dict(mode='local',revision=api('platform/assistant')['revision']),method='PATCH')
    for c in [admin,staff]:
        for text in ['Business health','Expiring stock']:
            r=api('assistant/ask',dict(actor=api('me',ctx=c)['id'],text=text),ctx=c)
            assert ('Expired' in r['answer'])==(c==admin),r
    assert '@127.0.0.1:' in os.environ['POS_DATABASE_URL']
    subprocess.run(['node','--import','./tests/mail-mock.mjs','--input-type=module','-e',"""
      import pg from 'pg';import {delivery} from './delivery.mjs';import {retail} from './retail.mjs';
      const c=new pg.Client({connectionString:process.env.POS_DATABASE_URL});await c.connect();
      const q=c.query.bind(c),need=(x)=>{if(!x)throw Error('Check failed')};
      const register=retail({q,need,admin:()=>{},branchFor:()=>null,str:v=>v});
      const d=delivery({q,active:()=>true,tierOf:()=>'Business',register});
      await Promise.all([d.sendReports(),d.sendReports()]);
      for(const frequency of ['weekly','monthly']){
        await q('UPDATE ez_workspaces SET report_schedule=$1 WHERE id=$2',[{frequency,hour:8},process.argv[1]]);
        await d.sendReports(new Date('2026-06-01T07:59:00+08:00'));
        await d.sendReports(new Date('2026-06-01T08:00:00+08:00'));
      }
      await q("UPDATE ez_expenses SET created_at=(now() AT TIME ZONE 'Asia/Manila')::date::timestamp AT TIME ZONE 'Asia/Manila' - interval '12 hours' WHERE workspace_id=$1",[process.argv[1]]);
      await c.end();
    """,w],check=True)
    outbox=lambda:[json.loads(x) for x in (Path(os.environ['DATA_DIR'])/'outbox').read_text().splitlines()]
    assert len(outbox())==3 and outbox()[0]['to']==[owner] and 'Net sales' in outbox()[0]['text']
    assert '2026-05-25 – 2026-05-31' in outbox()[1]['text']
    assert '2026-05-01 – 2026-05-31' in outbox()[2]['text']
    r=api('growth/health')
    if today.day>1:
        assert r['forecast']==-int(7000*r['days']/(today.day-1)+0.499999)
    print('PASS local assistant scopes and duplicate scheduled report prevention')
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox','--disable-gpu'])
    page=browser.new_page(storage_state=admin.storage_state(),viewport=dict(width=1360,height=860),reduced_motion='reduce')
    page.set_default_timeout(5400)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('response',lambda r: print('Unexpected response',r.status,r.url) if r.status>=400 else None)
    find=page.locator
    def shot(name):
        for width in [1360,390,320]:
            page.set_viewport_size(dict(width=width,height=860))
            page.wait_for_timeout(100)
            if os.environ.get('REVIEW'):page.screenshot(path=f'/tmp/ez-{name}-{width}.png')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(name,width)
        page.set_viewport_size(dict(width=1360,height=860))
    page.goto(origin+'/pos')
    finish_guide(page)
    find('[data-growth=widgets]').click()
    find('[data-growth=default]').click()
    find('#retail-dialog .primary').click()
    find('#retail-dialog').wait_for(state='detached')
    assert len(api('growth/widgets'))==6
    for name,sel in [('health','#gr-staff'),('lots','#lot-table'),('delivery','#gr-report'),('store','#gr-store'),('orders','.gr-orders')]:
        find(f'nav [data-view={name}]').click()
        find(sel).wait_for()
        shot(name)
        if name=='store':
            find('#gr-store textarea').fill('Collect from the counter')
            with page.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/growth/shop')) as saved:
                find('#gr-store .primary').click()
            assert saved.value.ok
            expect(find('#toast')).to_have_text('Saved')
            assert api(public,ctx=visitor)['intro']=='Collect from the counter'
        elif name=='lots':
            find('[data-growth=add]').click()
            find('#retail-dialog [name=branch]').select_option(br)
            find('#retail-dialog [name=product]').select_option(item)
            find('#retail-dialog [name=mode]').select_option('receive')
            find('#retail-dialog [name=code]').fill('June batch')
            find('#retail-dialog [name=qty]').fill('7')
            find('#retail-dialog [name=expires]').fill(str(today+timedelta(days=60)))
            find('#retail-dialog .primary').click()
            find('text=June batch').first.wait_for()
        elif name=='delivery':
            find('#gr-report [name=frequency]').select_option('off')
            with page.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/growth/mail')) as saved:
                find('#gr-report .primary').click()
            assert saved.value.ok
            expect(find('#toast')).to_have_text('Saved')
            assert api('growth/mail')['schedule'] is None
        elif name=='health':
            find('#branch-select').select_option(br)
            find('[data-growth=budget]').click()
            find('#retail-dialog [name=amount]').fill('100')
            find('#retail-dialog .primary').click()
            find('#retail-dialog').wait_for(state='detached')
            assert api('growth/health?branch='+br)['budget']==10000
    page.goto(origin+'/shop.html?shop=cebu-test')
    find('.product').click()
    shot('shop')
    find('[name=customer]').fill('Rina')
    find('[name=phone]').fill('09000000000')
    find('#basket .primary').click()
    find('.thanks').wait_for()
    api('growth/shop',dict(enabled=False))
    api(public,status=404,ctx=visitor)
    print('PASS owner views, responsive layouts, dashboard customization and public pickup')
    page=browser.new_page(storage_state=staff.storage_state())
    page.set_default_timeout(5500)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(origin+'/pos')
    finish_guide(page)
    page.click('nav [data-view=orders]')
    page.click('[data-growth^=Accepted-]')
    page.click('[data-growth^=Ready-]')
    page.click('[data-growth^=pay-]')
    page.click('.charge')
    page.wait_for_selector('#hw-print')
    assert all(o['status']=='Paid' for o in api('growth/orders'))
    assert not errors,errors
    print('PASS cashier pickup workflow')
    page=browser.new_page()
    page.set_default_timeout(5000)
    page.goto(origin+'/pos')
    page.click('[data-action=recover]')
    page.fill('input[name=email]',cashier)
    page.click('form .primary')
    page.wait_for_selector('text=Check spam')
    link=outbox()[-1]['text'].split('#reset=')[1].splitlines()[0]
    new=uid()
    page.goto(origin+'/pos#reset='+link)
    page.reload()
    page.fill('input[name=password]',new)
    page.fill('input[name=repeat]',new)
    page.click('form .primary')
    page.wait_for_selector('text=Password updated')
    api('reset',dict(token=link,password=new),409,visitor)
    api('me',status=401,ctx=staff)
    api('login',dict(email=cashier,password=new),ctx=visitor)
    print('PASS password recovery, single-use links and session revocation')
    browser.close()
