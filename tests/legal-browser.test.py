"""Local Chromium responsive checks. Never uses production URLs or databases."""
import json, os, pathlib, subprocess, tempfile, urllib.request, urllib.error, time
from playwright.sync_api import sync_playwright, expect
root=pathlib.Path(__file__).resolve().parent.parent
node=os.environ.get("TNG_TEST_NODE","node")
port=os.environ.get("LEGAL_BROWSER_PORT","39182")
base=f"http://127.0.0.1:{port}"
out=pathlib.Path(os.environ.get("TNG_TEST_SCREENSHOTS",str(root/"test-output")))
out.mkdir(exist_ok=True,parents=True)
def api(url,token=None,body=None,method='GET'):
    req=urllib.request.Request(base+url,data=json.dumps(body).encode() if body is not None else None,method=method,headers={**({"Authorization":"Bearer "+token} if token else {}),**({"Content-Type":"application/json"} if body is not None else {})})
    with urllib.request.urlopen(req,timeout=10) as res:return json.loads(res.read())
def login(email,password):return api('/api/auth/login',body={'email':email,'password':password},method='POST')['token']
def publish(slug,token,version=1,finalized=False):return api('/api/legal/admin/pages/'+slug+'/visibility',token,{'action':'publish','reviewed':True,'base_version':version,'finalized':finalized},'POST')
def width(page):
    return page.evaluate("({view:window.innerWidth,doc:document.documentElement.scrollWidth})")
def check_width(page):
    dims=width(page)
    assert dims["doc"]<=dims["view"]+1,dims
