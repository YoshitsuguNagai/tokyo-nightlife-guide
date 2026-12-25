"""TNG public consent/analytics tests: disposable local DB, intercepted canonical
origin, mocked Google tag. No request is sent to production or Google."""
import json, os, pathlib, subprocess, tempfile, time, urllib.request, sqlite3
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
ROOT=pathlib.Path(__file__).resolve().parent.parent
PORT=os.environ.get('TNG_ANALYTICS_TEST_PORT','39288')
LOCAL='http://127.0.0.1:'+PORT
PUBLIC='https://tngtokyo.jp'
ID='G-MJQ5PPNDVV'
PREF='tng_analytics_choice_v1'
def api(path,token=None,body=None,method='GET'):
    req=urllib.request.Request(LOCAL+path,data=json.dumps(body).encode() if body is not None else None,method=method,headers={**({'Authorization':'Bearer '+token} if token else {}),**({'Content-Type':'application/json'} if body is not None else {})})
    with urllib.request.urlopen(req,timeout=10) as r:return json.loads(r.read())
def dl(p):return p.evaluate('Array.from(window.dataLayer||[], a=>Array.from(a))')
def events(p,name=None):
    return [x for x in dl(p) if x[0]=='event' and (name is None or x[1]==name)]
def gate(p,enabled=True):expect(p.locator('#tng-cookie-settings')).to_have_count(1 if enabled else 0)
def wait_event(p,name,count=1):p.wait_for_function("([n,c])=>(window.dataLayer||[]).filter(a=>a[0]==='event'&&a[1]===n).length===c",arg=[name,count])
with tempfile.TemporaryDirectory(prefix='tng-ga4-test-') as td:
    env={**os.environ,'DATABASE_PATH':td+'/test.sqlite','PORT':PORT,'ADMIN_INITIAL_PASSWORD':'analytics-test-admin','NODE_ENV':'test','TNG_KO_PREVIEW':'1'}
    proc=subprocess.Popen(['node','server.js'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(120):
            try:areas=api('/api/areas');break
            except:time.sleep(.1)
        else:raise RuntimeError('local server unavailable')
        token=api('/api/auth/login',body={'email':'admin@tng.jp','password':'analytics-test-admin'},method='POST')['token']
        for slug in ['terms','privacy','contact']:
            title={'ja':slug+' 日本語','en':slug+' English','zh':slug+' 中文'}
            translations={l:{'title':t,'body':'Test fixture only. No production content.'} for l,t in title.items()}
            item=api('/api/legal/admin/pages/'+slug+'/draft',token,{'base_version':1,'translations':translations},'PUT')
            api('/api/legal/admin/pages/'+slug+'/visibility',token,{'action':'publish','reviewed':True,'base_version':item['draft_version'],'finalized':True},'POST')
        policy=api('/api/legal/pages/privacy')['version']
        stores=api('/api/stores');casts=api('/api/casts')
        assert stores and casts and areas
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.environ.get('TNG_TEST_CHROME','/usr/bin/chromium'),args=['--no-sandbox'])
            def open_context(width=390,version=policy,inject=None,ko_config=None):
                ctx=browser.new_context(viewport={'width':width,'height':844 if width<500 else 900},is_mobile=width<500,device_scale_factor=1,has_touch=width<500)
                requests=[]
                def route(r):
                    url=urlsplit(r.request.url)
                    if r.request.resource_type in ['image','font','media']:
                        r.abort()
                    elif url.hostname=='www.googletagmanager.com':
                        requests.append(r.request.url)
                        r.fulfill(status=200,content_type='application/javascript',body='window.__gaMockLoaded=true;')
                    elif url.hostname=='tngtokyo.jp':
                        if url.path=='/assets/analytics-config.json':
                            r.fulfill(status=200,content_type='application/json',body=json.dumps({'approved_privacy_version':version,**(ko_config or {})}))
                        else:
                            dest=LOCAL+url.path+('?' + url.query if url.query else '')
                            try:
                                res=r.fetch(url=dest)
                                r.fulfill(response=res)
                            except Exception as exc:
                                if 'closed' not in str(exc).lower() and 'disposed' not in str(exc).lower():raise
                    else:r.abort()
                ctx.route('**/*',route)
                if inject:ctx.add_init_script(inject)
                p=ctx.new_page()
                p.set_default_timeout(8000)
                return ctx,p,requests
            c,p,req=open_context(version=0)
            p.goto(PUBLIC+'/?lang=ja');expect(p.locator('#app h1').first).to_be_visible();gate(p,False)
            assert not req and not dl(p);c.close()
            c,p,req=open_context()
            p.goto(PUBLIC+'/?lang=ja');gate(p)
            expect(p.locator('#tng-cookie-banner')).to_be_visible()
            assert not req and not dl(p)
            p.get_by_role('button',name='拒否する',exact=True).click()
            expect(p.locator('#tng-cookie-banner')).not_to_be_visible()
            assert not req and not dl(p)
            p.reload();gate(p);expect(p.locator('#tng-cookie-banner')).not_to_be_visible()
            assert not req and not dl(p)
            p.locator('#tng-cookie-settings').click();p.get_by_role('button',name='同意する',exact=True).click()
            wait_event(p,'page_view');p.wait_for_function('window.__gaMockLoaded===true')
            assert len(req)==1 and ID in req[0]
            q=dl(p);cfg=[x for x in q if x[0]=='config'][0][2]
            assert not cfg['send_page_view'] and not cfg['allow_google_signals'] and not cfg['allow_ad_personalization_signals']
            assert cfg['cookie_expires']==15552000 and cfg['cookie_update'] is False
            assert [x for x in q if x[0]=='consent'][0][2]['analytics_storage']=='denied'
            p.evaluate("go('store',"+str(stores[0]['id'])+")");wait_event(p,'store_detail_view')
            assert len(events(p,'page_view'))==2
            p.evaluate('render()');p.wait_for_timeout(150)
            assert len(events(p,'page_view'))==2 and len(events(p,'store_detail_view'))==1
            p.evaluate("setLang('en')");wait_event(p,'language_switch')
            p.wait_for_timeout(100)
            assert len(events(p,'page_view'))==2
            p.evaluate("go('cast',"+str(casts[0]['id'])+")");wait_event(p,'cast_detail_view')
            assert events(p,'cast_detail_view')[0][2]['page_location']==PUBLIC+'/?view=cast'
            assert 'cast_id' not in events(p,'cast_detail_view')[0][2]
            p.evaluate("go('stores')");wait_event(p,'page_view',4)
            p.locator('#sa2').select_option(str(areas[0]['id']))
            p.locator('#sq2').fill('PII-TEST@example.invalid')
            p.evaluate("doSearch('sq2','sa2','sg2','sb2')")
            wait_event(p,'area_search')
            assert 'PII-TEST' not in json.dumps(dl(p),default=str)
            # Reuse the app's real contact/booking CTA and an external SNS href
            # without navigating to a live website or using real user details.
            p.evaluate("""() => {
              for(const [href,id] of [['/contact.html?lang=en&target=store&name=Private%20Person','consult'],['/contact.html?lang=en&booking=1&target=cast&name=Private%20Person','book'],['https://www.instagram.com/private-person?email=secret@example.invalid','sns']]){
                const a=document.createElement('a');a.href=href;a.id=id;a.textContent=id;a.addEventListener('click',e=>e.preventDefault());document.body.append(a);
              }
            }""")
            for id in ['consult','book','sns']:p.locator('#'+id).click()
            assert len(events(p,'consultation_click'))==1 and len(events(p,'booking_click'))==1 and len(events(p,'external_sns_click'))==1
            assert 'Private' not in json.dumps(dl(p),default=str) and 'secret@' not in json.dumps(dl(p),default=str)
            assert not events(p,'booking_complete')
            before=len(events(p))
            p.evaluate("go('mypage')");p.wait_for_timeout(150)
            assert p.evaluate("window['ga-disable-"+ID+"']===true") and len(events(p))==before
            p.locator('.modal .box button').first.click()
            p.evaluate("go('home')");p.wait_for_function("window['ga-disable-"+ID+"']===false")
            p.evaluate("loginModal()");p.wait_for_function("window['ga-disable-"+ID+"']===true")
            p.locator('.modal .box button').first.click();p.wait_for_function("window['ga-disable-"+ID+"']===false")
            p.locator('#tng-cookie-settings').click();p.get_by_role('button',name='Decline',exact=True).click()
            assert p.evaluate("window['ga-disable-"+ID+"']===true")
            p.reload();gate(p);assert not dl(p) and len(req)==1
            c.close()
            # All requests are intercepted, including fixture contact API.
            c,p,req=open_context(1280,inject="localStorage.setItem('"+PREF+"',JSON.stringify({choice:'accept',version:"+str(policy)+",expires:Date.now()+86400000}))")
            p.goto(PUBLIC+'/legal/contact?lang=en')
            expect(p.locator('#contact-name')).to_be_visible();wait_event(p,'page_view')
            p.locator('#contact-name').fill('Private Name Fixture')
            p.locator('#contact-email').fill('fake-user@example.invalid')
            p.locator('#contact-phone').fill('0123456789')
            p.locator('#contact-category').select_option('reservation')
            p.locator('#contact-body').fill('Private text fixture')
            p.locator('#privacy-agree').check()
            p.get_by_role('button',name='Send inquiry').click();wait_event(p,'contact_complete')
            payload=json.dumps(dl(p),default=str)
            for forbidden in ['Private Name','fake-user','0123456789','Private text']:assert forbidden not in payload,forbidden
            assert not events(p,'booking_complete')
            p.goto(PUBLIC+'/guides/zh/roppongi-vip-private-rooms.html');gate(p);wait_event(p,'page_view')
            assert len(events(p,'page_view'))==1 and events(p,'page_view')[0][2]['content_language']=='zh'
            p.goto(PUBLIC+'/contact.html?lang=en&name=Private%20Person');expect(p.locator('#contactTitle')).to_be_visible();gate(p);assert not dl(p)
            p.locator('#tng-cookie-settings').click();p.get_by_role('button',name='Decline',exact=True).click();assert not dl(p)
            p.goto(PUBLIC+'/?utm_source=secret@example.invalid');gate(p);assert not dl(p)
            p.locator('#tng-cookie-settings').click();p.get_by_role('button',name='Accept',exact=True).click();assert not dl(p)
            p.goto(PUBLIC+'/admin.html');assert not dl(p) and not p.locator('#tng-cookie-settings').count()
            c.close()
            c,p,req=open_context(inject="localStorage.setItem('tng_admin_token','test');localStorage.setItem('"+PREF+"',JSON.stringify({choice:'accept',version:"+str(policy)+",expires:Date.now()+86400000}))")
            p.goto(PUBLIC+'/?lang=ja');gate(p);assert not req and not dl(p)
            c.close()
            # Korean draft must not reuse the consent for an existing published
            # language. Mock canonical origin; no Google/production requests.
            c,p,req=open_context(inject="localStorage.setItem('"+PREF+"',JSON.stringify({choice:'accept',version:"+str(policy)+",expires:Date.now()+86400000}))")
            p.goto(PUBLIC+'/?lang=ja');wait_event(p,'page_view')
            before=len(events(p))
            p.locator('button[data-lang="ko"]').click()
            expect(p.locator('html')).to_have_attribute('lang','ko')
            p.evaluate("go('store',"+str(stores[0]['id'])+")")
            expect(p.locator('#app .cta-store')).to_be_visible()
            assert p.evaluate("window['ga-disable-"+ID+"']===true")
            assert len(events(p))==before and len(req)==1
            expect(p.locator('#tng-cookie-settings')).not_to_be_visible()
            p.locator('button[data-lang="ja"]').click()
            expect(p.locator('html')).to_have_attribute('lang','ja')
            p.wait_for_function("window['ga-disable-"+ID+"']===false")
            p.goto(PUBLIC+'/?lang=ko');expect(p.locator('html')).to_have_attribute('lang','ko')
            expect(p.locator('#app h1')).to_be_visible();assert not dl(p) and len(req)==1
            p.goto(PUBLIC+'/guides/ko/best-clubs-roppongi.html');expect(p.locator('h1')).to_be_visible();assert not dl(p) and len(req)==1
            c.close()
            # The GA approval configuration and public release must BOTH
            # match the actual, reviewed/released current Korean privacy
            # revision. Fixture records exist solely in this temporary DB.
            k=api('/api/legal/admin/ko/privacy',token)
            copy_ko={'base_version':policy,'source_kind':'published','translation_version':0,'title':'테스트 개인정보 처리방침','body':'테스트 전용 개인정보 처리방침. 실제 정책이 아닙니다.'}
            k=api('/api/legal/admin/ko/privacy',token,{**copy_ko,'action':'draft'},'PUT')
            k=api('/api/legal/admin/ko/privacy',token,{**copy_ko,'translation_version':k['latest']['translation_version'],'action':'reviewed','reviewed':True,'finalized':True},'PUT')
            ko_version=k['latest']['translation_version']
            ko_config={'ko_analytics_enabled':True,'approved_ko_privacy_translation_version':ko_version}
            prior="if(!localStorage.getItem('"+PREF+"'))localStorage.setItem('"+PREF+"',JSON.stringify({choice:'accept',version:"+str(policy)+",expires:Date.now()+86400000}))"
            # Reviewed alone is not released, and explicit analytics config
            # alone cannot authorize a preview document.
            c,p,req=open_context(inject=prior,ko_config=ko_config)
            p.goto(PUBLIC+'/?lang=ko');expect(p.locator('html')).to_have_attribute('lang','ko')
            expect(p.locator('#app h1')).to_be_visible();p.wait_for_timeout(300)
            assert not dl(p) and not req;gate(p,False);c.close()
            api('/api/legal/admin/ko/privacy/release',token,{'base_version':policy,'translation_version':ko_version,'enabled':True,'operator_confirmed':True},'POST')
            assert api('/api/settings')['ko_public'] is False
            c,p,req=open_context(inject=prior,ko_config=ko_config)
            p.goto(PUBLIC+'/?lang=ko');expect(p.locator('html')).to_have_attribute('lang','ko')
            expect(p.locator('#app h1')).to_be_visible();p.wait_for_timeout(300)
            assert not dl(p) and not req;gate(p,False);c.close()
            # Direct fixture toggle simulates authorized catalog release in
            # this test DB only; production catalog import/release is covered
            # independently by core API regression tests.
            with sqlite3.connect(td+'/test.sqlite') as db:
                db.execute('UPDATE korean_release SET public_enabled=1 WHERE id=1')
            assert api('/api/settings')['ko_public'] is True
            published=next(x for x in api('/api/legal/ko/pages')['pages'] if x['slug']=='privacy')
            assert published['released'] and published['base_version']==policy and published['translation_version']==ko_version
            for conf in ({}, {'ko_analytics_enabled':False,'approved_ko_privacy_translation_version':ko_version},
                         {'ko_analytics_enabled':True,'approved_ko_privacy_translation_version':ko_version+1},
                         {'ko_analytics_enabled':'true','approved_ko_privacy_translation_version':ko_version}):
                c,p,req=open_context(inject=prior,ko_config=conf)
                p.goto(PUBLIC+'/?lang=ko');expect(p.locator('html')).to_have_attribute('lang','ko')
                expect(p.locator('#app h1')).to_be_visible();p.wait_for_timeout(300)
                assert not dl(p) and not req;gate(p,False);c.close()
            # Existing JA consent on the same SPA must not emit even a
            # language_switch event into unconsented Korean.
            c,p,req=open_context(inject=prior,ko_config=ko_config)
            p.goto(PUBLIC+'/?lang=ja');wait_event(p,'page_view')
            before=len(events(p));p.locator('button[data-lang="ko"]').click()
            expect(p.locator('html')).to_have_attribute('lang','ko')
            expect(p.locator('#tng-cookie-banner')).to_be_visible()
            assert len(events(p))==before and len(req)==1
            assert p.evaluate("window['ga-disable-"+ID+"']===true")
            c.close()
            # Exact matching three gates, but an old JP/EN/ZH opt-in must not
            # silently enroll the visitor in the newly released Korean locale.
            c,p,req=open_context(inject=prior,ko_config=ko_config)
            p.goto(PUBLIC+'/?lang=ko');expect(p.locator('html')).to_have_attribute('lang','ko')
            gate(p);expect(p.locator('#tng-cookie-banner')).to_be_visible()
            expect(p.locator('#tng-cookie-banner')).to_contain_text('광고 목적의 추적은 하지 않습니다.')
            expect(p.locator('#tng-cookie-banner a')).to_have_attribute('href','/legal/privacy?lang=ko')
            assert not req and not dl(p)
            p.get_by_role('button',name='동의',exact=True).click();wait_event(p,'page_view')
            assert len(req)==1 and events(p,'page_view')[0][2]['content_language']=='ko'
            config=[x for x in dl(p) if x[0]=='config'][0][2]
            assert config['allow_google_signals'] is False and config['allow_ad_personalization_signals'] is False
            assert config['send_page_view'] is False and config['cookie_expires']==15552000
            assert all(x[2]['ad_storage']=='denied' and x[2]['ad_user_data']=='denied' and x[2]['ad_personalization']=='denied' for x in dl(p) if x[0]=='consent')
            saved=p.evaluate("(k)=>JSON.parse(localStorage.getItem(k))",PREF)
            assert saved['ko_translation_version']==ko_version and saved['choice']=='accept' and saved['expires']>0
            assert p.evaluate("window['ga-disable-"+ID+"']") is False
            # Korean approved guide uses the same local analytics module and
            # never a separate original GA tag. Only the fixed path is sent.
            p.goto(PUBLIC+'/guides/ko/best-clubs-roppongi.html');gate(p);wait_event(p,'page_view')
            assert len(events(p,'page_view'))==1 and events(p,'page_view')[0][2]['content_language']=='ko'
            assert events(p,'page_view')[0][2]['page_location']==PUBLIC+'/guides/ko/best-clubs-roppongi.html'
            p.goto(PUBLIC+'/legal/privacy?lang=ko');gate(p);wait_event(p,'page_view')
            assert events(p,'page_view')[0][2]['content_language']=='ko'
            p.locator('#tng-cookie-settings').click()
            p.get_by_role('button',name='거부',exact=True).click()
            assert p.evaluate("window['ga-disable-"+ID+"']===true")
            saved=p.evaluate("(k)=>JSON.parse(localStorage.getItem(k))",PREF)
            assert saved['choice']=='decline' and 'ko_translation_version' not in saved
            count=len(req)
            p.goto(PUBLIC+'/?lang=ja');gate(p);assert not dl(p) and len(req)==count
            p.goto(PUBLIC+'/guides/ko/best-clubs-roppongi.html');gate(p);assert not dl(p) and len(req)==count
            c.close()
            # Unknown query or PII-bearing routes remain blocked even after Korean acceptance.
            approved_pref="if(!localStorage.getItem('"+PREF+"'))localStorage.setItem('"+PREF+"',JSON.stringify({choice:'accept',version:"+str(policy)+",ko_translation_version:"+str(ko_version)+",expires:Date.now()+86400000}))"
            c,p,req=open_context(inject=approved_pref,ko_config=ko_config)
            p.goto(PUBLIC+'/contact.html?lang=ko&name=fixture%40example.invalid')
            expect(p.locator('#contactTitle')).to_be_visible();gate(p);assert not dl(p) and not req
            p.goto(PUBLIC+'/?lang=ko');gate(p);wait_event(p,'page_view')
            before=len(events(p))
            p.evaluate("go('store',"+str(stores[0]['id'])+")");wait_event(p,'store_detail_view')
            p.evaluate("go('cast',"+str(casts[0]['id'])+")");wait_event(p,'cast_detail_view')
            assert 'cast_id' not in events(p,'cast_detail_view')[0][2]
            assert 'fixture@example.invalid' not in json.dumps(dl(p),default=str)
            p.evaluate("go('mypage')");p.wait_for_function("window['ga-disable-"+ID+"']===true")
            assert not events(p,'booking_complete');c.close()
            # A Korean draft edit invalidates the old release and approved
            # translation version, even though the source revision is unchanged.
            api('/api/legal/admin/ko/privacy',token,{**copy_ko,'body':copy_ko['body']+' 수정 테스트.','translation_version':ko_version,'action':'draft'},'PUT')
            current_ko=next(x for x in api('/api/legal/ko/pages')['pages'] if x['slug']=='privacy')
            assert not current_ko['released'] and current_ko['base_version']==policy
            c,p,req=open_context(inject=approved_pref,ko_config=ko_config)
            p.goto(PUBLIC+'/?lang=ko');expect(p.locator('html')).to_have_attribute('lang','ko')
            expect(p.locator('#app h1')).to_be_visible();p.wait_for_timeout(300)
            assert not dl(p) and not req;gate(p,False);c.close()
            # A new original privacy revision invalidates every prior consent,
            # even if the old Korean translation and config are present.
            item=api('/api/legal/pages/privacy')
            translations=item['translations']
            translations['ja']['body']+=' Revised synthetic fixture.'
            item=api('/api/legal/admin/pages/privacy/draft',token,{'base_version':item['version'],'translations':translations},'PUT')
            api('/api/legal/admin/pages/privacy/visibility',token,{'action':'publish','reviewed':True,'base_version':item['draft_version'],'finalized':True},'POST')
            c,p,req=open_context(inject=approved_pref,ko_config=ko_config)
            p.goto(PUBLIC+'/?lang=ko');expect(p.locator('html')).to_have_attribute('lang','ko')
            expect(p.locator('#app h1')).to_be_visible();p.wait_for_timeout(300)
            assert not dl(p) and not req;gate(p,False);c.close()
            browser.close()
            print('PASS: Korean preview and stale/missing independent approval blocked; actual released privacy gate + Korean opt-in required, Korean guide/legal SPA measure only fictional safe events; revoke global, PII and private routes blocked.')
            print('PASS: Korean preview blocked before and after prior consent; approved locales unaffected.')
            print('PASS: local-fixture consent gate, accept/decline/revoke, SPA dedup, area/language/click/detail/contact events, no PII fixture strings, staff/private exclusion, static guide, no Google production calls.')
    finally:
        proc.terminate();proc.wait(timeout=10)
