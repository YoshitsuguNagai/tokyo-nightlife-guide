'use strict';
// Isolated integration test. Never touches the production SQLite file.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const Database=require('better-sqlite3');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tng-sitemap-test-'));
const dbPath=path.join(tmp,'test.sqlite');
const port=process.env.SITEMAP_TEST_PORT||39241;
const base='http://127.0.0.1:'+port;
const domain='https://tngtokyo.jp';
let child,db;
let checks=0;
const check=(v,msg)=>{assert.ok(v,msg);checks++};
async function http(p,opts={}){const r=await fetch(base+p,opts);return {status:r.status,headers:r.headers,body:await r.text()};}
const locs=x=>[...x.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1].replaceAll('&amp;','&'));
const details=(kind,id)=>['en','ja','zh'].map(l=>domain+'/?'+kind+'='+id+'&lang='+l);
const isListed=(urls,kind,id)=>details(kind,id).every(u=>urls.includes(u));
const noListed=(urls,kind,id)=>details(kind,id).every(u=>!urls.includes(u));
function canon(html){return (html.match(/<link rel="canonical" href="([^"]+)"/)||[])[1]?.replaceAll('&amp;','&');}
async function sitemap(){
  const s=await http('/sitemap.xml');
  check(s.status===200,'sitemap responds');
  check(s.headers.get('content-type').includes('application/xml'),'XML MIME');
  check(s.headers.get('cache-control')==='no-store','reflect database changes');
  check(s.body.startsWith('<?xml version="1.0" encoding="UTF-8"?>'),'XML declaration');
  const urls=locs(s.body);
  check(new Set(urls).size===urls.length,'no duplicate locations');
  check(urls.every(u=>u.startsWith(domain+'/')),'single canonical domain');
  return {urls,body:s.body};
}
(async()=>{
  child=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),env:{...process.env,DATABASE_PATH:dbPath,PORT:port,ADMIN_INITIAL_PASSWORD:'sitemap-test-only'},stdio:'ignore'});
  let ready=false;
  for(let n=0;n<100;n++){
    await new Promise(r=>setTimeout(r,100));
    try{if((await http('/api/areas')).status===200){ready=true;break}}catch{}
    if(child.exitCode!==null)break;
  }
  check(ready,'test server started');
  db=new Database(dbPath);
  const visibleStore=db.prepare("INSERT INTO stores(name_ja,name_en,name_zh,status) VALUES('公開店舗','Public Venue','公开店铺','published')").run().lastInsertRowid;
  const hiddenStore=db.prepare("INSERT INTO stores(name_en,status) VALUES('Unpublished Venue','draft')").run().lastInsertRowid;
  const cast=db.prepare("INSERT INTO casts(store_id,display_name,status) VALUES(?, 'Public Cast', 'published')").run(visibleStore).lastInsertRowid;
  const hiddenCast=db.prepare("INSERT INTO casts(store_id,display_name,status) VALUES(?, 'Draft Cast', 'draft')").run(visibleStore).lastInsertRowid;
  const parentHiddenCast=db.prepare("INSERT INTO casts(store_id,display_name,status) VALUES(?, 'Parent Hidden Cast', 'published')").run(hiddenStore).lastInsertRowid;
  const event=db.prepare("INSERT INTO events(store_id,title_ja,title_en,title_zh,status) VALUES(?,'公開イベント','Public Event','公开活动','published')").run(visibleStore).lastInsertRowid;
  const hiddenEvent=db.prepare("INSERT INTO events(store_id,title_en,status) VALUES(?,'Draft Event','draft')").run(visibleStore).lastInsertRowid;
  const parentHiddenEvent=db.prepare("INSERT INTO events(store_id,title_en,status) VALUES(?,'Parent Hidden Event','published')").run(hiddenStore).lastInsertRowid;
  db.prepare("INSERT INTO blogs(slug,title_ja,title_en,title_zh,status) VALUES('sitemap-public-test','公開記事','Public Article','公开文章','published')").run();
  db.prepare("INSERT INTO blogs(slug,title_en,status) VALUES('sitemap-draft-test','Draft Article','draft')").run();
  db.prepare("INSERT INTO users(name,email,role) VALUES('Secret Test User','private@example.invalid','user')").run();
  // Publish only a test-fixture legal page directly in the isolated database.
  const copy=JSON.stringify({ja:{title:'運営者',body:'テスト'},en:{title:'About',body:'Test'},zh:{title:'运营方',body:'测试'}});
  db.prepare("INSERT INTO legal_page_revisions(slug,version,content_json,action,created_at) VALUES('about',2,?,'publish',datetime('now'))").run(copy);
  db.prepare("UPDATE legal_pages SET visible=1,published_version=2 WHERE slug='about'").run();
  let {urls,body}=await sitemap();
  check(urls.includes(domain+'/'),'English/default home');
  check(urls.includes(domain+'/?lang=ja')&&urls.includes(domain+'/?lang=zh'),'home languages');
  check(isListed(urls,'store',visibleStore),'public venue all languages');
  check(isListed(urls,'cast',cast),'public cast all languages');
  check(isListed(urls,'event',event),'public event all languages');
  check(isListed(urls,'blog','sitemap-public-test'),'published non-guide blog');
  for(const [type,id] of [['store',hiddenStore],['cast',hiddenCast],['cast',parentHiddenCast],['event',hiddenEvent],['event',parentHiddenEvent],['blog','sitemap-draft-test'],['event',-911]]){
    check(noListed(urls,type,id),type+' private/draft/synthetic absent');
  }
  check(urls.filter(u=>u.includes('/guides/')).length===12,'12 guide pages');
  check(!urls.some(u=>u.includes('blog=tokyo-nightlife-beginners-guide')),'duplicate blog guide excluded');
  check(urls.filter(u=>u.includes('/legal/')).length===3,'only published legal page');
  check(!body.includes('private@example.invalid')&&!body.includes('Secret Test User')&&!body.includes('onrender.com'),'no visitor information or legacy domains');
  check(!urls.some(u=>/admin|coupon|password|contact\.html|api\//.test(u)),'non-public/private/coupon routes excluded');
  check(body.includes('hreflang="zh-Hans"')&&body.includes('hreflang="x-default"'),'multilingual alternate links');
  for(const url of [domain+'/',domain+'/?lang=ja',domain+'/?lang=zh',...details('store',visibleStore),...details('cast',cast),...details('event',event),...details('blog','sitemap-public-test'),domain+'/legal/about?lang=ja',domain+'/legal/about?lang=en',domain+'/legal/about?lang=zh',...urls.filter(u=>u.includes('/guides/'))]){
    const page=await http(url.slice(domain.length));
    check(page.status===200,url+' status');
    check(canon(page.body)===url,url+' canonical');
    check(!page.headers.get('x-robots-tag'),url+' indexable');
    check((page.body.match(/rel="canonical"/g)||[]).length===1,url+' exactly one canonical');
  }
  const notPublished=await http('/legal/privacy?lang=ja');
  check(notPublished.status===404&&notPublished.headers.get('x-robots-tag')==='noindex','unpublished legal 404');
  for(const [p,status] of [['/?store='+hiddenStore,404],['/?cast='+hiddenCast,404],['/?cast='+parentHiddenCast,404],['/?event='+hiddenEvent,404],['/?event='+parentHiddenEvent,404],['/?blog=sitemap-draft-test',404],['/?reset=private@example.invalid',200],['/?store=1&email=private@example.invalid',200],['/admin.html',200],['/legal.html',200],['/contact.html',200]]){
    const r=await http(p);
    check(r.status===status,p+' appropriate HTTP status');
    check(r.headers.get('x-robots-tag')==='noindex'||r.body.includes('name="robots" content="noindex"'),p+' noindex');
    check(!r.body.includes('private@example.invalid'),p+' private query not reflected');
  }
  const hostile=await http('/sitemap.xml',{headers:{Host:'attacker.example.invalid'}});
  check(!hostile.body.includes('attacker.example.invalid'), 'request Host cannot poison sitemap');
  const robots=await http('/robots.txt');
  check(robots.status===200&&robots.body.includes('Sitemap: '+domain+'/sitemap.xml')&&!robots.body.includes('onrender.com'),'robots directs current main sitemap');
  const guideXml=await http('/guides-sitemap.xml');
  check(guideXml.status===200&&locs(guideXml.body).length===12&&!guideXml.body.includes('onrender.com'),'legacy guide sitemap normalized');
  const home=await http('/');
  check(!home.body.includes('www.tokyo-nightlife-guide.onrender.com')&&!home.body.includes('tokyo-nightlife-guide.onrender.com'),'homepage guide links normalized');
  db.prepare("UPDATE stores SET status='draft' WHERE id=?").run(visibleStore);
  db.prepare("UPDATE legal_pages SET visible=0 WHERE slug='about'").run();
  ({urls}=await sitemap());
  check(noListed(urls,'store',visibleStore)&&noListed(urls,'cast',cast)&&noListed(urls,'event',event),'parent hidden reflected immediately');
  check(!urls.some(u=>u.includes('/legal/about?')),'legal hide reflected immediately');
  db.prepare("UPDATE stores SET status='published' WHERE id=?").run(visibleStore);
  db.prepare("DELETE FROM casts WHERE id=?").run(cast);
  ({urls}=await sitemap());
  check(isListed(urls,'store',visibleStore)&&noListed(urls,'cast',cast)&&isListed(urls,'event',event),'republication and deletion reflected immediately');
  check((await http('/api/coupons')).body==='[]','coupons still retired');
  console.log('Sitemap tests passed:',checks,'checks; final isolated sitemap URLs:',urls.length);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
  if(db)db.close();
  if(child&&child.exitCode===null){child.kill();await once(child,'exit');}
  fs.rmSync(tmp,{force:true,recursive:true});
});
