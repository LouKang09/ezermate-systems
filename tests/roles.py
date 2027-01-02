"""Use a fresh localhost database. Exercise a shared device without reloading between users."""
import os
from playwright.sync_api import sync_playwright
from hardware import setup, origin, headers, owner, cashier, password, finish_guide

with sync_playwright() as p:
    ctx = p.request.new_context()
    setup(ctx)
    browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'), args=['--no-sandbox', '--disable-gpu'])
    page = browser.new_page(reduced_motion='reduce')
    page.set_default_timeout(5500)
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    find = page.locator

    def layouts():
        for width in [320, 390, 768, 1024, 1440]:
            page.set_viewport_size(dict(width=width, height=840))
            page.wait_for_timeout(80)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (page.url, width)
            if find('.profile-grid').count():
                assert find('[data-action=logout]').count()==1
                button=find('.pagehead [data-tour]')
                button.locator('svg').wait_for()
                assert button.locator('svg').count()==1
                delta=button.evaluate('''el=>{
                    const range=document.createRange()
                    range.selectNodeContents(el.lastChild)
                    const txt=range.getBoundingClientRect(), icon=el.querySelector('svg').getBoundingClientRect()
                    return Math.abs((txt.top+txt.bottom-icon.top-icon.bottom)/2)
                }''')
                assert delta<=1.5,(width,delta)
                if find('[data-mobile-menu]').is_visible():
                    find('[data-mobile-menu]').click()
                    find('aside [data-action=logout]').wait_for()
                    page.keyboard.press('Escape')
                if os.getenv('REVIEW') and width in [390,1440]:
                    page.screenshot(path=f"/tmp/{'owner' if find('.account-plan').count() else 'cashier'}-{width}.png")

    def sign_in(email):
        find('input[name=email]').fill(email)
        find('input[name=password]').fill(password)
        find('[data-form=login] .primary').click()
        find('.shell').wait_for()

    page.goto(origin)
    find('#products button').first.wait_for()
    layouts()
    for width in [320,390,768,940,1440]:
        page.set_viewport_size(dict(width=width,height=900))
        page.wait_for_timeout(100)
        if os.getenv('REVIEW'):
            find('#pricing').screenshot(path=f'/tmp/plans-{width}.png')
        if width>=940:
            pro,business=[find('#'+key+'-plan .btn').bounding_box() for key in ['pro','business']]
            assert abs(pro['y']-business['y'])<1 and pro['x']<business['x']
    for key in ['business','pro']:
        panel=find('#'+key+'-plan')
        panel.locator('button').click()
        assert panel.locator('details[open]').count()==panel.locator('details').count()>0
        assert find('#pricing details[open]').count()==panel.locator('details').count()
        layouts()
        panel.locator('button').click()
        assert find('#pricing details[open]').count()==0
        panel.locator('a[data-plan]').click()
        assert find('select[name=interest]').input_value()=='Ezermate '+key.title()
        assert find('select[name=service]').input_value()=='POS & sales management'
    print('PASS independent plan comparison, inquiry selection and quote alignment')
    find('#sell').click()
    find('#again').click()
    page.goto(origin+'/pos#register')
    find('input[name=business]').wait_for()
    layouts()
    applicant = 'trial-'+owner
    for k,v in dict(business='Cebu Test',name='Test Owner',email=applicant,password=password).items():
        find(f'input[name={k}]').fill(v)
    find('[data-form=register] .primary').click()
    find('.entry-notice [data-action=show-login]').click()
    find('input[name=email]').fill(applicant)
    find('input[name=password]').fill(password)
    find('[data-form=login] .primary').click()
    find('.entry-notice [data-action=logout]').click()
    find('[data-form=login]').wait_for()
    layouts()
    assert 'pin' not in find('.entry-card').inner_text().lower()
    assert 'No sample products' not in find('body').inner_text()
    for kind in ['text', 'password']:
        find('[data-password-toggle]').click()
        assert find('input[name=password]').get_attribute('type') == kind

    sign_in(owner)
    finish_guide(page)
    find('nav [data-view=account]').click()
    find('#appearance-form').wait_for()
    find('.account-plan').wait_for()
    layouts()
    find('aside [data-action=logout]').click()
    find('[data-form=login]').wait_for()
    # Inspect DOM insertions as well as settled pages. This catches a brief wrong
    # step that disappears before a conventional visibility assertion runs.
    page.evaluate("""() => {
      window.badSteps = [];
      window.seenSteps = [];
      const ownerOnly = '.account-plan,#appearance-form,#branch-select,[data-upgrade],[data-view=users],[data-view=catalog],[data-view=settings]';
      const forbidden = /Create your first branch|Create a branch|Your plan|Set a branch target|Create items with a command|Receive stock in stages|Create offers in Items|Manage public pricing|Test the printer and drawer|Build a visual menu|Assign a cashier|Compare your access|Review sales and margins/;
      new MutationObserver(records => {
        for (const change of records) {
          for (const node of change.addedNodes) {
            if (node.matches?.(ownerOnly) || node.querySelector?.(ownerOnly) ||
                forbidden.test(node.textContent)) badSteps.push(node.textContent.slice(0,120));
            if (change.target.id === 'lesson-title') seenSteps.push(node.textContent);
          }
        }
      }).observe(document.body,{childList:true,subtree:true});
    }""")
    sign_in(cashier)
    finish_guide(page)
    assert 'Welcome to your register' in page.evaluate('seenSteps')
    assert 'Count the opening float' in page.evaluate('seenSteps')
    find('#product-search').wait_for()
    layouts()
    find('nav [data-view=account]').click()
    find('.privileges').wait_for()
    assert 'Main' in find('.privileges').inner_text()
    layouts()
    find('[data-tour]').click()
    finish_guide(page)
    assert page.evaluate('seenSteps.filter(x=>x==="Prepare your printer").length') == 2
    assert page.evaluate('badSteps') == [], page.evaluate('badSteps')
    find('aside [data-action=logout]').click()
    find('[data-form=login]').wait_for()
    resp = ctx.patch(origin+'/api/pos/settings',headers=headers,data=dict(CASH=True,shifts=False,held=False))
    assert resp.ok, resp.text()
    page.evaluate('seenSteps = []')
    sign_in(cashier)
    find('#product-search').wait_for()
    find('nav [data-view=help]').click()
    assert 'close a shift' not in find('#help-panel').inner_text()
    find('[data-tour]').click()
    finish_guide(page)
    assert 'Count the opening float' not in page.evaluate('seenSteps')
    assert page.evaluate('badSteps') == [], page.evaluate('badSteps')
    assert not errors, errors
    print('PASS storefront, password entry, account layouts, role transitions, cashier guide and replay')
    browser.close()
