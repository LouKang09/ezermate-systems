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
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox','--disable-gpu'])
    page=browser.new_page(storage_state=admin.storage_state(),viewport=dict(width=1360,height=900),reduced_motion='reduce')
    page.set_default_timeout(9000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('pageerror',lambda e:print('Browser error',e))
    page.goto(origin+'/pos')
    finish_guide(page)
    find=page.locator
    click=page.click
    def submit():
        click('#retail-dialog .primary')
        find('#retail-dialog').wait_for(state='detached')
    click('nav [data-view=catalog]')
    click('[data-item-tab=categories]')
    click('[data-library=new]')
    find('#retail-dialog [name=name]').fill('Coffee')
    find('[name=addFirst]').check()
    submit()
    assert find('[name=category] option:checked').inner_text()=='Coffee'
    find('#item-editor [name=name]').fill('Flat white')
    find('[name=price]').fill('120')
    find('[name=inventory]').select_option('recipe')
    for name,size,unit,price,amount in [('Beans',1,'kg',800,18),('Milk',750,'ml',67.5,150),('Cups',50,'each',200,1)]:
        click('#new-ingredient')
        find('#retail-dialog [name=name]').fill(name)
        find('[name=measure]').select_option(unit)
        find('[name=size]').fill(str(size))
        find('[name=packPrice]').fill(str(price))
        submit()
        find('[name=partQty]').last.fill(str(amount))
    find('[name=extraCost]').fill('2')
    assert find('[name=cost]').input_value()=='33.90',find('#bundle').inner_text()
    assert '86.10' in find('#recipe-profit').inner_text()
    for width in [1360,320,390]:
        page.set_viewport_size(dict(width=width,height=840))
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
        assert find('#bundle').evaluate('el=>el.scrollWidth<=el.clientWidth+1'),width
        if os.getenv('CAFE_PREVIEW'):
            find('#bundle').screenshot(path='/tmp/cafe'+str(width)+'.png')
    click('[value=another]')
    expect(find("#item-editor [name=name]")).to_have_value("")
    assert find('[name=category] option:checked').inner_text()=='Coffee'
    print('PASS category, inline ingredients, recipe totals, responsive layout, save another')
    click('#item-editor [data-library=cancel]')
    click('[data-item-tab=categories]')
    find('.rule-card').filter(has_text='Coffee').locator('[data-library=in-category]').click()
    assert find('[name=category] option:checked').inner_text()=='Coffee'
    def products(ctx=admin):
        return {x['name']:x for x in api('catalog?branch='+br,ctx=ctx)['products']}
    items=products()
    item=items['Flat white']
    assert int(item['cost_cents'])==3390
    for name in ['Beans','Milk','Cups']:
        api('stock',dict(product=items[name]['id'],branch=br,delta=2,threshold=0,remarks='Opening stock'))
    for x in products(staff).values():
        assert x['cost_cents'] is None and 'extraCost' not in x['details'] and 'pack' not in x['details']
    register=browser.new_page(storage_state=staff.storage_state(),reduced_motion='reduce')
    register.goto(origin+'/pos')
    finish_guide(register)
    register.locator('[data-choose="'+item['id']+'"]').wait_for()
    assert not register.locator('.categories').get_by_text('Ingredients').count()
    for name in ['Beans','Milk','Cups']:
        assert not register.locator('[data-choose="'+items[name]['id']+'"]').count()
    register.close()
    def sale(x):
        return dict(branch=br,payment='CASH',tender=12000,items=[dict(product=x['id'],qty=1)],request=str(uuid.uuid4()))
    api('checkout',sale(items['Beans']),409,staff)
    api('products/bulk',dict(ids=[items['Milk']['id']],active=False),409,method='PATCH')
    first=api('checkout',sale(item),ctx=staff)
    def stock():
        rows=products()
        return [float(rows[n]['stock']) for n in ['Beans','Milk','Cups']]
    def cost():
        return api('insights?from=2020-01-01&to=2099-12-31')['total']['cost']
    assert stock()==[1.982,1.85,1] and cost()==3390
    milk=items['Milk']
    click('#item-editor [data-library=cancel]')
    find('#item-category').select_option('')
    find('[data-library=edit][data-id="'+milk['id']+'"]').click()
    expect(find('[name=measure]')).to_have_value('ml')
    expect(find('[name=size]')).to_have_value('750')
    find('[name=packPrice]').fill('75')
    submit()
    find('[data-library=edit][data-id="'+item['id']+'"]').click()
    expect(find('[name=cost]')).to_have_value('35.40')
    assert [x.input_value() for x in find('[name=partQty]').all()]==['18','150','1']
    assert int(products()['Flat white']['cost_cents'])==3540
    assert cost()==3390
    api('checkout',sale(item),ctx=staff)
    assert cost()==3390+3540 and stock()==[1.964,1.7,0]
    api('checkout',sale(item),409,staff)
    api('returns',dict(sale=first['id'],reason='Return',confirmed=True,restock=True))
    assert stock()==[1.982,1.85,1] and cost()==3540
    assert not errors,errors
    print('PASS cashier privacy, in-use protection, measured stock, repricing, shortages and refunds')
    browser.close()

