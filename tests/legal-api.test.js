'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const Database=require('better-sqlite3');
const seed=require('../legal-copy.json');
const slugs=Object.keys(seed);
const BASE='http://127.0.0.1:'+(process.env.LEGAL_TEST_PORT||39181);
const port=BASE.split(':').pop();
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tng-legal-test-'));
const dbPath=path.join(tmp,'test.sqlite');
let child;
let checks=0;
const check=(x,msg)=>{assert.ok(x,msg);checks++;};
async function api(url,{method='GET',token,body}={}){
  const r=await fetch(BASE+url,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const b=await r.text();let d=b;try{d=JSON.parse(b)}catch{}
  return {status:r.status,data:d};
}
async function start(script){
  child=spawn(process.execPath,[script],{cwd:path.join(__dirname,'..'),env:{...process.env,DATABASE_PATH:dbPath,PORT:port,ADMIN_INITIAL_PASSWORD:'test-admin-password'},stdio:'ignore'});
  for(let i=0;i<80;i++){await new Promise(r=>setTimeout(r,100));try{if((await api('/api/areas')).status===200)return;}catch{}if(child.exitCode!==null)throw Error(script+' exited '+child.exitCode);}
  throw Error('server failed to start');
}
async function stop(){if(child&&child.exitCode===null){child.kill();await once(child,'exit');}child=null;}
function snapshot(){
  const db=new Database(dbPath,{readonly:true});
  try{
    return Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('legal_ko_revisions','content_translations','korean_release','korean_release_catalog','legal_ko_release','legal_ko_release_history')").all().map(({name})=>[name,db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY ROWID').all()]));
  }finally{db.close();}
}
(async()=>{
  // Start baseline first from pristine Git main source materialized by runner. Then backup isolated seeded DB.
  if(process.env.BASELINE_SERVER){
    await start(process.env.BASELINE_SERVER);
    await stop();
  }
  // Fallback: create previous schema through original db module, which was left completely unchanged.
  else spawnBaseline();
  const before=snapshot();
  fs.copyFileSync(dbPath,path.join(tmp,'before.sqlite'));
  await start('server.js');
  const after=snapshot();
  if(process.env.BASELINE_SERVER)assert.deepEqual(after,before);
  else for(const [name,rows] of Object.entries(before)){
    if(!['stores','casts'].includes(name))assert.deepEqual(after[name],rows);
    else assert.equal(after[name].length,rows.length);
  }
  checks++;
  const migration=new Database(dbPath,{readonly:true});
  check(migration.prepare('SELECT public_enabled FROM korean_release WHERE id=1').get().public_enabled===0,'new Korean release defaults to off');
  for(const name of ['korean_release_catalog','legal_ko_release','legal_ko_release_history'])check(migration.prepare('SELECT count(*) AS n FROM '+name).get().n===0,'no preapproved/released Korean rows');
  migration.close();
  check((await api('/api/legal/pages')).data.pages.length===0,'seed is private');
  for(const slug of slugs){
    check((await api('/legal/'+slug)).status===404,'draft route 404');
    check((await api('/api/legal/pages/'+slug)).status===404,'draft API 404');
  }
  check((await api('/legal-copy.json')).status===404,'seed file not published');
  check((await api('/api/coupons')).data.length===0,'coupon remains discontinued');
  check((await api('/api/messages',{method:'POST',body:{}})).status===410,'DM disable remains');
  check((await api('/contact.html')).status===200,'legacy concierge URL');
  check((await api('/api/stores')).status===200,'stores unchanged');
  const user=async(email,password)=>(await api('/api/auth/login',{method:'POST',body:{email,password}})).data.token;
  const admin=await user('admin@tng.jp','test-admin-password'),store=await user('club1@tng.jp','club123'),cast=await user('cast1@tng.jp','cast123'),customer=await user('user@tng.jp','user123');
  check(!!admin&&!!store&&!!cast&&!!customer,'existing user roles login');
  for(const token of [store,cast,customer]){
    check((await api('/api/legal/admin/pages',{token})).status===403,'role denied');
    check((await api('/api/legal/admin/pages/terms/history',{token})).status===403,'role denied history');
    check((await api('/api/legal/admin/pages/about/draft',{method:'PUT',token,body:{base_version:1,translations:seed.about}})).status===403,'role denied edit');
    check((await api('/api/legal/admin/contacts',{token})).status===403,'role denied inquiry inbox');
    check((await api('/api/legal/admin/pages/about/visibility',{method:'POST',token,body:{action:'publish',base_version:1,reviewed:true}})).status===403,'role denied publish');
  }
  check((await api('/api/legal/admin/pages')).status===401,'anonymous admin denied');
  const all=(await api('/api/legal/admin/pages',{token:admin})).data;
  check(all.pages.length===7&&all.languages.length===3,'admin draft catalogue');
  check(all.pages.every(p=>p.visible===false&&p.draft_version===1&&p.translations.ja.body&&p.translations.en.body&&p.translations.zh.body),'all seed drafts complete');
  const publish=async(slug,base=1,extra={})=>api('/api/legal/admin/pages/'+slug+'/visibility',{method:'POST',token:admin,body:{action:'publish',base_version:base,reviewed:true,...extra}});
  check((await publish('legal-notice')).status===400,'unresolved payment disclosure gated');
  check((await publish('legal-notice',1,{finalized:true})).status===400,'seed disclosure cannot be published unchanged');
  check((await publish('cancellation')).status===400,'unresolved cancellation gated');
  check((await publish('cancellation',1,{finalized:true})).status===400,'seed cancellation cannot be published unchanged');
  check((await publish('privacy')).status===400,'privacy requires confirmation');
  check((await publish('contact')).status===409,'privacy first');
  const reg={name:'Test Customer',email:'test@example.invalid',password:'test-password',language:'ja'};
  check((await api('/api/legal/registration-agreement')).data.required===false,'legacy registration before launch unchanged');
  check((await api('/api/auth/register',{method:'POST',body:{...reg,email:'before@example.invalid'}})).status===200,'legacy signup before rollout');
  check((await publish('terms')).status===200,'terms publish');
  check((await api('/api/auth/register',{method:'POST',body:{...reg,email:'partial@example.invalid'}})).status===200,'partial publication preserves registration');
  check((await publish('privacy',1,{finalized:true})).status===200,'privacy publish after confirmation');
  const state=(await api('/api/legal/registration-agreement')).data;
  check(state.required&&state.available&&state.terms===2&&state.privacy===2,'consent versions');
  check((await api('/api/auth/register',{method:'POST',body:reg})).status===409,'no consent refused');
  check((await api('/api/auth/register',{method:'POST',body:{...reg,legal_consent:true,terms_version:1,privacy_version:2}})).status===409,'stale consent refused');
  const created=await api('/api/auth/register',{method:'POST',body:{...reg,legal_consent:true,terms_version:state.terms,privacy_version:state.privacy}});
  check(created.status===200&&created.data.token,'consent signup works');
  const db=new Database(dbPath,{readonly:true});
  let records=db.prepare('SELECT slug,version,accepted_at,language FROM legal_consents WHERE user_id=?').all(created.data.user.id);
  check(records.length===2&&records.every(r=>r.version===2&&r.language==='ja'&&r.accepted_at),'version + timestamp saved');
  db.close();
  const tNew=JSON.parse(JSON.stringify(seed.terms));tNew.ja.body+='\n\nTest draft marker only';
  const saved=await api('/api/legal/admin/pages/terms/draft',{method:'PUT',token:admin,body:{base_version:2,translations:tNew}});
  check(saved.status===200&&saved.data.draft_version===3,'save separate draft');
  check((await api('/api/legal/pages/terms')).data.translations.ja.body===seed.terms.ja.body,'public version immutable');
  check((await api('/api/legal/admin/pages/terms/draft',{method:'PUT',token:admin,body:{base_version:2,translations:tNew}})).status===409,'stale update rejected');
  const hist=(await api('/api/legal/admin/pages/terms/history',{token:admin})).data;
  check(hist.length===3&&hist[0].action==='draft','version history');
  check((await api('/api/legal/admin/pages/terms/history/2',{token:admin})).data.translations.ja.body===seed.terms.ja.body,'historical snapshot');
  check((await publish('about')).status===200,'about published');
  check((await publish('contact')).status===200,'contact published');
  check((await publish('partner-terms')).status===200,'partner published');
  check((await api('/legal/about?lang=zh')).status===200,'shareable public legal URL');
  check((await api('/api/legal/pages')).data.pages.length===5,'only published links');
  for(const token of [store,cast]){
    let p=(await api('/api/legal/partner-agreement',{token})).data;
    check(p.version===2&&!p.accepted_at,'partner has not consented');
    check((await api('/api/legal/partner-agreement',{method:'POST',token,body:{accepted:true,version:2,language:'en'}})).status===200,'partner agreement recorded');
    p=(await api('/api/legal/partner-agreement',{token})).data;
    check(!!p.accepted_at,'partner timestamp visible');
  }
  check((await api('/api/legal/partner-agreement',{token:customer})).status===403,'customer cannot partner');
  const contact={name:'Tester',email:'test@example.invalid',phone:'',category:'other',body:'Hello',language:'en',privacy_consent:true,privacy_version:2};
  check((await api('/api/legal/contact',{method:'POST',body:{...contact,privacy_consent:false}})).status===409,'contact no consent refused');
  check((await api('/api/legal/contact',{method:'POST',body:{...contact,email:'bad'}})).status===400,'invalid email rejected');
  check((await api('/api/legal/contact',{method:'POST',body:contact})).status===200,'contact accepted');
  const inbox=(await api('/api/legal/admin/contacts',{token:admin})).data;
  check(inbox.length===1&&inbox[0].accepted_at&&inbox[0].privacy_version===2,'admin inbox consent recorded');
  check((await api('/api/legal/admin/contacts/'+inbox[0].id+'/status',{method:'PUT',token:admin,body:{status:'handled'}})).status===200,'inbox marking');
  check((await api('/api/legal/admin/pages/privacy/visibility',{method:'POST',token:admin,body:{action:'hide',base_version:2}})).status===409,'cannot hide privacy with contact live');
  check((await api('/api/legal/admin/pages/about/visibility',{method:'POST',token:admin,body:{action:'hide',base_version:2}})).status===200,'hide published page');
  check((await api('/legal/about')).status===404,'hidden route 404');
  const beforeRestart=(await api('/api/legal/admin/pages',{token:admin})).data;
  await stop();await start('server.js');
  assert.deepEqual((await api('/api/legal/admin/pages',{token:admin})).data,beforeRestart);checks++;
  const importData={pages:Object.fromEntries(beforeRestart.pages.map(p=>[p.slug,{base_version:p.draft_version,translations:seed[p.slug]}]))};
  check((await api('/api/legal/admin/import',{method:'POST',token:store,body:importData})).status===403,'partner denied import');
  const stale=JSON.parse(JSON.stringify(importData));stale.pages.terms.base_version=0;
  check((await api('/api/legal/admin/import',{method:'POST',token:admin,body:stale})).status===409,'stale import is atomic');
  assert.deepEqual((await api('/api/legal/admin/pages',{token:admin})).data,beforeRestart);checks++;
  const publicBefore=(await api('/api/legal/pages')).data;
  check((await api('/api/legal/admin/import',{method:'POST',token:admin,body:importData})).status===200,'private draft import succeeds');
  assert.deepEqual((await api('/api/legal/pages')).data,publicBefore);checks++;
  console.log('PASS '+checks+' isolated legal API / migration / regression checks');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await stop();fs.rmSync(tmp,{recursive:true,force:true});});
function spawnBaseline(){
  require('node:child_process').execFileSync(process.execPath,['-e',"require('./db').db.close()"],{cwd:path.join(__dirname,'..'),env:{...process.env,DATABASE_PATH:dbPath,ADMIN_INITIAL_PASSWORD:'test-admin-password'},stdio:'ignore'});
}
