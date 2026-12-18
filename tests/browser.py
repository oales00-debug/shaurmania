"""Only exercise a loopback preview with in-memory SQLite and fixture contacts."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from subprocess import Popen
from urllib.request import urlopen
from time import sleep
import shutil, os

base="http://127.0.0.1:17947"
with Popen(["node", "preview.mjs"], env={**os.environ,"PORT":"17947","DEMO_ROLE":"owner"}) as service:
    try:
        for _ in range(80):
            if service.poll() is not None: raise RuntimeError("Preview failed")
            try:
                with urlopen(base+'/order/',timeout=1) as resp:
                    if resp.status==200: break
            except OSError: sleep(.1)
        else: raise RuntimeError("Preview not ready")
        with sync_playwright() as pw:
            b=pw.chromium.launch(executable_path=shutil.which('google-chrome') or shutil.which('chromium'),headless=True,args=['--disable-dev-shm-usage'])
            page_errors=[]
            def newtab(w,h):
                p=b.new_page(viewport={"width":w,"height":h},is_mobile=w<500,has_touch=w<500)
                p.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base+'/') else route.abort())
                p.set_default_timeout(3200)
                p.on('pageerror',lambda e: page_errors.append(str(e)))
                p.on("response",lambda r:print('API ERROR',r.status,r.url) if '/api/' in r.url and r.status>=400 else None)
                return p
            for lang in ['nl','uk','en','fr']:
                p=newtab(320,800)
                for route,selector in [('/', '.order-link'),('/order/','#products article'),('/privacy/','article p')]:
                    p.goto(base+route+'?lang='+lang)
                    p.wait_for_selector(selector)
                    assert p.locator('html').get_attribute('lang')==lang
                    assert not p.locator('dialog.lang-picker[open]').count()
                    if route=='/': assert p.locator('.order-link').get_attribute('href').endswith('lang='+lang)
                p.close()
                print('Home, menu and privacy',lang)
            for w,method,language in [(375,'card','uk'),(1280,'qr','nl')]:
                p=newtab(w,850)
                a=None
                try:
                    p.goto(base+'/order/')
                    p.wait_for_selector('.lang-picker[open]')
                    print('menu',w,p.locator('.lang-picker button:not(.dismiss)').count(),p.locator('html').get_attribute('lang'))
                    p.click('.lang-picker [data-l="'+language+'"]')
                    p.wait_for_url('**/*?lang='+language)
                    p.wait_for_selector('button[data-plus="2"]')
                    print('products',p.locator('#products article').count(),p.locator('#open-now').inner_text())
                    p.click('#products [data-plus="2"]')
                    assert p.locator('#next').is_disabled()
                    p.click('#body .drink-option [data-plus="7"]')
                    p.click('#body .drink-option [data-plus="7"]')
                    print('cart',p.locator('#body .sum').all_inner_texts())
                    p.click('#next')
                    p.get_by_text('TEST · Grote Markt',exact=False).click()
                    p.click('#use')
                    p.fill('#details [name=name]','Test Shop')
                    p.fill('#details [name=phone]','+32 000 00 00 00')
                    p.select_option('#details [name=method]',method)
                    assert p.locator('#buy').is_disabled()
                    p.check('[name=accepted]')
                    p.click('#buy')
                    p.wait_for_selector('#receipt')
                    oid=p.locator('#receipt').inner_text().splitlines()[1]
                    print('placed',oid,p.locator('#progress').inner_text())
                    p.reload()
                    p.wait_for_selector('#receipt')
                    assert p.locator('#receipt').inner_text().splitlines()[1]==oid
                    a=newtab(1260,820)
                    a.goto(base+'/admin/')
                    sel='article[data-id="'+oid+'"]'
                    a.wait_for_selector(sel)
                    print('admin order',a.locator(sel).inner_text()[:175])
                    def action(key):
                        a.click(sel+' [data-act="'+key+'"]')
                    def modalok():
                        a.click('#form button.hot')
                        a.locator('dialog[open]').wait_for(state="hidden")
                    # Inspect the DOM that would be sent to a thermal printer. Never print on hardware.
                    a.evaluate("window.print=()=>{}")
                    action('kitchen')
                    a.locator('#ticket h2').wait_for(state='attached')
                    assert 'Test Shop' not in a.locator('#ticket').text_content()
                    assert 'Grote Markt' not in a.locator('#ticket').text_content()
                    a.wait_for_selector(sel+' [data-act="kitchen"]:has-text("Копія")')
                    action('next')
                    a.fill('#form [name=eta]','30')
                    modalok()
                    for s in ['accepted','preparing']:
                        a.wait_for_selector(sel+'.'+s)
                        action('next')
                    a.wait_for_selector(sel+'.ready')
                    action('assign')
                    a.select_option('#form [name=courier]','owner@test.local')
                    modalok()
                    action('next')
                    a.wait_for_selector(sel+'.out')
                    action('courier')
                    a.locator('#ticket').filter(has_text='Test Shop').wait_for(state='attached')
                    assert 'Grote Markt' in a.locator('#ticket').text_content()
                    a.wait_for_selector(sel+' [data-act="courier"]:has-text("Копія")')
                    action('pay')
                    a.check('#form input[name=paid]')
                    modalok()
                    action('next')
                    a.wait_for_selector(sel+'.delivered')
                    print('delivered with recorded payment',method)
                    a.close()
                except Exception as e:
                    print('failed',str(e)[:360],p.locator("body").inner_text()[-450:])
                    if a and not a.is_closed(): print(a.locator("body").inner_text()[-450:])
                    raise
                p.close()
            b.close()
            assert not page_errors,page_errors
    finally:
        service.terminate()
