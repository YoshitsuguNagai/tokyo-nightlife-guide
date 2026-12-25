'use strict';
// Tests run against disposable SQLite, never production or Google.
const assert=require('node:assert/strict');
const os=require('os'), fs=require('fs'), path=require('path');
const {spawn}=require('child_process');const {once}=require('events');
const Database=require('better-sqlite3');
const root=path.join(__dirname,'..');
const dirs=fs.readdirSync(path.join(root,'public/guides/ko')).filter(x=>x.endsWith('.html'));
assert.ok(dirs.length>=3);
let checks=0;
function check(x,why){assert.ok(x,why);checks++}
async function run(preview,production,port){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tng-ko-seo-'));
 const dbPath=path.join(temp,'test.sqlite');
 const child=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,DATABASE_PATH:dbPath,PORT:String(port),ADMIN_INITIAL_PASSWORD:'test-not-production',NODE_ENV:production?'production':'test',TNG_KO_PREVIEW:preview?'1':'0',TNG_KO_PUBLIC:'0'},stdio:'ignore'});
 const base='http://127.0.0.1:'+port;
 const http=async p=>{const r=await fetch(base+p);return {status:r.status,headers:r.headers,body:await r.text()}};
 let db;
 try{
  for(let i=0;i<100;i++){try{if((await http('/api/areas')).status===200)break}catch{} await new Promise(r=>setTimeout(r,100));}
  db=new Database(dbPath);
  const sid=db.prepare("INSERT INTO stores(name_ja,name_en,name_zh,status) VALUES('テスト & 店','Fake Venue','测试店','published')").run().lastInsertRowid;
  const hidden=db.prepare("INSERT INTO stores(name_ja,status) VALUES('Hidden','draft')").run().lastInsertRowid;
  const copy=JSON.stringify({ja:{title:'運営者情報',body:'テストのみ'},en:{title:'About',body:'Test only'},zh:{title:'关于我们',body:'测试'}});
  db.prepare("INSERT INTO legal_page_revisions(slug,version,content_json,action,created_at) VALUES('about',2,?,'publish',datetime('now'))").run(copy);
  db.prepare("UPDATE legal_pages SET visible=1,published_version=2 WHERE slug='about'").run();
  const expected=preview&&!production;
  const settings=JSON.parse((await http('/api/settings')).body);
  check(settings.ko_preview===expected,'Korean settings gate');
  const data=JSON.parse((await http('/api/stores/'+sid)).body);
  check(Object.hasOwn(data,'_ko_fields')===expected,'Public catalog shape unchanged outside preview');
  if(!expected)check([401,404].includes((await http('/api/translations/admin/store')).status),'Korean admin route denies unauthenticated outside preview');
  const s=await http('/sitemap.xml');
  check(s.status===200,'sitemap');
  check(!s.body.includes('lang=ko')&&!s.body.includes('/guides/ko/')&&!s.body.includes('hreflang="ko"'),'No Korean drafts indexed even in preview');
  check(s.body.includes('lang=ja')&&s.body.includes('lang=zh')&&s.body.includes('hreflang="en"'),'3 approved languages preserved');
  for(const route of ['/?lang=ko','/?store='+sid+'&lang=ko','/legal/about?lang=ko','/contact.html?lang=ko',...dirs.map(x=>'/guides/ko/'+x),'/guides/%6bo/'+dirs[0],'/%67uides/ko/'+dirs[0]]){
   const r=await http(route);
   check(r.status===(expected?200:404),route+' gate expected '+expected+' actual '+r.status);
   check((r.headers.get('x-robots-tag')||'').includes('noindex')||r.body.includes('name="robots" content="noindex"'),route+' noindex');
   if(expected&&route.startsWith('/?')){check(r.body.includes('<html lang="ko"'),route+' SEO lang');check(r.body.includes('property="og:locale" content="ko_KR"'),route+' Korean OGP');check(/<title>.*[가-힣].*<\/title>/.test(r.body),route+' Korean title');}
  }
  check((await http('/?store='+hidden+'&lang=ko')).status===404,'Hidden store not exposed');
  check((await http('/legal/privacy?lang=ko')).status===404,'Unpublished legal page not exposed');
  for(const l of ['ja','en','zh']){
   const r=await http('/?store='+sid+'&lang='+l);
   check(r.status===200,'Existing store '+l);check(!r.headers.get('x-robots-tag'),'Previously published locale indexable '+l);
   check(r.body.includes('rel="canonical" href="https://tngtokyo.jp/?store='+sid+'&amp;lang='+l+'"'),'Canonical '+l);
   check(!r.body.includes('hreflang="ko"'),'No unapproved hreflang');
  }
  if(production){
   // Disposable fixture: simulate a persisted admin-approved release only in test DB.
   // Real activation remains protected by the separate exact-bundle and legal API tests.
   const tr=require('../translation-module');
   db.prepare("UPDATE stores SET desc_ja='Test Japanese description' WHERE id=?").run(sid);
   const draft=db.prepare("INSERT INTO stores(name_ja,desc_ja,status)VALUES('Draft fixture','Original','published')").run().lastInsertRowid;
   const stale=db.prepare("INSERT INTO stores(name_ja,desc_ja,status)VALUES('Stale fixture','Original','published')").run().lastInsertRowid;
   const write=(id,field,status)=>{
    const source=tr.getSource('store',tr.findEntity(db,'store',id),field);
    db.prepare("INSERT INTO content_translations(entity_type,entity_id,field,locale,translated_text,source_fingerprint,review_status)VALUES('store',?,?,'ko',?,?,?)").run(id,field,'검토된 한국어 '+field,source.source_fingerprint,status);
    db.prepare("INSERT INTO korean_release_catalog VALUES('store',?,?,'ko',?,?)").run(id,field,source.source_fingerprint,require('crypto').createHash('sha256').update('검토된 한국어 '+field).digest('hex'));
   };
   for(const f of ['name','desc']){write(sid,f,'reviewed');write(draft,f,'draft');write(stale,f,'reviewed');}
   db.prepare("UPDATE stores SET desc_ja='Changed original' WHERE id=?").run(stale);
   db.prepare("INSERT INTO legal_ko_revisions VALUES('about',1,2,'published','운영자 정보','검토 완료 본문','reviewed',datetime('now'),1)").run();
   db.prepare("INSERT INTO legal_ko_release VALUES('about',2,1,1,datetime('now'),1)").run();
   const before=await http('/sitemap.xml');
   const count=x=>(x.match(/<url>/g)||[]).length;
   db.prepare("UPDATE korean_release SET public_enabled=1 WHERE id=1").run();
   const enabled=JSON.parse((await http('/api/settings')).body);
   check(enabled.ko_public===true,'persisted production gate enabled (test fixture only)');
   const sitemap=await http('/sitemap.xml');
   check(count(sitemap.body)===count(before.body)+7,'Exactly 7 new KO URLs: home, 4 guides, reviewed store, released legal');
   check(sitemap.body.includes('?store='+sid+'&amp;lang=ko'),'Reviewed store in sitemap');
   for(const id of [draft,stale,hidden])check(!sitemap.body.includes('?store='+id+'&amp;lang=ko'),'Non-ready store omitted');
   const home=await http('/?lang=ko');
   check(home.status===200&&!home.headers.get('x-robots-tag'),'Released home indexable');
   for(const lang of ['ja','en','zh','ko']){
    const route='/?store='+sid+'&lang='+lang;
    const r=await http(route);
    check(r.status===200&&!r.headers.get('x-robots-tag'),'Ready store indexable '+lang);
    check(r.body.includes('hreflang="ko" href="https://tngtokyo.jp/?store='+sid+'&amp;lang=ko"'),'Reciprocal alternate '+lang);
    check(r.body.includes('rel="canonical" href="https://tngtokyo.jp/?store='+sid+'&amp;lang='+lang+'"'),'Self canonical '+lang);
    for(const file of dirs){
     const guide=await http('/guides/'+lang+'/'+file);
     check(guide.status===200&&!guide.headers.get('x-robots-tag'),'Approved guide indexable '+lang);
     check(!guide.body.includes('content="noindex,nofollow"'),'No draft robots on approved guide');
     check(guide.body.includes('rel="canonical" href="https://tngtokyo.jp/guides/'+lang+'/'+file+'"'),'Guide self canonical');
     check(guide.body.includes('rel="alternate" hreflang="ko" href="https://tngtokyo.jp/guides/ko/'+file+'"'),'Guide reciprocal KO alternate');
     check(!guide.body.includes('한국어 번역 검토용 초안'),'Live guide draft banner removed');
    }
   }
   for(const id of [draft,stale]){
    const fallback=await http('/?store='+id+'&lang=ko');
    check(fallback.status===200&&fallback.headers.get('x-robots-tag').includes('noindex'),'Unreviewed/stale fallback noindex');
    check(!(await http('/?store='+id+'&lang=ja')).body.includes('hreflang="ko"'),'Unreviewed/stale absent in JA alternates');
   }
   const releasedLegal=await http('/legal/about?lang=ko');
   check(releasedLegal.status===200&&!releasedLegal.headers.get('x-robots-tag'),'Released legal indexable');
   check(releasedLegal.body.includes('rel="canonical" href="https://tngtokyo.jp/legal/about?lang=ko"'),'Legal self canonical');
   check((await http('/legal/about?lang=ja')).body.includes('hreflang="ko"'),'Legal reciprocal alternate');
   check((await http('/contact.html?lang=ko&booking=1')).headers.get('x-robots-tag').includes('noindex'),'Contact remains noindex');
   check((await http('/?lang=ko&private=secret')).headers.get('x-robots-tag').includes('noindex'),'Unrecognized query remains noindex');
   db.prepare("UPDATE content_translations SET translated_text='edited without approval' WHERE entity_type='store' AND entity_id=? AND field='desc'").run(sid);
   check((await http('/?store='+sid+'&lang=ko')).headers.get('x-robots-tag').includes('noindex'),'Edited manifest translation loses indexability');
   check(!(await http('/sitemap.xml')).body.includes('?store='+sid+'&amp;lang=ko'),'Edited manifest translation removed from sitemap');
   db.prepare("UPDATE legal_pages SET published_version=1 WHERE slug='about'").run();
   const legalFallback=await http('/legal/about?lang=ko');
   check(legalFallback.status===200&&legalFallback.headers.get('x-robots-tag').includes('noindex'),'Stale legal fallback noindex');
   check(!(await http('/sitemap.xml')).body.includes('/legal/about?lang=ko'),'Stale legal excluded');
   db.prepare("UPDATE korean_release SET public_enabled=0 WHERE id=1").run();
   check((await http('/?lang=ko')).status===404,'Persisted release disable removes KO home');
   check((await http('/guides/ko/'+dirs[0])).status===404,'Persisted release disable removes KO guide');
   check(!(await http('/sitemap.xml')).body.includes('hreflang="ko"'),'Persisted release disable removes KO sitemap');
  }
  console.log('Korean preview: '+expected+'; production: '+production+' passed');
 }finally{if(db)db.close();if(child.exitCode===null){child.kill();await once(child,'exit');}fs.rmSync(temp,{recursive:true,force:true});}
}
(async()=>{await run(false,false,39301);await run(true,false,39302);await run(true,true,39303);console.log('KO SEO tests passed:',checks)})().catch(e=>{console.error(e);process.exitCode=1});
