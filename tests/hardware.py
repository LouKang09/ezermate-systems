"""Hardware regression test. Use a disposable localhost database with the POS server running."""
import base64
import os
import re
import uuid
import fitz
from playwright.sync_api import sync_playwright

origin = os.environ['POS_PUBLIC_ORIGIN']
assert re.fullmatch(r'http://localhost:\d+', origin)
headers = {'Origin': origin, 'X-Ez-Pos': '1'}
password = str(uuid.uuid4())
owner = password+'@example.invalid'
cashier = 'cashier-'+owner

def setup(request):
    def api(path, data=None, method=None):
        res = request.fetch(origin+'/api/pos/'+path, headers=headers, data=data,
                            method=method or ('POST' if data else 'GET'))
        assert res.ok, res.text()
        return res.json()
    api('register', dict(email=owner, password=password, name='Manager', business='Test shop'))
    api('platform/login', dict(key=os.environ['POS_PLATFORM_ADMIN_KEY']))
    account = next(x for x in api('platform/accounts') if x['owner_email']==owner)
    opts = dict(workspace=account['id'], remarks='Hardware QA')
    api('platform/review', dict(**opts, decision='APPROVED', emailReviewed=True), 'PATCH')
    api('platform/subscription', dict(**opts, plan='Test', status='TRIAL', amount=0), 'PATCH')
    api('login', dict(email=owner, password=password))
    api('branches', dict(name='Main'))
    api('categories', dict(name='Drinks'))
    catalog = api('catalog')
    branch = catalog['branches'][0]['id']
    api('products', dict(category=catalog['categories'][0]['id'], name='Café latte'+chr(27)+'p with a very long product description',
                         sku='Latte', price=12550, cost=5000, track=False))
    api('users', dict(branch=branch, name='Staff', role='CASHIER', email=cashier, password=password))

def finish_guide(page):
    dialog=page.locator('#walkthrough')
    dialog.wait_for()
    for _ in range(50):
        button=dialog.locator('[data-next]:enabled')
        done=button.inner_text()=='Finish'
        button.click()
        if done:
            dialog.wait_for(state='detached')
            return
    raise AssertionError('Guide did not finish')

