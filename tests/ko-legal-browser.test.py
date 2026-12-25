"""Isolated browser smoke test for Phase 1 Korean legal fallback and private draft admin."""
import json, os, pathlib, subprocess, tempfile, urllib.request, time, sqlite3
from playwright.sync_api import sync_playwright, expect
root=pathlib.Path(__file__).resolve().parent.parent
node=os.environ.get("TNG_TEST_NODE","node")
port=os.environ.get("KO_LEGAL_BROWSER_PORT","39282")
base=f"http://127.0.0.1:{port}"
def api(path,token=None,body=None,method='GET'):
    req=urllib.request.Request(base+path,data=json.dumps(body).encode() if body is not None else None,method=method,headers={**({"Authorization":"Bearer "+token} if token else {}),**({"Content-Type":"application/json"} if body is not None else {})})
    with urllib.request.urlopen(req,timeout=10) as r:return json.loads(r.read())
def width(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
with tempfile.TemporaryDirectory(prefix="tng-ko-legal-browser-") as td:
    env={**os.environ,'DATABASE_PATH':td+'/fixture.sqlite','PORT':port,'ADMIN_INITIAL_PASSWORD':'test-admin-password','NODE_ENV':'test','TNG_KO_PREVIEW':'1'}
    p=subprocess.Popen([node,'server.js'],cwd=root,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:api('/api/areas');break
            except:time.sleep(.1)
        else:raise RuntimeError('isolated server did not start')
        token=api('/api/auth/login',body={'email':'admin@tng.jp','password':'test-admin-password'},method='POST')['token']
        content={l:{'title':'原文 '+l,'body':'日本語公開原文。' if l=='ja' else 'Published content '+l} for l in ('ja','en','zh')}
        for slug in ('about','terms','privacy','contact','partner-terms'):
            api('/api/legal/admin/pages/'+slug+'/draft',token,{'base_version':1,'translations':content},'PUT')
            api('/api/legal/admin/pages/'+slug+'/visibility',token,{'action':'publish','base_version':2,'reviewed':True,'finalized':True},'POST')
        original=api('/api/legal/pages/privacy')
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.environ.get("TNG_TEST_CHROME","/usr/bin/chromium"),args=['--no-sandbox'])
            def local_only(route):
                if route.request.url.startswith(base):route.continue_()
                else:route.abort()
            for w,h in ((390,844),(1280,900),(412,915)):
                ctx=browser.new_context(viewport={'width':w,'height':h},is_mobile=w<500,has_touch=w<500,device_scale_factor=1)
                ctx.route('**/*',local_only);page=ctx.new_page()
                r=page.goto(base+'/legal/privacy?lang=ko');assert 'noindex' in r.headers['x-robots-tag']
                expect(page.locator('#legal-title')).to_have_text('개인정보 처리방침')
                expect(page.locator('#legal-body')).to_contain_text('日本語公開原文。')
                expect(page.locator('#legal-body')).to_contain_text('한국어 번역은 검토 중입니다.')
                expect(page.locator('#legal-languages a').filter(has_text='한국어')).to_have_attribute('aria-current','page')
                assert page.locator('#tng-analytics-js').count()==0
                width(page)
                page.goto(base+'/legal/contact?lang=ko')
                expect(page.locator('#legal-title')).to_have_text('문의하기')
                expect(page.locator('#legal-form-panel')).to_be_hidden()
                page.goto(base+'/legal/privacy')
                expect(page.locator('#legal-title')).to_have_text('原文 ja')
                width(page)
                ctx.close()
            ctx=browser.new_context(viewport={'width':1280,'height':900});ctx.route('**/*',local_only);page=ctx.new_page()
            page.goto(base+'/admin.html')
            page.locator('#le').fill('admin@tng.jp');page.locator('#lp').fill('test-admin-password')
            page.get_by_role('button',name='ログイン').click()
            page.get_by_text('法的ページ管理',exact=True).click()
            expect(page.get_by_role('heading',name='韓国語翻訳（公開管理・原文版と連動）')).to_be_visible()
            page.get_by_role('combobox',name='ページを選択').select_option('privacy')
            editor=page.locator('section[aria-label="韓国語翻訳（公開管理）"]')
            expect(editor.get_by_role('textbox',name='韓国語 タイトル')).to_be_visible()
            editor.get_by_role('textbox',name='韓国語 タイトル').fill('개인정보 처리방침')
            editor.get_by_role('textbox',name='韓国語 本文').fill('검토용 한국어 번역')
            editor.get_by_role('button',name='韓国語プレビュー（未保存内容）').click()
            expect(editor.get_by_text('검토용 한국어 번역',exact=True)).to_be_visible()
            editor.get_by_role('button',name='韓国語下書きを保存').click()
            expect(editor.get_by_text('韓国語版 1',exact=False)).to_be_visible()
            saved=api('/api/legal/admin/ko/privacy',token)
            assert saved['latest']['action']=='draft' and saved['base_version']==3
            editor.get_by_text('原文との同等性・運営者の確認を得ました（公開はしません）').click()
            editor.get_by_text('法令・料金、決済・個人情報等に必要な事項の最終確認を行いました').click()
            page.once('dialog',lambda d:d.accept())
            editor.get_by_role('button',name='韓国語翻訳を確認済みにする（非公開）').click()
            expect(editor.get_by_text('韓国語版 2',exact=False)).to_be_visible()
            candidate=api('/api/legal/admin/ko/privacy',token)
            assert candidate['approved'] and candidate['latest']['action']=='reviewed' and not candidate['release_enabled']
            editor.get_by_text('この原文版と韓国語版について、運営者から個別の公開許可を得ました').click()
            page.once('dialog',lambda d:d.accept())
            editor.get_by_role('button',name='この韓国語版の公開を個別許可').click()
            expect(editor.get_by_text('公開許可済み（全体非公開）',exact=False)).to_be_visible()
            assert api('/api/legal/admin/ko/privacy',token)['release_enabled'] and not api('/api/legal/admin/ko/privacy',token)['released']
            assert api('/api/legal/pages/privacy')==original
            page.goto(base+'/legal/privacy?lang=ko')
            expect(page.locator('#legal-body')).not_to_contain_text('검토용 한국어 번역')
            expect(page.locator('#legal-body')).to_contain_text('日本語公開原文。')
            # Toggle only the disposable fixture DB's global release switch.
            with sqlite3.connect(td+'/fixture.sqlite') as isolated:
                isolated.execute('UPDATE korean_release SET public_enabled=1 WHERE id=1')
            r=page.goto(base+'/legal/privacy?lang=ko')
            assert not r.headers.get('x-robots-tag','').startswith('noindex')
            expect(page.locator('#legal-body')).to_contain_text('검토용 한국어 번역')
            expect(page.locator('#legal-body')).not_to_contain_text('한국어 번역은 검토 중입니다.')
            expect(page.locator('#tng-analytics-js')).to_have_count(1)
            assert page.locator('script[src*="googletagmanager.com"]').count()==0
            r=page.goto(base+'/legal/about?lang=ko')
            assert 'noindex' in r.headers.get('x-robots-tag','')
            expect(page.locator('#legal-body')).to_contain_text('한국어 번역은 검토 중입니다.')
            page.goto(base+'/legal/contact?lang=ko')
            expect(page.locator('#legal-form-panel')).to_be_hidden()
            browser.close()
            print('PASS KO legal preview desktop/mobile/Android; explicit indiv. release + global gate rendering; no GA without approval, no contact form, unreleased JA fallback, original privacy snapshot intact.')
    finally:
        p.terminate();p.wait(timeout=10)
