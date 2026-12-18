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
            b=pw.chromium.launch(executable_path=os.environ.get('CHROME_BIN') or shutil.which('google-chrome') or shutil.which('chromium'),headless=True,args=['--disable-dev-shm-usage'])
            page_errors=[]
            def newtab(w,h):
                p=b.new_page(viewport={"width":w,"height":h},is_mobile=w<500,has_touch=w<500)
                p.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base+'/') else route.abort())
                p.set_default_timeout(6500)
                p.on('pageerror',lambda e: page_errors.append(str(e)))
                p.on("response",lambda r:print('API ERROR',r.status,r.url) if '/api/' in r.url and r.status>=400 else None)
                return p
            start=newtab(320,800)
            start.goto(base+'/')
            start.wait_for_selector('.lang-picker[open]')
            assert start.locator('.lang-picker [data-l]:not(.dismiss)').count()==4
            start.keyboard.press('Escape')
            start.wait_for_url('**/*?lang=nl')
            start.wait_for_selector('.order-link[href*="lang=nl"]')
            start.click('.order-link')
            start.wait_for_selector('#products article')
            assert not start.locator('.lang-picker[open]').count()
            start.close()
            for lang in ['nl','uk','en','fr']:
                p=newtab(320,800)
                for route,selector in [('/', '.order-link'),('/order/','#products article'),('/privacy/','article p')]:
                    p.goto(base+route+'?lang='+lang)
                    p.wait_for_selector(selector)
                    if route=='/': p.wait_for_selector('.order-link[href*="lang="]')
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
                    if method=='card':
                        p.click('#body .drink-option [data-plus="7"]')
                        p.click('#body .drink-option [data-plus="7"]')
                    else:
                        p.click('#continue')
                        p.click('#products [data-plus="0"]')
                    print('cart',p.locator('#body .sum').all_inner_texts())
                    p.click('#next')
                    p.get_by_text('TEST · Grote Markt',exact=False).click()
                    p.click('#use')
                    if method=='card':
                        p.click('#close')
                        p.select_option('#language','fr')
                        p.wait_for_url('**/*?lang=fr')
                        p.wait_for_selector('#products article')
                        assert 'Grote Markt' in p.inner_text('#place')
                        assert p.inner_text('#count')=='3'
                        p.select_option('#language',language)
                        p.wait_for_url('**/*?lang='+language)
                        p.wait_for_selector('#products article')
                        p.click('#cart')
                        p.click('#next')
                        p.click('#use')
                    p.fill('#details [name=name]','Test Shop')
                    p.fill('#details [name=phone]','+32 000 00 00 00')
                    p.select_option('#details [name=method]',method)
                    assert p.locator('#buy').is_disabled()
                    p.check('[name=accepted]')
                    if method=='card':
                        def lose_reply(route):
                            result=route.fetch()
                            assert result.status==201
                            route.abort()
                        p.route('**/api/orders',lose_reply,times=1)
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
                    action('next')
                    a.fill('#form [name=eta]','30')
                    modalok()
                    a.wait_for_selector(sel+'.accepted')
                    # Inspect the DOM that would be sent to a thermal printer. Never print on hardware.
                    a.evaluate("window.print=()=>{}")
                    action('kitchen')
                    a.locator('#ticket h2').wait_for(state='attached')
                    assert 'Test Shop' not in a.locator('#ticket').text_content()
                    assert 'Grote Markt' not in a.locator('#ticket').text_content()
                    a.wait_for_selector(sel+' [data-act="kitchen"]:has-text("Копія")')
                    Path('tests/results').mkdir(parents=True,exist_ok=True)
                    a.pdf(path='tests/results/kitchen.pdf',width='80mm',height='160mm')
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
                    a.pdf(path='tests/results/courier.pdf',width='80mm',height='190mm')
                    action('pay')
                    a.check('#form input[name=paid]')
                    modalok()
                    action('next')
                    a.wait_for_selector(sel+'.delivered')
                    p.reload()
                    p.wait_for_selector('#download')
                    with p.expect_download() as save:
                        p.click('#download')
                    confirmation=save.value.path().read_text()
                    assert oid in confirmation and ('Прийнято' if method=='card' else 'Aanvaard') in confirmation
                    print('delivered with recorded payment',method)
                    a.close()
                except Exception as e:
                    print('failed',str(e)[:360],p.locator("body").inner_text()[-450:])
                    if a and not a.is_closed(): print(a.locator("body").inner_text()[-450:])
                    raise
                p.close()
            admin=newtab(390,860)
            admin.goto(base+'/admin/')
            admin.click('[data-page="stats"]')
            admin.wait_for_selector('.tiles')
            assert '37,50' in admin.locator('.tiles').inner_text()
            assert '18,75' in admin.locator('.tiles').inner_text()
            for mode in ['week','month','year','custom','day']:
                admin.select_option('#period [name=period]',mode)
                assert '37,50' in admin.locator('.tiles').inner_text()
            with admin.expect_download() as saved:
                admin.click('[data-act=csv]')
            assert 'Test Shop' not in saved.value.path().read_text()
            admin.click('[data-page=menu]')
            edit='[data-act=product][data-product=classic]'
            admin.click(edit)
            admin.set_input_files('input[data-upload=photo]', 'order/assets/mini.webp')
            admin.click('[data-upload=photo] + .crop button')
            admin.wait_for_selector('#form [name=photo] option[value*="/media/"]',state='attached')
            admin.click('#form form .dialog-actions .hot')
            admin.locator('dialog[open]').wait_for(state='hidden')
            demo=newtab(375,800)
            demo.goto(base+'/order/?lang=uk')
            demo.wait_for_selector('#products [data-show="0"] img[src^="/media/"]')
            admin.click(edit)
            admin.select_option('#form select[name=photo]','')
            admin.click('#form form .dialog-actions .hot')
            admin.locator('dialog[open]').wait_for(state='hidden')
            demo.reload()
            demo.wait_for_selector('#products [data-show="0"] img[src$="classic.webp"]')
            admin.click('[data-page=settings]')
            admin.wait_for_selector('#prefs')
            admin.locator('details').filter(has_text='Попередній перегляд GDPR до збереження').locator('summary').click()
            admin.select_option('[name=previewLang]','en')
            assert 'Orders' in admin.locator('#prefs article').inner_text()
            admin.fill('#prefs [name=fee]','4')
            admin.click('#prefs button.hot')
            admin.get_by_text('Збережено',exact=True).wait_for()
            admin.reload()
            admin.click('[data-page=settings]')
            assert float(admin.input_value('#prefs [name=fee]'))==4
            print('Staff on mobile: periods, CSV, photo upload/restore and settings OK')
            b.close()
            assert not page_errors,page_errors
    finally:
        service.terminate()
