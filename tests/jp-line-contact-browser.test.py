"""Japanese LINE channel integration test with disposable SQLite data.
All Google and non-local navigation intercepted; no real LINE messages."""
import json, os, pathlib, subprocess, tempfile, time, urllib.request
from urllib.parse import urlsplit,parse_qs
from playwright.sync_api import sync_playwright, expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
PORT=os.environ.get('TNG_LINE_TEST_PORT','39518')
LOCAL='http://127.0.0.1:'+PORT
PUBLIC='https://tngtokyo.jp'
URL='https://lin.ee/yP90vn6'
SHOTS=pathlib.Path(os.environ.get('TNG_LINE_SHOTS','/tmp/tng-line-contact-20261230/shots'))
SHOTS.mkdir(parents=True,exist_ok=True)
CHROME=os.environ.get('TNG_TEST_CHROME','/usr/bin/chromium')

def getapi(path):
    with urllib.request.urlopen(LOCAL+path,timeout=5) as r:return json.loads(r.read())
def events(p,name=None):
    return [a for a in p.evaluate('Array.from(window.dataLayer||[], a=>Array.from(a))') if a[0]=='event' and (name is None or a[1]==name)]
def open_context(browser,width,mode='normal',dpr=1):
    ctx=browser.new_context(viewport={'width':width,'height':844 if width<600 else 1000},is_mobile=width<600,has_touch=width<600,device_scale_factor=dpr)
    trace={'ga':[],'line':[],'qr':[]}
    def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='www.googletagmanager.com':
            trace['ga'].append(r.request.url);r.fulfill(status=200,content_type='application/javascript',body='window.__gaMockLoaded=true;');return
        if u.hostname=='lin.ee':
            trace['line'].append(r.request.url);r.fulfill(status=200,content_type='text/html',body='<title>LINE link mock only</title>');return
        if u.hostname!='tngtokyo.jp':r.abort();return
        if u.path=='/assets/analytics-config.json':
            r.fulfill(status=200,content_type='application/json',body=json.dumps({'approved_privacy_version':7}));return
        if u.path=='/api/legal/pages':
            r.fulfill(status=200,content_type='application/json',body=json.dumps({'pages':[{'slug':'privacy','version':7,'titles':{'ja':'プライバシー','en':'Privacy','zh':'隐私'}}]}));return
        if u.path=='/api/legal/ko/pages':
            r.fulfill(status=200,content_type='application/json',body='{"pages":[]}');return
        if u.path=='/assets/contact/line-tng.png':trace['qr'].append(r.request.url)
        if u.path=='/assets/concierge-channels.json' and mode=='invalid':
            c=json.loads((ROOT/'public/assets/concierge-channels.json').read_text());c['lineJaUrl']='https://bad.invalid/'
            r.fulfill(status=200,content_type='application/json',body=json.dumps(c));return
        dest=LOCAL+u.path+('?' + u.query if u.query else '')
        try:r.fulfill(response=r.fetch(url=dest))
        except Exception as e:
            if 'closed' not in str(e).lower() and 'disposed' not in str(e).lower():raise
    ctx.route('**/*',route)
    p=ctx.new_page();p.set_default_timeout(10000)
    errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
    return ctx,p,trace,errors
def check_ja(p):
    expect(p.locator('html')).to_have_attribute('lang','ja')
    expect(p.locator('#contactChannels .channel-line-ja')).to_have_count(1)
    expect(p.locator('.channel-line-ja strong')).to_have_text('LINEで相談する')
    expect(p.locator('.line-ja-id')).to_have_text('LINE ID: @849zykgf')
    btn=p.locator('.line-ja-action')
    expect(btn).to_have_attribute('href',URL);expect(btn).to_be_visible()
    expect(p.locator('#contactChannels')).not_to_contain_text('WeChat')
    expect(p.locator('#contactChannels img')).to_have_count(1)
    expect(p.locator('.channel-line-ja img')).to_have_attribute('src','/assets/contact/line-tng.png')
    p.wait_for_function("document.querySelector('.channel-line-ja img').complete && document.querySelector('.channel-line-ja img').naturalWidth===540")
    assert p.locator('#contactChannels a[href^="mailto:"]').get_attribute('href').startswith('mailto:info@tngtokyo.jp?')
    assert p.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    assert btn.bounding_box()['height']>=48
    assert btn.evaluate("el=>getComputedStyle(el).backgroundColor")=='rgb(6, 199, 85)'
def current_view(p,lang):
    expect(p.locator('#contactChannels a[href^="mailto:"]')).to_be_visible()
    expect(p.locator('#contactChannels')).to_contain_text('WeChat')
    expect(p.locator('#contactChannels img')).to_have_attribute('src','/assets/contact/wechat-tng.png')
    expect(p.locator('.channel-line-ja')).to_have_count(0)
    expect(p.locator('html')).to_have_attribute('lang','zh-Hans' if lang=='zh' else lang)