mock = """
window.print=()=>{};
window.jobs=[];
window.failJob=false;
const alt={interfaceClass:7,alternateSetting:0,endpoints:[{type:'bulk',direction:'out',endpointNumber:2}]};
const config={configurationValue:1,interfaces:[{interfaceNumber:3,alternate:alt,alternates:[alt]}]};
const printer={
  configurations:[config],productName:'Test printer',opened:false,
  async open(){this.opened=true},async close(){this.opened=false},
  async selectConfiguration(c){if(c!==1)throw Error();this.configuration=config},
  async claimInterface(i){if(i!==3)throw Error()},
  async transferOut(ep,data){
    if(ep!==2)throw Error();
    jobs.push(Array.from(data));
    return {status:failJob?'stall':'ok',bytesWritten:data.length}
  }
};
Object.defineProperty(navigator,'usb',{value:{addEventListener(){},async requestDevice(){return printer}}});
"""
if __name__ == '__main__':
  with sync_playwright() as p:
    setup(p.request.new_context())
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'), args=['--disable-gpu'])
    page=browser.new_page(viewport={'width':1280,'height':900},user_agent='Mozilla/5.0 (Linux; Android 13) Chrome/125')
    page.set_default_timeout(5000)
    errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(mock)
    # Capture the Android handoff in the test page without launching a real app.
    def rawbt(route):
        js=route.fetch().text().replace('window.location.href=rawIntent(bytes)','window.lastIntent=rawIntent(bytes)')
        route.fulfill(content_type='text/javascript', body=js)
    page.route('**/pos-hardware.js*',rawbt)
    page.goto(origin+'/pos')
    find=page.locator
    def click(q): find(q).click()
    seen=set()
    def login(email):
        find('input[name=email]').fill(email)
        find('input[name=password]').fill(password)
        click('[data-form=login] .primary')
        find('.shell').wait_for()
        if email not in seen:
            seen.add(email)
            finish_guide(page)
    def choose(name,value): find(('#hardware-form ' if name!='payment' else '')+'[name='+name+']').select_option(value)
    def wait(s):
        for _ in range(100):
            if page.evaluate(s): return
            page.wait_for_timeout(50)
        raise AssertionError(s)
    def send_job(selector):
        n=page.evaluate('jobs.length')
        click(selector)
        wait('jobs.length === '+str(n+1))
        return bytes(page.evaluate('jobs.at(-1)'))
    def sale(payment='CASH'):
        click('.tile')
        choose('payment',payment)
        if payment!='CASH': find('[name=reference]').fill('test')
        click('[data-form=checkout] .primary')
        find('#receipt-dialog').wait_for()
    def close():
        click('#dismiss')
        find('#receipt-dialog').wait_for(state='detached')
    def check_width(width):
        pdf=fitz.open(stream=page.pdf(width=str(width)+'mm',height='210mm'),filetype='pdf')
        assert len(pdf)==1
        text=pdf[0].get_text()
        assert 'PRINTER TEST' in text and '125.50' in text and 'Account' not in text, text
        assert max(w[2] for w in pdf[0].get_text('words')) <= width*72/25.4
        page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    login(owner)
    click('nav [data-view=account]')
    for width in (58,80):
        choose('width',str(width))
        click('#test-print')
        check_width(width)
    choose('width','58')
    choose('mode','usb')
    choose('drawer','2')
    click('#choose-usb')
    test=send_job('#test-print')
    assert test.startswith(b'\x1b@') and b'\x1bp' not in test
    assert all(len(line)<=32 for line in test[2:].splitlines())
    page.once('dialog',lambda d:d.accept())
    assert send_job('#test-drawer')==bytes([27,64,27,112,0,50,200])
    click('#hardware-form .primary')
    click('aside [data-action=logout]')
    login(cashier)
    click('[data-action=printer-settings]')
    assert find('[name=drawer]').is_disabled()
    assert find('#test-drawer').is_hidden()
    click('nav [data-view=pos]')
    sale()
    job=send_job('#hw-print')
    assert job.startswith(bytes([27,64,27,112,0,50,200]))
    assert job.count(b'\x1bp')==1 and b'Cafe latte' in job
    assert all(len(line)<=32 for line in job[7:].splitlines())
    assert b'\x1bp' not in send_job('#hw-print')
    close()
    click('nav [data-view=transactions]')
    click('button[data-receipt]')
    assert b'\x1bp' not in send_job('#hw-print')
    close()
    click('nav [data-view=pos]')
    sale()
    assert send_job('#drawer-only')==bytes([27,64,27,112,0,50,200])
    assert find('#drawer-only').is_hidden()
    assert b'\x1bp' not in send_job('#hw-print')
    close()
    sale('GCASH')
    assert find('#drawer-only').is_hidden()
    assert b'\x1bp' not in send_job('#hw-print')
    close()
    sale()
    page.evaluate('failJob=true')
    send_job('#hw-print')
    wait("document.querySelector('#receipt-dialog [role=status]').textContent.includes('sale is saved')")
    page.evaluate('failJob=false')
    assert b'\x1bp' not in send_job('#hw-print')
    close()
    click('aside [data-action=logout]')
    login(owner)
    click('nav [data-view=account]')
    choose('drawer','5')
    find('[name=automatic]').check()
    click('#hardware-form .primary')
    click('aside [data-action=logout]')
    login(cashier)
    click('[data-action=printer-settings]')
    click('#choose-usb')
    click('nav [data-view=pos]')
    n=page.evaluate('jobs.length')
    sale()
    wait('jobs.length === '+str(n+1))
    assert bytes(page.evaluate('jobs.at(-1)')).startswith(bytes([27,64,27,112,1,50,200]))
    close()
    page.reload()
    sale()
    wait("document.querySelector('#receipt-dialog [role=status]').textContent.includes('disconnected')")
    assert page.evaluate('jobs.length')==0
    assert send_job('#hw-print').startswith(bytes([27,64,27,112,1,50,200]))
    close()
    click('aside [data-action=logout]')
    login(owner)
    click('nav [data-view=account]')
    choose('mode','rawbt')
    choose('width','80')
    click('#hardware-form .primary')
    click('aside [data-action=logout]')
    login(cashier)
    page.set_viewport_size({'width':390,'height':820})
    sale()
    click('#hw-print')
    uri=page.evaluate('lastIntent')
    assert uri.endswith('#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;')
    payload=base64.b64decode(uri.split(',')[1].split('#')[0])
    assert payload.startswith(bytes([27,64,27,112,1,50,200]))
    assert b'PHP 125.50' in payload and max(map(len,payload[7:].splitlines()))<=42
    assert find('#receipt-dialog').evaluate('(el)=>el.scrollWidth<=el.clientWidth')
    close()
    click('[data-action=printer-settings]')
    assert find('#hardware-form').evaluate('(el)=>el.scrollWidth<=el.clientWidth')
    assert not errors,errors
    print('PASS receipt PDFs, USB commands, drawer permissions, cash, GCash, retries, reprints, automatic USB, Android intent and mobile layout')
