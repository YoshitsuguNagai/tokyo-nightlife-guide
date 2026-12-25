'use strict';
const assert=require('node:assert/strict');
const Database=require('better-sqlite3');
const express=require('express');
const {once}=require('node:events');
const {mountLegal,getApprovedKoreanLegal,getReleasedKoreanLegal,SLUGS,LANGS}=require('../legal');
const db=new Database(':memory:');
db.pragma('foreign_keys = ON');
db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, role TEXT NOT NULL); INSERT INTO users VALUES (1,\'admin\'),(2,\'store\'),(3,\'cast\'),(4,\'user\')');
const app=express();
app.use(express.json());
function auth(req,res,next){const id=Number(req.get('authorization'));const u=db.prepare('SELECT * FROM users WHERE id=?').get(id);if(!u)return res.sendStatus(401);req.user=u;next();}
function adminOnly(req,res,next){if(req.user.role!=='admin')return res.sendStatus(403);next();}
require('../translation-module').initTranslations(db);
const legal=mountLegal(app,{db,auth,adminOnly});
let checks=0;
const check=(actual,expected,msg)=>{assert.deepEqual(actual,expected,msg);checks++;};
function snapshot(){
  return Object.fromEntries(['legal_pages','legal_page_revisions','legal_consents','legal_contact_messages'].map(t=>[t,db.prepare('SELECT * FROM '+t+' ORDER BY ROWID').all()]));
}
const seed=Object.fromEntries(LANGS.map(l=>[l,{title:'Title '+l,body:'Approved source '+l}]));
function editOriginal(slug,version){
  return db.transaction(()=>{
    const old=db.prepare('SELECT * FROM legal_page_revisions WHERE slug=? AND version=?').get(slug,version-1);
    const json=JSON.stringify({...JSON.parse(old.content_json),ja:{title:'Updated title',body:'Updated approved source'}});
    db.prepare("INSERT INTO legal_page_revisions(slug,version,content_json,action,created_at) VALUES(?,?,?,'publish',?)").run(slug,version,json,new Date().toISOString());
    db.prepare("UPDATE legal_pages SET draft_json=?,draft_version=?,published_version=?,visible=1 WHERE slug=?").run(json,version,version,slug);
  })();
}
async function main(){
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const api=async(url,{method='GET',body,token}={})=>{
    const r=await fetch(base+url,{method,headers:{...(token?{authorization:String(token)}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const raw=await r.text();let data=raw;try{data=JSON.parse(raw);}catch{}
    return {status:r.status,data,headers:r.headers};
  };
  const ko=(slug='privacy')=>'/api/legal/admin/ko/'+slug;
  const get=(slug='privacy',token=1)=>api(ko(slug),{token});
  const save=(slug,body,token=1)=>api(ko(slug),{method:'PUT',body,token});
  const release=(slug,body,token=1)=>api(ko(slug)+'/release',{method:'POST',body,token});
  // Isolated fixture only; production global release management is tested separately.
  const setGlobal=enabled=>db.prepare('UPDATE korean_release SET public_enabled=? WHERE id=1').run(enabled?1:0);
  const adminOriginal=slug=>api('/api/legal/admin/pages/'+slug+'/draft',{method:'PUT',token:1,body:{base_version:1,translations:seed}});
  const publish=(slug,base_version)=>api('/api/legal/admin/pages/'+slug+'/visibility',{method:'POST',token:1,body:{action:'publish',base_version,reviewed:true,finalized:true}});
  try{
    process.env.TNG_KO_PREVIEW='1';process.env.NODE_ENV='test';
    check(LANGS,['ja','en','zh'],'published contract unchanged');
    check((await api('/api/legal/pages')).data,{languages:LANGS,pages:[]},'seed not exposed');
    check(legal.validateRegistration({language:'ko'}),'legal_consent_required_or_changed','ko blocks even if current notices hidden');
    for(const slug of ['about','terms','privacy','contact','partner-terms']){
      check((await adminOriginal(slug)).status,200,'original draft saved');
      check((await publish(slug,2)).status,200,'original published');
    }
    for(const slug of ['legal-notice','cancellation'])check((await adminOriginal(slug)).status,200,'unpublished Japanese v2 saved');
    check((await api('/api/legal/pages')).data.languages,LANGS,'public list unchanged');
    const baseline=snapshot();
    const listBefore=(await api('/api/legal/pages')).data;
    const privacyBefore=(await api('/api/legal/pages/privacy')).data;
    check((await get('privacy',2)).status,403,'store denied');
    check((await get('privacy',3)).status,403,'cast denied');
    check((await get('privacy',4)).status,403,'customer denied');
    check((await api(ko())).status,401,'anonymous denied');
    const initial=(await get()).data;
    check([initial.source_kind,initial.base_version,initial.source,initial.latest],['published',3,seed.ja,null],'current approved original source');
    const raw={action:'draft',base_version:3,source_kind:'published',translation_version:0,title:'개인정보 처리방침',body:'PRIVATE KOREAN DRAFT'};
    check((await save('privacy',raw,2)).status,403,'store write denied');
    check((await save('privacy',{...raw,base_version:2})).status,409,'wrong source version rejected');
    check((await save('privacy',{...raw,source_kind:'draft'})).status,409,'wrong source kind rejected');
    const written=await save('privacy',raw);
    check(written.status,200,'draft persisted');
    check(written.data.latest.translation_version,1,'independent version');
    check((await save('privacy',raw)).status,409,'stale writer rejected');
    check(getApprovedKoreanLegal(db,'privacy'),null,'draft not approved');
    const preview=await api('/api/legal/ko/pages/privacy');
    check(preview.data.source,seed.ja,'ko preview JA source only');
    check(preview.data.preview,true,'preview explicit');
    check(JSON.stringify(preview.data).includes(raw.body),false,'private draft not leaked');
    check(JSON.stringify((await api('/api/legal/ko/pages')).data).includes(raw.body),false,'listing no leaked text');
    check((await api('/legal/privacy?lang=ko')).headers.get('x-robots-tag').includes('noindex'),true,'preview noindex');
    check((await get('legal-notice')).data.source_kind,'draft','unpublished source remains draft');
    check((await get('legal-notice')).data.base_version,2,'latest hidden original v2');
    check((await save('legal-notice',{...raw,base_version:1,source_kind:'draft'})).status,409,'obsolete original v1 denied');
    const unpub={...raw,base_version:2,source_kind:'draft'};
    check((await save('legal-notice',unpub)).status,200,'private base draft only');
    check((await api('/api/legal/ko/pages/legal-notice')).status,404,'hidden original not exposed');
    check((await save('legal-notice',{...unpub,translation_version:1,action:'reviewed',reviewed:true,finalized:true})).status,400,'cannot review hidden source');
    const review={...raw,translation_version:1,action:'reviewed',reviewed:true};
    check((await save('privacy',review)).status,400,'privacy review must finalize');
    check((await save('privacy',{...review,body:'modified',finalized:true})).status,400,'cannot edit during review');
    const reviewed=await save('privacy',{...review,finalized:true});
    check(reviewed.status,200,'explicit review on saved version');
    check(getApprovedKoreanLegal(db,'privacy').translation_version,2,'reviewed candidate tracked');
    check((await api('/api/legal/ko/pages/privacy')).data.source,seed.ja,'review does not publish Korean');
    check((await api('/api/legal/pages')).data,listBefore,'public listing and GA contract unchanged');
    check((await api('/api/legal/pages/privacy')).data,privacyBefore,'privacy version and content unchanged');
    check(snapshot(),baseline,'legacy tables unchanged');
    check((await api('/api/legal/registration-agreement?lang=ko')).data,{required:true,available:false,terms:null,privacy:null},'KO registration UI blocked');
    check(legal.validateRegistration({language:'ko',legal_consent:true,terms_version:3,privacy_version:3}),'legal_consent_required_or_changed','KO signup rejected server-side');
    check(legal.validateRegistration({language:'ja',legal_consent:true,terms_version:3,privacy_version:3}),null,'existing JP consent works');
    check((await api('/api/legal/contact',{method:'POST',body:{name:'Test',email:'a@example.invalid',category:'other',body:'Test',language:'ko',privacy_consent:true,privacy_version:3}})).status,409,'KO contact consent blocked');
    check((await api('/api/legal/partner-agreement',{method:'POST',token:2,body:{accepted:true,version:3,language:'ko'}})).status,409,'KO partner consent blocked');
    const allow={enabled:true,base_version:3,translation_version:2,operator_confirmed:true};
    check((await release('privacy',allow,2)).status,403,'store release denied');
    check((await release('privacy',allow,3)).status,403,'cast release denied');
    check((await release('privacy',allow,4)).status,403,'customer release denied');
    check((await api(ko()+'/release',{method:'POST',body:allow})).status,401,'anonymous release denied');
    check((await release('privacy',{...allow,operator_confirmed:false})).status,400,'review alone cannot authorize public release');
    check((await release('privacy',{...allow,translation_version:1})).status,409,'stale translation release denied');
    check((await release('legal-notice',{...allow,base_version:2,translation_version:1})).status,409,'unpublished 3 not authorized');
    check((await release('contact',allow)).status,409,'contact outside KO release scope even when JP public');
    check((await release('privacy',allow)).data.release_enabled,true,'explicit release flagged independently');
    check(getReleasedKoreanLegal(db,'privacy'),null,'global switch disabled, private still');
    process.env.NODE_ENV='production';
    check((await api('/api/legal/ko/pages')).status,404,'global disabled production');
    check((await get()).status,200,'admin may inspect with global disabled');
    check((await api('/api/legal/ko/pages/privacy')).status,404,'explicit page permission does not bypass global');
    setGlobal(true);
    const koPrivacy=(await api('/api/legal/ko/pages/privacy')).data;
    check(koPrivacy.released,true,'both affirmative gates release exact translation');
    check(koPrivacy.translation,{title:raw.title,body:raw.body},'only reviewed Korean body exposed');
    check(koPrivacy.source_language,'ko','Korean source identified');
    check(koPrivacy.translation_version,2,'Korean translation version returned');
    check((await api('/api/legal/ko/pages/about')).data.released,false,'unapproved legal page fallback Japanese');
    check((await api('/api/legal/ko/pages/about')).data.source,seed.ja,'fallback exact visible original');
    check((await api('/api/legal/ko/pages/legal-notice')).status,404,'hidden draft unavailable even with global public gate');
    check((await api('/api/legal/registration-agreement?lang=ko')).data.available,false,'KO consent still independently disabled');
    check((await api('/legal/privacy?lang=ko')).headers.get('x-robots-tag'),null,'exact released Korean page indexable');
    check((await api('/legal/about?lang=ko')).headers.get('x-robots-tag').includes('noindex'),true,'Korean fallback noindex');
    check((await save('about',{...raw,title:'운영자 정보',body:'About reviewed test draft'})).status,200,'about draft saved');
    check((await release('about',{...allow,translation_version:1})).status,400,'unreviewed cannot release');
    check((await save('about',{...review,title:'운영자 정보',body:'About reviewed test draft'})).status,200,'about reviewed');
    check((await release('about',allow)).data.released,true,'about released');
    check((await save('about',{...raw,translation_version:2,title:'운영자 정보',body:'NEW PRIVATE DRAFT'})).status,200,'new Korean draft saved');
    check((await api('/api/legal/ko/pages/about')).data.released,false,'new draft invalidates release of previous reviewed translation');
    check(JSON.stringify((await api('/api/legal/ko/pages/about')).data).includes('NEW PRIVATE DRAFT'),false,'new draft not exposed');
    const hide=await api('/api/legal/admin/pages/about/visibility',{method:'POST',token:1,body:{action:'hide',base_version:3}});
    check(hide.status,200,'hide visible original');
    check((await api('/api/legal/ko/pages/about')).status,404,'hidden original cannot be exposed by old permission');

    check((await release('privacy',{...allow,enabled:false})).data.release_enabled,false,'explicit disable returns fallback');
    check((await api('/api/legal/ko/pages/privacy')).data.released,false,'disabled page fallback');
    check((await release('privacy',allow)).data.released,true,'explicit re-enable');
    check((await api(ko()+'/release-history',{token:1})).data.length,3,'release audit retained');
    setGlobal(false);
    check((await api('/api/legal/ko/pages/privacy')).status,404,'global disable wins');
    setGlobal(true);
    editOriginal('privacy',4);
    check(getApprovedKoreanLegal(db,'privacy'),null,'source version changed; Korean review no longer valid');
    check((await get()).data.stale,true,'stale review indicated');
    check((await save('privacy',{...review,translation_version:2,finalized:true})).status,409,'old source review refused');
    check(getReleasedKoreanLegal(db,'privacy'),null,'stale release not available');
    check((await api('/api/legal/ko/pages/privacy')).data.released,false,'updated JP fallback');
    setGlobal(false);
    process.env.NODE_ENV='production';
    check((await api('/api/legal/ko/pages')).status,404,'preview flag fails closed in production');
    check((await api('/legal/privacy?lang=ko')).status,404,'preview route fails closed in production');
    check((await get()).status,200,'admin private endpoint remains available in production');
    process.env.NODE_ENV='test';delete process.env.TNG_KO_PREVIEW;
    check((await api('/api/legal/ko/pages/privacy')).status,404,'preview disabled default');
    check((await api('/legal/privacy?lang=ko')).status,404,'ko route disabled default');
    check((await api('/legal/privacy?lang=ja')).status,200,'JA route still public');
    console.log('Korean legal checks passed: '+checks);
  }finally{server.close();await once(server,'close');db.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
