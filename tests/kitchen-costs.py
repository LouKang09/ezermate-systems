"""Café workflow. Use only with a disposable local POS database."""
import os, uuid
from playwright.sync_api import sync_playwright, expect
from hardware import origin, headers, password, cashier, setup, finish_guide

with sync_playwright() as p:
    admin=p.request.new_context()
    setup(admin)
    def api(path,data=None,status=None,ctx=admin,method=None):
        r=ctx.fetch(origin+'/api/pos/'+path,headers=headers,data=data,method=method or ('GET' if data is None else 'POST'))
        assert (r.ok if status is None else r.status==status),(path,r.status,r.text())
        return r.json()

    br=api('catalog')['branches'][0]['id']
    staff=p.request.new_context()
    api('login',dict(email=cashier,password=password),ctx=staff)
    uid=lambda:str(uuid.uuid4())
    api('products/templates',dict(template='bakery'),403,staff)
    assert api('products/templates',dict(template='cafe',draft=True))['added']==4
    assert api('products/templates',dict(template='cafe'))['added']==0
    api('products/templates',dict(template='cafe',draft=True),409)
    def items(ctx=admin):
        return {x['name']:x for x in api('catalog?branch='+br,ctx=ctx)['products']}
    data=items()
    drink=data['House latte']
    assert not drink['active']
    def ingredient(n,cost,unit):
        old=data.get(n)
        x=dict(name=n,sku=old['sku'] if old else 'ALT',price=0,track=True,
               details=dict(ingredient=True,unit=unit,pack=dict(size=1,price=cost)))
        if old:
            x.update(id=old['id'],category=old['category_id'])
        k=api('products',x,method='PATCH' if old else 'POST')['id']
        api('stock',dict(branch=br,product=k,delta=10,threshold=0,remarks='Opening stock'))
        return k
    beans=ingredient('Espresso beans',80000,'kg')
    milk=ingredient('Milk',9000,'L')
    cup=ingredient('Cup',400,'each')
    oat=ingredient('Oat milk',12000,'L')
    def mod(name,qty,k,replace=None):
        choice=dict(name=name,price=1000,use=dict(qty=qty,product=k,replace=replace))
        key=api('rules',dict(kind='modifier',name=name,options=[choice]))['id']
        return dict(id=key,revision=1,index=0)
    swap=mod('Oat',.15,oat,milk)
    extra=mod('Double',.018,beans)
    d=drink['details']
    d.update(modifiers=[extra['id'],swap['id']],target=7000,variable=False)
    api('products',dict(id=drink['id'],category=drink['category_id'],sku=drink['sku'],name=drink['name'],
        price=12000,cost=0,track=False,details=d),method='PATCH')
    assert 'baseline' not in items(staff)['House latte']['details']
    line=lambda qty,choices:dict(product=drink['id'],qty=qty,choices=choices)
    def order():
        return dict(branch=br,payment='CASH',tender=50000,request=uid(),items=[line(1,[]),line(2,[swap,extra])])
    ticket=api('checkout',order(),ctx=staff)
    def stats():
        return api('insights?from=2020-01-01&to=2099-12-31')['total']['cost']
    def stock():
        m=items()
        return [float(m[k]['stock']) for k in ['Espresso beans','Milk','Oat milk','Cup']]
    assert stats()==3190+2*5080,stats()
    assert stock()==[9.91,9.85,9.7,7],stock()
    demand={x['id']:float(x['sold']) for x in api('balances')}
    assert demand[oat]==.3 and demand[milk]==.15
    api('warehouse/vendors',dict(name='Supplier'))
    supplier=api('warehouse')['vendors'][0]['id']
    key=uid()
    api('warehouse',dict(id=key,branch=br,supplier=supplier,kind='Purchase',lines=[dict(id=milk,qty=3,cost=15000)]))
    def receive(rev,update=True,status=None):
        api('warehouse',dict(id=key,revision=rev,received=[1],updateCosts=update),status,method='PATCH')
    receive(1,False)
    assert int(items()['Milk']['cost_cents'])==9000
    receive(2)
    receive(2,status=409)
    assert int(items()['Milk']['cost_cents'])==15000
    assert stats()==13350
    health=api('growth/health')
    item=next(x for x in health['products']['items'] if x['name']=='House latte')
    assert item['below'] and item['suggested']==13634 and item['risen']==['Milk +66.7%'],item
    api('returns',dict(sale=ticket['id'],reason='QA',confirmed=True,restock=True))
    assert stock()==[10,12,10,10],stock()
    assert stats()==0
    loss=dict(id=uid(),kind='Waste',reason='Spill',note='Milk spill',branch=br,lines=[dict(id=milk,qty=.2)])
    api('warehouse',loss)
    api('warehouse',loss,409)
    assert stock()[1]==11.8 and api('growth/health')['products']['loss']==3000
    print('PASS templates, mixed substitutions, stock, cost changes, targets, refunds, waste')
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox','--disable-gpu'])
    page=browser.new_page(storage_state=admin.storage_state(),viewport=dict(width=1360,height=900),reduced_motion='reduce')
    page.set_default_timeout(10000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('pageerror',lambda e:print('Browser error',e))
    page.goto(origin+'/pos')
    finish_guide(page)
    click=page.click
    find=page.locator
    def sizes(name,selector):
        for width in [1360,390,320]:
            page.set_viewport_size(dict(width=width,height=840))
            page.wait_for_timeout(80)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(name,width)
            assert find(selector).evaluate('e=>e.scrollWidth<=e.clientWidth+1'),(name,width)
            if os.getenv('REVIEW') and width!=320:
                find(selector).screenshot(path='/tmp/'+name+str(width)+'.png')
        page.set_viewport_size(dict(width=1360,height=900))
    click('nav [data-view=health]')
    expect(find('#price-watch')).to_contain_text('Milk +66.7%')
    sizes('watch','#price-watch')
    click('nav [data-view=catalog]')
    click('[data-item-tab=categories]')
    click('[data-library=template]')
    find('[name=template]').select_option('bakery')
    click('#retail-dialog .primary')
    find('#retail-dialog').wait_for(state='detached')
    click('[data-item-tab=modifier]')
    click('[data-library=edit][data-id="'+swap['id']+'"]')
    expect(find('[name=useQty]')).to_have_value('150')
    sizes('option','#retail-dialog')
    click('#retail-dialog .primary')
    find('#retail-dialog').wait_for(state='detached')
    click('[data-item-tab=list]')
    click('[data-library=duplicate][data-id="'+drink['id']+'"]')
    find('#item-editor [name=name]').fill('New latte')
    find('[name=batch]').fill('10')
    for f,value in zip(find('[name=partQty]').all(),['180','1500','10']):
        f.fill(value)
    expect(find('[name=cost]')).to_have_value('40.90')
    click('#check-yield')
    expect(find('#yield-result')).to_contain_text('10 servings')
    sizes('recipe','#bundle')
    click('#use-advice')
    expect(find('[name=price]')).to_have_value('136.34')
    click('#item-editor .primary')
    find('#item-editor').wait_for(state='detached')
    clone=items()['New latte']
    assert clone['sku']!=drink['sku'] and clone['details']['batch']==10
    assert clone['details']['recipe']==drink['details']['recipe']
    click('nav [data-view=inventory]')
    click('[data-stock-tab=work]')
    click('[data-doc=Waste]')
    find('#stock-item').select_option(beans)
    find('[name=reason]').select_option('Damage')
    find('[name=note]').fill('Torn bag')
    click('#retail-dialog .primary')
    find('#retail-dialog').wait_for(state='detached')
    assert api('growth/health')['products']['loss']==83000
    click('[data-stock-tab=orders]')
    click('[data-key="'+key+'"]')
    expect(find('[name=updateCosts]')).to_be_checked()
    click('#retail-dialog .primary')
    find('#retail-dialog').wait_for(state='detached')
    assert stock()[1]==12.8
    # Substituting oat milk must remain possible if standard milk is sold out.
    api('stock',dict(branch=br,product=milk,delta=-12.8,threshold=0,remarks='Stock count'))
    register=browser.new_page(storage_state=staff.storage_state(),reduced_motion='reduce')
    register.set_default_timeout(10000)
    register.on('pageerror',lambda e:errors.append(str(e)))
    register.goto(origin+'/pos')
    finish_guide(register)
    register.locator('[data-choose="'+drink['id']+'"]').click()
    button=register.locator('#retail-dialog .primary')
    expect(button).to_be_disabled()
    register.locator('[data-option="'+swap['id']+'"]').check()
    expect(button).to_be_enabled()
    button.click()
    register.locator('#retail-dialog').wait_for(state='detached')
    assert not errors,errors
    print('PASS mobile and desktop health, modifier, category, duplication, yield, price and waste')
    browser.close()