with tempfile.TemporaryDirectory(prefix="tng-legal-browser-") as td:
    env={**os.environ,'DATABASE_PATH':td+'/fixture.sqlite','PORT':port,'ADMIN_INITIAL_PASSWORD':'test-admin-password'}
    p=subprocess.Popen([node,'server.js'],cwd=root,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:api('/api/areas');break
            except:time.sleep(.1)
        else:raise RuntimeError("server didn't start")
        token=login('admin@tng.jp','test-admin-password')
        store=login('club1@tng.jp','club123')
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.environ.get("TNG_TEST_CHROME","/usr/bin/chromium"),args=["--no-sandbox"])
            # Avoid external photo/CDN/analytics connections during local UI tests.
            def local_only(route):
                if route.request.url.startswith(base):route.continue_()
                else:route.abort()
            desktop=browser.new_context(viewport={"width":1280,"height":900});desktop.route("**/*",local_only)
            page=desktop.new_page();page.goto(base+'/admin.html')
            page.locator('#le').fill('admin@tng.jp');page.locator('#lp').fill('test-admin-password');page.get_by_role('button',name='ログイン').click()
            page.get_by_text('法的ページ管理',exact=True).click()
            expect(page.get_by_role('heading',name='法的ページ管理')).to_be_visible()
            assert not page.locator("a[onclick=\"go('coupons')\"]").count()
            expect(page.get_by_role('combobox',name='ページを選択')).to_be_visible()
            page.get_by_role('button',name='公開前プレビュー（未保存内容）').click()
            expect(page.get_by_text('下書きプレビュー（非公開）',exact=True)).to_be_visible()
            page.screenshot(path=str(out/'admin-preview-desktop.png'),full_page=True)
            page.get_by_role('textbox',name='日本語 タイトル').fill('運営者情報（下書きテスト）')
            page.get_by_role('button',name='下書き保存').click()
            expect(page.get_by_role('heading',name='運営者情報（下書きテスト）',exact=True)).to_be_visible()
            assert not api('/api/legal/pages')['pages'], "draft edit exposed"
            page.get_by_role('button',name='内容を見る').first.click()
            expect(page.get_by_text('版 2 · 日本語（履歴）',exact=True)).to_be_visible()
            # Restore original title in fixture; publish pages only in fixture.
            page.get_by_role('textbox',name='日本語 タイトル').fill('運営者情報')
            page.get_by_role('button',name='下書き保存').click()
            expect(page.get_by_role('heading',name='運営者情報',exact=True)).to_be_visible()
            page.locator('#legal-reviewed').check()
            page.once('dialog',lambda d:d.accept())
            page.get_by_role('button',name='確認済みの下書きを公開').click()
            expect(page.get_by_text('公開しました。',exact=True)).to_be_visible()
            for slug in ['terms','privacy','contact','partner-terms']:publish(slug,token,finalized=(slug=='privacy'))
            # Check public legal pages at desktop and Android viewport widths.
            for wd,ht,label in [(1280,900,'desktop'),(412,915,'android')]:
                extra=browser.new_context(viewport={"width":wd,"height":ht},is_mobile=wd<500,device_scale_factor=1,has_touch=wd<500)
                extra.route("**/*",local_only)
                ep=extra.new_page()
                for language in ['ja','en','zh']:
                    ep.goto(base+'/legal/about?lang='+language)
                    expect(ep.locator('#legal-body p').first).to_be_visible()
                    check_width(ep)
                    if language=='ja':ep.screenshot(path=str(out/f'about-{label}-ja.png'),full_page=True)
                ep.goto(base+'/legal/contact?lang=ja')
                expect(ep.get_by_role('button',name='送信')).to_be_visible()
                check_width(ep)
                ep.screenshot(path=str(out/f'contact-{label}-ja.png'),full_page=True)
                extra.close()
            # Phone publique: check each language, link backs, consent forms.
            mobile=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,device_scale_factor=2,has_touch=True);mobile.route("**/*",local_only)
            m=mobile.new_page()
            for lang, heading, switch in [('ja','運営者情報','日本語'),('en','About Us','EN'),('zh','运营者信息','中文')]:
                m.goto(base+'/legal/about?lang='+lang)
                expect(m.locator('#legal-title')).not_to_have_text('…')
                assert m.locator('#legal-title').inner_text()!='This page is not currently published.'
                expect(m.get_by_role('link',name=switch,exact=True)).to_have_attribute('aria-current','page')
                check_width(m)
                m.screenshot(path=str(out/f'about-mobile-{lang}.png'),full_page=True)
            m.goto(base+'/legal/contact?lang=ja')
            expect(m.get_by_role('button',name='送信')).to_be_visible()
            check_width(m)
            m.get_by_label('お名前',exact=True).fill('テスト')
            m.get_by_label('メールアドレス',exact=True).fill('browser-check@example.invalid')
            m.get_by_label('お問い合わせ種別').select_option('other')
            m.get_by_label('お問い合わせ内容').fill('テスト送信')
            m.get_by_role('checkbox').check()
            m.screenshot(path=str(out/'contact-mobile.png'),full_page=True)
            m.get_by_role('button',name='送信').click()
            expect(m.get_by_text('お問い合わせを受け付けました。予約が確定したわけではありません。')).to_be_visible()
            assert len(api('/api/legal/admin/contacts',token))==1
            # Desktop and mobile homepage footer is placed before fixed navigation, all old nav items retained.
            for view in (page,m):
                view.goto(base+'/?lang=ja')
                expect(view.locator('#tng-legal-footer a[href^="/legal/about"]')).to_be_visible(timeout=15000)
                assert view.evaluate("""() => document.querySelector('footer').nextElementSibling.id === 'fnav' && document.querySelector('#fnav').children.length===5""")
                assert not view.locator('#tng-legal-footer a[href^="/legal/legal-notice"]').count()
                view.locator('#tng-legal-footer').scroll_into_view_if_needed()
                view.screenshot(path=str(out/('homepage-footer-mobile.png' if view==m else 'homepage-footer-desktop.png')))
            # Mobile registration checkbox shown and required; signup proven against server.
            m.locator('#fnav a').last.click()
            expect(m.locator('#au-e')).to_be_visible()
            expect(m.locator('#au-legal-agree')).to_be_visible()
            expect(m.locator('[data-legal-register]')).to_be_disabled()
            m.locator('#au-n').fill('Browser QA')
            m.locator('#au-e').fill('browser-signup@example.invalid')
            m.locator('#au-p').fill('test-password')
            m.locator('#au-legal-agree').check()
            expect(m.locator('[data-legal-register]')).to_be_enabled()
            m.screenshot(path=str(out/'signup-mobile.png'))
            m.locator('[data-legal-register]').click()
            expect(m.locator('#au-e')).not_to_be_visible()
            # Staff UI on phone: no legal management menu or inbox access, partner consent available.
            m.goto(base+'/admin.html')
            m.locator('#le').fill('club1@tng.jp');m.locator('#lp').fill('club123');m.get_by_role('button',name='ログイン').click()
            expect(m.get_by_text('店舗・キャスト規約',exact=True)).to_be_attached()
            assert not m.get_by_text('法的ページ管理',exact=True).count()
            m.locator("a[onclick=\"go('partner-agreement')\"]").click()
            expect(m.get_by_role('heading',name='店舗・キャスト向け利用規約',level=2)).to_be_visible()
            m.locator('#partner-accept').check()
            m.get_by_role('button',name='同意を記録する').click()
            expect(m.get_by_text('最新版に同意済み：',exact=False)).to_be_visible()
            check_width(m)
            m.screenshot(path=str(out/'partner-mobile.png'),full_page=True)
            browser.close()
            print("PASS local Chromium desktop 1280×900, iPhone-size 390×844 and Android-size 412×915: admin draft/edit/history/preview/publish, 3 language URL links, public layout/footer, contact send+inbox, registration consent, store role/partner consent.")
    finally:
        p.terminate();p.wait(timeout=10)
