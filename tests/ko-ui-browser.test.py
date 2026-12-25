"""Korean preview SPA/concierge smoke and regression. Disposable DB and no external network."""
import json, os, pathlib, subprocess, tempfile, time, urllib.request
from urllib.parse import urlsplit, parse_qs, unquote
from playwright.sync_api import sync_playwright, expect
ROOT=pathlib.Path(__file__).resolve().parent.parent
PORT=os.environ.get('TNG_KO_UI_TEST_PORT','39392')
BASE='http://127.0.0.1:'+PORT
CHROME=os.environ.get('TNG_TEST_CHROME','/usr/bin/chromium')
SHOTS=os.environ.get('TNG_KO_UI_TEST_SCREENSHOTS')
if SHOTS:pathlib.Path(SHOTS).mkdir(parents=True,exist_ok=True)

def api(path):
    with urllib.request.urlopen(BASE+path,timeout=10) as r:return json.loads(r.read())

def start(mode, td):
    preview=mode=='preview'
    env={**os.environ,'DATABASE_PATH':td+'/test.sqlite','PORT':PORT,'ADMIN_INITIAL_PASSWORD':'synthetic-test-admin','NODE_ENV':'test','TNG_KO_PREVIEW':'1' if preview else '0'}
    proc=subprocess.Popen(['node','server.js'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    for _ in range(120):
        try:settings=api('/api/settings');break
        except:time.sleep(.15)
    else:
        proc.terminate();raise RuntimeError('local server unavailable')
    assert settings.get('ko_preview') is preview
    if mode=='release':
        # Synthetic fixture only: simulate the explicit approved release flag,
        # bypassing the real 56-item operator approval flow. No production access.
        code=r'''
const D=require('better-sqlite3'),t=require('./translation-module'),crypto=require('crypto');
const db=new D(process.argv[1]);
const store=db.prepare("SELECT * FROM stores WHERE status='published' ORDER BY is_recommended DESC,sort_order LIMIT 1").get();
const cast=db.prepare("SELECT * FROM casts WHERE status='published' ORDER BY is_popular DESC,sort_order LIMIT 1").get();
const add=db.prepare("INSERT OR REPLACE INTO content_translations(entity_type,entity_id,field,locale,translated_text,source_fingerprint,review_status) VALUES(?,?,?,'ko',?,?,?)");
const manifest=db.prepare("INSERT OR REPLACE INTO korean_release_catalog(entity_type,entity_id,field,locale,source_fingerprint,text_hash) VALUES(?,?,?,'ko',?,?)");
function set(type,row,field,value,status){const src=t.getSource(type,row,field);if(src){add.run(type,row.id,field,value,src.source_fingerprint,status);if(status==='reviewed')manifest.run(type,row.id,field,src.source_fingerprint,crypto.createHash('sha256').update(value).digest('hex'));}}
set('store',store,'name','테스트 검토 완료 매장','reviewed');
set('store',store,'desc','비공개 초안 테스트 문구','draft');
set('cast',cast,'name','검토 완료 캐스트','reviewed');
db.prepare("UPDATE korean_release SET public_enabled=1 WHERE id=1").run();
db.close();'''
        subprocess.run(['node','-e',code,td+'/test.sqlite'],cwd=ROOT,env=env,check=True)
        assert api('/api/settings').get('ko_public') is True
    else:
        assert settings.get('ko_public') is False
    return proc
def close(p):
    p.terminate();p.wait(timeout=15)

def assert_context(p,target='store',booking='1',store=None,cast=None):
    q=parse_qs(urlsplit(p.url).query)
    assert q.get('target')==[target], q
    if booking:assert q.get('booking')==[booking],q
    if store:assert q.get('store_id')==[str(store)],q
    if cast:assert q.get('cast_id')==[str(cast)],q
    assert q.get('name'),q
def check_fit(p):
    assert p.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1'), 'document overflow'
    b=p.locator('button[data-lang="ko"]:not([hidden])')
    if b.count():
        rect=b.bounding_box(); assert rect and rect['x']>=0 and rect['x']+rect['width']<=p.evaluate('innerWidth')+1,rect

with tempfile.TemporaryDirectory(prefix='tng-ko-ui-test-') as d,sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
    for mode in ['preview','disabled','release']:
        enabled=mode!='disabled'
        proc=start(mode,d)
        try:
            stores=api('/api/stores');casts=api('/api/casts')
            assert stores and casts
            target=stores[0]['id'];cast=casts[0]['id'];cast_store=casts[0]['store_id']
            for width in [320,390,412,1280]:
                ctx=browser.new_context(viewport={'width':width,'height':844 if width<500 else 900},is_mobile=width<500,has_touch=width<500,device_scale_factor=1)
                ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc=='127.0.0.1:'+PORT else r.abort())
                page=ctx.new_page();page.set_default_timeout(12000)
                errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
                catalog_requests=[];page.on('request',lambda r:catalog_requests.append(r.url) if '/api/stores' in r.url else None)
                page.goto(BASE+'/?lang=ja')
                expect(page.locator('#app h1').first).to_be_visible()
                expect(page.locator('button[data-lang="ko"]')).to_be_visible(visible=enabled)
                if not enabled:
                    page.evaluate("setLang('ko')")
                    expect(page.locator('html')).not_to_have_attribute('lang','ko')
                    page.goto(BASE+'/contact.html?lang=ko')
                    expect(page.locator('[data-contact-lang="ko"]')).not_to_be_visible()
                    ctx.close();continue
                page.locator('button[data-lang="ko"]').click()
                try:expect(page.locator('#app h1')).to_contain_text('나이트라이프')
                except Exception:print('language error:',mode,width,errors,page.evaluate('({LANG,KO_PUBLIC,KO_ENABLED})'));raise
                expect(page.locator('html')).to_have_attribute('lang','ko')
                expect(page.locator('#fnav')).to_contain_text('매장 찾기')
                expect(page.locator('#fnav')).to_contain_text('마이페이지')
                expect(page.locator('#fnav')).not_to_contain_text('쿠폰')
                expect(page.locator('#app')).not_to_contain_text('쿠폰')
                assert page.evaluate('Object.keys(TNG_KO_COPY.ui).every(k=>!k.includes("coupon"))')
                check_fit(page)
                expect(page.locator('button[data-lang="ko"] .ko-short')).to_be_visible(visible=width<=480)
                expect(page.locator('button[data-lang="ko"] .ko-full')).to_be_visible(visible=width>480)
                if mode=='release':
                    assert any('locale=ko' in u for u in catalog_requests)
                    if SHOTS and width in (390,1280):page.screenshot(path=str(pathlib.Path(SHOTS)/f'release-home-{width}.png'))
                page.goto(BASE+'/?store='+str(target)+'&lang=ko')
                expect(page.locator('#app .cta-store')).to_be_visible()
                expect(page.locator('[data-store-tab="about"]')).to_have_text('매장 정보')
                if mode=='release':
                    expect(page.locator('#app h1')).to_have_text('테스트 검토 완료 매장')
                    expect(page.locator('#app')).not_to_contain_text('비공개 초안 테스트 문구')
                    expect(page.locator('button[onclick^="reviewModal"]')).to_be_disabled()
                    expect(page.locator('#p-about')).to_contain_text('원문·번역 준비 중')
                    if SHOTS and width in (390,1280):page.screenshot(path=str(pathlib.Path(SHOTS)/f'release-store-{width}.png'))
                expect(page.locator('.visit-prices')).to_contain_text('방문 상황별 요금')
                check_fit(page)
                booking=page.locator('.visit-prices a[href*="booking=1"]')
                expect(booking).to_be_visible()
                assert parse_qs(urlsplit(booking.get_attribute('href')).query)['store_id']==[str(target)]
                booking.click()
                expect(page.locator('#contactTitle')).to_contain_text('컨시어지 예약 상담')
                expect(page.locator('#contactChannels')).to_contain_text('이메일로 문의')
                assert_context(page, store=target)
                expect(page.locator('#contactList')).to_contain_text('희망 방문 일시')
                assert not page.locator('#booking-consultation').count()
                if mode=='release' and SHOTS and width in (390,1280):page.screenshot(path=str(pathlib.Path(SHOTS)/f'release-contact-{width}.png'))
                assert not page.locator('a[href*="kakao"]').count()
                for lang,text in [('ja','TNGコンシェルジュ'),('en','TNG Concierge'),('zh','TNG 礼宾'),('ko','TNG 컨시어지')]:
                    page.locator('[data-contact-lang="'+lang+'"]').click()
                    expect(page.locator('#contactTitle')).to_contain_text(text)
                    expect(page.locator('#contactChannels a[href^="mailto:"]')).to_be_visible()
                    assert_context(page, store=target)
                    href=page.locator('#contactChannels a[href^="mailto:"]').get_attribute('href')
                    assert 'Store ID: '+str(target) in unquote(href), href
                    check_fit(page)
                page.goto(BASE+'/?cast='+str(cast)+'&lang=ko')
                expect(page.locator('#app .fixed-cta')).to_be_visible()
                if mode=='release':
                    expect(page.locator('#app h1')).to_have_text('검토 완료 캐스트')
                    if SHOTS and width in (390,1280):page.screenshot(path=str(pathlib.Path(SHOTS)/f'release-cast-{width}.png'))
                link=page.locator('#app .fixed-cta a[href*="target=cast"]')
                expect(link).to_be_visible()
                link.click()
                expect(page.locator('#contactTitle')).to_contain_text('컨시어지 예약 상담')
                assert_context(page,'cast',None,cast_store,cast)
                page.locator('[data-contact-lang="en"]').click()
                expect(page.locator('#contactTitle')).to_contain_text('TNG Concierge')
                assert_context(page,'cast',None,cast_store,cast)
                page.goto(BASE+'/?lang=ko')
                expect(page.locator('#app h1')).to_contain_text('나이트라이프')
                page.evaluate("go('casts')")
                expect(page.locator('#app h2').first).to_contain_text('캐스트 찾기')
                page.evaluate("go('events')")
                expect(page.locator('#app h2').first).to_contain_text('오늘 밤 이벤트')
                page.evaluate("go('mypage')")
                expect(page.locator('.modal h3')).to_contain_text('로그인')
                expect(page.locator('[data-legal-register]')).to_be_disabled()
                if mode=='release':
                    expect(page.locator('[data-legal-registration]')).to_contain_text('한국어')
                    # Even if called directly, no Korean registration request.
                    reg=[]
                    page.on('request',lambda r:reg.append(r.url) if '/api/auth/register' in r.url else None)
                    page.evaluate("authDo('register')")
                    assert not reg
                assert not errors, errors
                ctx.close()
        finally:close(proc)
    browser.close()
print('Korean UI checks passed: 4 language switches, store/cast quote context, 4 viewport widths, preview on/off and reviewed release, original fallback, login/registration gate.')