with tempfile.TemporaryDirectory(prefix='tng-line-contact-db-') as td:
  env={**os.environ,'DATABASE_PATH':td+'/local.sqlite','PORT':PORT,'ADMIN_INITIAL_PASSWORD':'local-tng-line-test-only','NODE_ENV':'test','TNG_KO_PREVIEW':'1'}
  proc=subprocess.Popen(['node','server.js'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  try:
    for _ in range(100):
      try:
        if getapi('/api/settings')['ko_preview'] is True:break
      except:time.sleep(.15)
    else:raise RuntimeError('local server not ready')
    with sync_playwright() as pw:
      browser=pw.chromium.launch(executable_path=CHROME,args=['--no-sandbox','--disable-dev-shm-usage'])
      for label,width,dpr in [('iPhone',390,2),('Android',412,2),('PC',1280,1)]:
        ctx,p,trace,err=open_context(browser,width,dpr=dpr)
        p.goto(PUBLIC+'/?lang=ja')
        expect(p.locator('#app h1').first).to_be_visible()
        p.locator('a[href="/contact.html?lang=ja&target=general"]').first.click()
        check_ja(p)
        expect(p.locator('#tng-cookie-banner')).to_be_visible()
        p.get_by_role('button',name='拒否する',exact=True).click()
        assert not trace['ga'] and not events(p)
        p.screenshot(path=str(SHOTS/f'TNG-LINE-JP-{label}.png'),full_page=True)
        before=p.locator('#contactChannels a[href^="mailto:"]').get_attribute('href')
        for lang in ['en','zh','ko']:
          p.locator(f'[data-contact-lang="{lang}"]').click();current_view(p,lang)
          assert p.locator('a[href^="mailto:"]').get_attribute('href').startswith('mailto:info@tngtokyo.jp?')
        p.locator('[data-contact-lang="ja"]').click();check_ja(p)
        assert p.locator('#contactChannels a[href^="mailto:"]').get_attribute('href')==before
        assert not err,err
        ctx.close()
        print(f'PASS {label}: actual entry, Japanese LINE UI, 3 unchanged language views, original email, fit, Cookie decline')
      ctx,p,trace,err=open_context(browser,390)
      p.goto(PUBLIC+'/contact.html?lang=ja&target=general');check_ja(p)
      p.locator('.line-ja-action').evaluate("a=>a.addEventListener('click',e=>e.preventDefault())")
      p.locator('.line-ja-action').click();assert not trace['ga'] and not events(p)
      p.get_by_role('button',name='拒否する',exact=True).click()
      p.locator('.line-ja-action').click();assert not trace['ga'] and not events(p)
      p.locator('#tng-cookie-settings').click();p.get_by_role('button',name='同意する',exact=True).click()
      p.wait_for_function("window.__gaMockLoaded===true")
      p.locator('.line-ja-action').click()
      p.wait_for_function("(window.dataLayer||[]).some(a=>a[0]==='event'&&a[1]==='contact_channel_click')")
      exact=events(p,'contact_channel_click')
      assert len(exact)==1 and exact[0][2]['provider']=='line',exact
      assert exact[0][2]['content_language']=='ja' and exact[0][2]['page_type']=='concierge'
      serialized=json.dumps(exact,default=str)
      assert '849zykgf' not in serialized and 'lin.ee' not in serialized and 'yP90vn6' not in serialized
      p.goto(PUBLIC+'/contact.html?lang=ja&target=store&store_id=987&name=PRIVATE-SYNTHETIC%40example.invalid');check_ja(p)
      assert 'PRIVATE-SYNTHETIC' in p.locator('#contactChannels a[href^="mailto:"]').get_attribute('href')
      assert p.locator('.line-ja-action').get_attribute('href')==URL
      p.locator('.line-ja-action').evaluate("a=>a.addEventListener('click',e=>e.preventDefault())")
      p.locator('.line-ja-action').click()
      assert not events(p) and not err,err
      # Actual click is intercepted in the browser, never reaches LINE.
      p.goto(PUBLIC+'/contact.html?lang=ja');check_ja(p)
      p.locator('.line-ja-action').click()
      expect(p).to_have_url(URL)
      assert trace['line']==[URL]
      ctx.close()
      print('PASS consent gate and existing contact_channel_click(provider=line); no link/ID or inquiry PII sent; clicked exact URL against stub')
      ctx,p,trace,err=open_context(browser,390,mode='invalid')
      p.goto(PUBLIC+'/contact.html?lang=ja')
      expect(p.locator('#contactChannels a[href^="mailto:"]')).to_be_visible()
      expect(p.locator('.channel-line-ja')).to_have_count(0)
      expect(p.locator('#contactChannels')).not_to_contain_text('WeChat')
      ctx.close();browser.close()
      print('PASS invalid Japanese configuration fails closed, mail retained')
  finally:
    proc.terminate();proc.wait(timeout=15)
