"""Run from the repo root against a fresh localhost database."""
import os
from playwright.sync_api import sync_playwright
from hardware import setup, origin, headers, owner, cashier, password
with sync_playwright() as p:
    ctx=p.request.new_context()
    setup(ctx)
    def api(path,data=None,method=None,code=None):
        res=ctx.fetch(origin+'/api/pos/'+path,headers=headers,data=data,method=method or ('POST' if data else 'GET'))
        assert (res.status==code if code else res.ok),(path,res.status,res.text())
        return res.json()
    br=api('catalog')['branches'][0]['id']
    w=api('me')['workspace_id']
    def plan(name):
        api('platform/subscription',dict(workspace=w,plan='Ezermate '+name,amount=0,status='FREE' if name=='Free' else 'PAID',remarks='test',expiresAt=None if name=='Free' else '2035-12-30'),'PATCH')
    api('goals',code=403)
    plan('Free')
    assert api('me')['access'] and api('me')['tier']=='Free'
    for path in ['branches','warehouse','transfer','apps','clock']:
        api(path,dict(name='invalid'),code=403)
    api('insights',code=403)
    api('upgrade',dict(to='Pro'))
    api('upgrade',dict(to='Pro'))
    assert len(api('platform/inquiries'))==1
    plan('Pro')
    api('goals',code=403)
    plan('Business')
    api('goals',dict(branch=br,goal=1000000),'PATCH')
    assert int(api('goals')[0]['monthly_goal'])==1000000
    api('categories',dict(name='bad',photo='/items/../../bad.svg'),code=400)
    print('PASS plan APIs',flush=True)
    b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox','--disable-gpu'])
    page=b.new_page(viewport=dict(width=390,height=820),reduced_motion='reduce')
    page.set_default_timeout(4200)
    errors=[]
    page.on('pageerror',lambda e:(print('ERROR',str(e),flush=True),errors.append(str(e))))
    page.goto(origin+'/pos')
    find=page.locator
    def click(s):find(s).first.click()
    def login(email):
        find('input[name=email]').fill(email)
        find('input[name=password]').fill(password)
        click('[data-form=login] .primary')
    def wait(s):
        for k in range(100):
            if page.evaluate(s):return
            page.wait_for_timeout(60)
        raise AssertionError(s)
    def guide():
        find('#walkthrough').wait_for()
        for i in range(30):
            wait('!document.querySelector("[data-next]").disabled')
            page.wait_for_timeout(85)
            title=find('#lesson-title').inner_text()
            if i==0:
                page.keyboard.press('Escape')
                y=page.evaluate('window.scrollY')
                page.mouse.wheel(0,700)
                page.mouse.click(5,5)
                page.wait_for_timeout(80)
                assert find('#walkthrough').is_visible() and page.evaluate('window.scrollY')==y
                assert find('#root').evaluate('el=>el.inert')
            assert find('#lesson').evaluate('el=>el.getBoundingClientRect().bottom<=innerHeight+1')
            done=find('[data-next]').inner_text()=='Finish'
            click('[data-next]')
            if done:break
        find('#walkthrough').wait_for(state='detached')
    login(owner)
    guide()
    page.reload()
    find('#download-summary').wait_for()
    page.wait_for_timeout(350)
    assert not find('#walkthrough').count() and not find('.ez-command-trigger').count()
    for width in [390,320,1366]:
        page.set_viewport_size(dict(width=width,height=850))
        page.wait_for_timeout(100)
        a,c=[find(x).first.bounding_box() for x in ['.sales-tools button','#download-summary']]
        print(width,a,c,flush=True)
        assert abs(a['y']-c['y'])<1 and a['height']==c['height']
    click('nav [data-view=goals]')
    click('[data-goal]')
    find('[name=goal]').fill('500')
    click('#retail-dialog .primary')
    find('#retail-dialog').wait_for(state='detached')
    click('nav [data-view=catalog]')
    click('[data-item-tab=categories]')
    click('[data-library=new]')
    find('#retail-dialog [name=name]').fill('Banana')
    assert find('[data-art=category] [data-preview] img').get_attribute('src')=='/items/banana.svg'
    page.set_viewport_size(dict(width=390,height=820))
    find('#category-photo').set_input_files('public/ezermate-logo.png')
    wait("document.querySelector('[data-art=category] [data-preview] img').src.startsWith('data:image/')")
    click('#retail-dialog .primary')
    find('#retail-dialog').wait_for(state='detached')
    assert any(x['photo'].startswith('data:') for x in api('catalog')['categories'])
    click('[data-item-tab=list]')
    click('[data-library=edit]')
    click('[data-art=item] [data-picture="/items/cookie.svg"]')
    click('#item-editor .primary')
    find('#item-editor').wait_for(state='detached')
    assert api('catalog')['products'][0]['details']['photo']=='/items/cookie.svg'
    print('PASS guide, spacing and images',flush=True)
    page.set_viewport_size(dict(width=1366,height=850))
    click('aside [data-action=logout]')
    login(cashier)
    guide()
    click('[data-choose]')
    page.context.set_offline(True)
    click('.charge')
    find('#retail-dialog input[type=checkbox]').check()
    click('#retail-dialog .primary')
    find('#retail-dialog').wait_for(state='detached')
    assert '1' in find('[data-queue-status]').inner_text()
    page.context.set_offline(False)
    wait("document.querySelector('[data-queue-status]').innerText.endsWith('0')")
    assert len(api('sales'))==1
    assert int(api('goals')[0]['net'])==12550
    print('PASS offline cash sync and goals',flush=True)
    page.context.set_offline(True)
    click('[data-choose]')
    click('.charge')
    find('#retail-dialog input[type=checkbox]').check()
    click('#retail-dialog .primary')
    find('#retail-dialog').wait_for(state='detached')
    product=api('catalog')['products'][0]
    api('products',dict(id=product['id'],category=product['category_id'],sku=product['sku'],name=product['name'],price=15000,cost=5000,track=False,active=True),'PATCH')
    page.context.set_offline(False)
    find('#connection-note').filter(has_text='Review conflicts').wait_for()
    click('[data-queue-status]')
    assert 'Prices changed' in find('#retail-dialog').inner_text()
    click('[data-review-cash]')
    find('#retail-dialog input[name=reason]').fill('Example reconciliation only')
    find('#retail-dialog input[type=checkbox]').check()
    click('#retail-dialog .primary')
    find('#retail-dialog').wait_for(state='detached')
    assert len(api('cash-review'))==1 and len(api('sales'))==1
    print('PASS price conflict and manual reconciliation',flush=True)
    page.goto(origin+'/admin-control')
    find('[name=key]').fill(os.environ['POS_PLATFORM_ADMIN_KEY'])
    click('[data-form=platform-login] .primary')
    guide()
    click('nav [data-admin-view=accounts]')
    click('[data-manage]')
    find('[name=status]').select_option('FREE')
    assert find('[name=plan]').input_value()=='Ezermate Free'
    find('[name=remarks]').fill('Test')
    click('#sub-dialog .primary')
    find('#sub-dialog').wait_for(state='detached')
    assert api('me')['tier']=='Free'
    page.goto(origin+'/pos')
    click('aside [data-action=logout]')
    login(owner)
    find('#download-summary').wait_for()
    click('nav [data-view=reports]')
    find('[data-upgrade=Pro]').wait_for()
    click('nav [data-view=goals]')
    find('[data-upgrade=Business]').wait_for()
    click('nav [data-view=account]')
    click('[data-upgrade=Business]')
    click('#retail-dialog .primary')
    find('#retail-dialog').wait_for(state='detached')
    assert len(api('platform/inquiries'))==2
    click('nav [data-view=branches]')
    find('[data-upgrade=Pro]').wait_for()
    print('PASS Free upgrade links',flush=True)
    click('nav [data-view=transactions]')
    click('[data-cash-history]')
    find('#retail-dialog').filter(has_text='Example reconciliation only').wait_for()
    # A role that gains access sees just the newly enabled lesson.
    api('settings',dict(CASH=True,clock=False,shifts=True),'PATCH')
    plan('Pro')
    api('settings',dict(CASH=True,clock=True,shifts=True),'PATCH')
    page.reload()
    find('#walkthrough').wait_for()
    assert find('#lesson-step').inner_text()=='1 / 1'
    assert 'working hours' in find('#lesson-title').inner_text()
    guide()
    print('PASS newly enabled lesson and cash audit',flush=True)
    print('PASS Admin Control',flush=True)
    assert not errors,errors
    b.close()
