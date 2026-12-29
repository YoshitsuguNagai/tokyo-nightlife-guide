"""Use only synthetic fixtures with all network requests intercepted.
No production database, web server, or Google calls."""
import json, mimetypes, os, pathlib
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright, expect
ROOT=pathlib.Path(__file__).resolve().parents[1]/'public'
URL='https://tngtokyo.jp'
STORE={'id':987,'name_ja':'架空店','name_en':'Demo Venue','name_zh':'示例场所','desc_ja':'テストのみ','desc_en':'Test only','desc_zh':'测试','name_ko':'테스트 매장','is_recommended':1,'status':'published','area_id':1,'area':{'id':1,'name_ja':'架空地区','name_en':'Demo Area','name_zh':'示例区域'},'rating_avg':0,'review_count':0,'budget_min':15000,'budget_max':50000,'casts':[],'reviews':[],'events':[],'images':[], 'open_hours':'20:00','reservation_ok':1,'foreigner_welcome':1,'genre':'club','hue':'0','_ko_fields':{'name':'reviewed'}}
AREAS=[STORE['area']]
LEGAL={'pages':[{'slug':'privacy','version':7,'titles':{'ja':'プライバシー','en':'Privacy','zh':'隐私'}}]}
CHROME=os.environ.get('TNG_TEST_CHROME','/usr/bin/chromium')
def context(browser,width=390,ko_enabled=True):
    c=browser.new_context(viewport={'width':width,'height':844 if width<500 else 900},is_mobile=width<500,has_touch=width<500)
    network=[];errors=[]
    def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='www.googletagmanager.com':
            network.append(u.geturl()); r.fulfill(status=200,content_type='application/javascript',body='window.__gaMockLoaded=true;');return
        if u.hostname!='tngtokyo.jp' or r.request.resource_type in ('image','font','media'):r.abort();return
        if u.path.startswith('/api/'):
            if u.path=='/api/settings':d={'ko_public':ko_enabled,'ko_preview':False,'site_name_ja':'東京ナイトライフガイド'}
            elif u.path=='/api/areas':d=AREAS
            elif u.path=='/api/stores':d=[STORE] if not parse_qs(u.query).get('q') else []
            elif u.path=='/api/stores/987':d=STORE
            elif u.path=='/api/reviews/summary':d={'avg':0,'cnt':0}
            elif u.path=='/api/legal/pages':d=LEGAL
            elif u.path=='/api/legal/ko/pages':d={'pages':[]}
            elif u.path in ('/api/casts','/api/events','/api/blogs','/api/reviews'):d=[]
            else:d={'error':'fixture disabled'}
            r.fulfill(status=200,content_type='application/json',body=json.dumps(d,ensure_ascii=False));return
        if u.path=='/assets/analytics-config.json':
            r.fulfill(status=200,content_type='application/json',body=json.dumps({'approved_privacy_version':7}));return
        path=ROOT/(u.path.lstrip('/') or 'index.html')
        if path.is_file() and ROOT in path.resolve().parents:
            r.fulfill(status=200,content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream',body=path.read_bytes());return
        r.fulfill(status=404,body='fixture absent')
    c.route('**/*',route)
    p=c.new_page();p.set_default_timeout(7000);p.on('pageerror',lambda e:errors.append(str(e)))
    return c,p,network,errors

def go(p,query):
    p.goto(URL+'/'+query)
def listing(p,l):
    expect(p.locator('#sq2')).to_be_visible()
    expect(p.locator('html')).to_have_attribute('lang',l)
    expect(p.locator('#fnav a.on')).to_have_count(1)
    assert p.evaluate("PAGE.name")=='stores'
    assert p.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
def home(p):
    expect(p.locator('#sq')).to_be_visible()
    assert p.evaluate('PAGE.name')=='home'
def data(p):return p.evaluate('Array.from(window.dataLayer||[], a=>Array.from(a))')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=CHROME,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    for width in [390,1280]:
        c,p,req,err=context(browser,width)
        c.add_init_script("try{localStorage.setItem('tng_lang','en')}catch{}")
        go(p,'?page=stores&lang=ja');listing(p,'ja')
        expect(p.locator('#app')).to_contain_text('架空店')
        assert not req and not data(p)
        expect(p.locator('#tng-cookie-banner')).to_be_visible()
        p.get_by_role('button',name='拒否する',exact=True).click()
        assert not req and not data(p)
        p.reload();listing(p,'ja')
        p.locator('button[data-lang=en]').click();listing(p,'en')
        assert parse_qs(urlsplit(p.url).query)=={'page':['stores'],'lang':['en']}
        p.locator('button[data-lang=zh]').click();listing(p,'zh')
        p.locator('button[data-lang=ko]').click();listing(p,'ko')
        p.locator('button[data-lang=ja]').click();listing(p,'ja')
        p.locator('#sq2').fill('SYNTHETIC-ONLY@example.invalid')
        p.locator('#sq2').press('Enter')
        expect(p.locator('.list-grid .empty')).to_be_visible()
        assert 'SYNTHETIC' not in p.url and not req and not data(p)
        go(p,'?page=stores&lang=ja');listing(p,'ja')
        p.evaluate("go('store',987)")
        expect(p.locator('#app h1')).to_have_text('架空店')
        assert parse_qs(urlsplit(p.url).query)=={'lang':['ja'],'store':['987']}
        p.go_back();listing(p,'ja')
        p.locator('#home-jump').click();home(p)
        assert 'page=' not in p.url
        p.reload();home(p)
        go(p,'?store=987&lang=ja');expect(p.locator('#app h1')).to_have_text('架空店')
        go(p,'?page=stores&store=987&lang=ja');expect(p.locator('#app h1')).to_have_text('架空店')
        go(p,'?page=unknown&lang=ja');home(p)
        go(p,'?page=stores&page=stores&lang=ja');home(p)
        assert not err,err
        c.close();print(f'PASS {width}px: direct URL, 4 languages, deny, reload, search, detail, back, home, existing/invalid URLs')
    c,p,req,err=context(browser,390)
    go(p,'?page=stores&lang=ja');listing(p,'ja')
    p.get_by_role('button',name='同意する',exact=True).click()
    p.wait_for_function("window.__gaMockLoaded===true")
    p.wait_for_function("(window.dataLayer||[]).some(a=>a[0]==='event'&&a[1]==='page_view')")
    ev=[a for a in data(p) if a[0]=='event' and a[1]=='page_view']
    assert ev[0][2]['page_type']=='stores',ev
    assert ev[0][2]['page_location']==URL+'/?view=stores',ev
    p.locator('#sq2').fill('SYNTHETIC-ONLY@example.invalid');p.locator('#sq2').press('Enter')
    expect(p.locator('.list-grid .empty')).to_be_visible()
    assert 'SYNTHETIC' not in p.url and 'SYNTHETIC' not in json.dumps(data(p),default=str)
    go(p,'?page=stores&lang=ja&unsafe=SYNTHETIC-ONLY');listing(p,'ja');assert not data(p)
    go(p,'?page=stores&page=stores&lang=ja');home(p);assert not data(p)
    go(p,'?page=stores&lang=ko');listing(p,'ko');assert not data(p)
    assert not err,err
    c.close()
    c,p,req,err=context(browser,390,False)
    go(p,'?page=stores&lang=ko');expect(p.locator('#sq2')).to_be_visible();expect(p.locator('html')).not_to_have_attribute('lang','ko');assert not req and not data(p)
    c.close()
    print('PASS mocked GA4 consent and route sanitization; duplicate/unknown query, Korean non-approval and Korean disabled')
    browser.close()
