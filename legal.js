'use strict';
// Additive legal-page module. Seed source is server-side only; draft records are never public.
const path = require('path');
const fs = require('fs');
const SLUGS = ['about','terms','privacy','legal-notice','cancellation','contact','partner-terms'];
const LANGS = ['ja','en','zh']; // To add languages, extend this list + UI labels and translations.
const CONTACT_TYPES = ['venue','reservation','service','listing','partner','business','privacy','other'];
const TITLE = {
  about:['運営者情報','About Us','关于我们'],
  terms:['利用規約','Terms of Service','服务条款'],
  privacy:['プライバシーポリシー','Privacy Policy','隐私政策'],
  'legal-notice':['特定商取引法に基づく表記','Legal Notice','依日本《特定商业交易法》进行的披露'],
  cancellation:['キャンセル・返金ポリシー','Cancellation & Refund Policy','取消与退款政策'],
  contact:['お問い合わせ','Contact Us','联系我们'],
  'partner-terms':['店舗・キャスト向け利用規約','Partner Terms','店铺与工作人员使用条款']
};
const now = () => new Date().toISOString();
function validLang(l){return LANGS.includes(l);}
function initLegal(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS legal_pages (
      slug TEXT PRIMARY KEY, draft_json TEXT NOT NULL, draft_version INTEGER NOT NULL,
      published_version INTEGER, updated_at TEXT NOT NULL,
      visible INTEGER NOT NULL DEFAULT 0 CHECK (visible IN(0,1))
    );
    CREATE TABLE IF NOT EXISTS legal_page_revisions (
      slug TEXT NOT NULL REFERENCES legal_pages(slug),
      version INTEGER NOT NULL, content_json TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN('seed','draft','publish','hide')),
      created_at TEXT NOT NULL, editor_user_id INTEGER,
      PRIMARY KEY(slug,version)
    );
    CREATE TABLE IF NOT EXISTS legal_consents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slug TEXT NOT NULL, version INTEGER NOT NULL, language TEXT NOT NULL,
      accepted_at TEXT NOT NULL, role_at_acceptance TEXT NOT NULL,
      FOREIGN KEY(slug,version) REFERENCES legal_page_revisions(slug,version),
      UNIQUE(user_id,slug,version)
    );
    CREATE TABLE IF NOT EXISTS legal_contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL,
      category TEXT NOT NULL, body TEXT NOT NULL, language TEXT NOT NULL,
      privacy_slug TEXT NOT NULL DEFAULT 'privacy', privacy_version INTEGER NOT NULL,
      accepted_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new' CHECK(status IN('new','handled')),
      FOREIGN KEY(privacy_slug,privacy_version) REFERENCES legal_page_revisions(slug,version)
    );
  `);
  const seedPath=path.join(__dirname,'legal-copy.json');
  const seed=fs.existsSync(seedPath)?JSON.parse(fs.readFileSync(seedPath,'utf8')):{};
  const addPage=db.prepare('INSERT OR IGNORE INTO legal_pages(slug,draft_json,draft_version,updated_at) VALUES (?,?,1,?)');
  const addRevision=db.prepare('INSERT INTO legal_page_revisions(slug,version,content_json,action,created_at) VALUES (?,1,?,\'seed\',?)');
  db.transaction(()=>{
    for(const slug of SLUGS){
      const content=seed[slug]||Object.fromEntries(LANGS.map((l,i)=>[l,{title:TITLE[slug][i],body:''}]));
      const json=JSON.stringify(content), at=now();
      if(addPage.run(slug,json,at).changes) addRevision.run(slug,json,at);
    }
  })();
}
function mountLegal(app,{db,auth,adminOnly}){
  initLegal(db);
  const read=slug=>SLUGS.includes(slug)?db.prepare('SELECT * FROM legal_pages WHERE slug=?').get(slug):undefined;
  const rev=(slug,version)=>db.prepare('SELECT * FROM legal_page_revisions WHERE slug=? AND version=?').get(slug,version);
  const publicPage=slug=>{
    const p=read(slug);
    if(!p?.visible || p.published_version==null) return null;
    const r=rev(slug,p.published_version);
    return r&&{slug, version:r.version, updated_at:r.created_at, translations:JSON.parse(r.content_json)};
  };
  const listPublic=()=>SLUGS.map(publicPage).filter(Boolean);
  const adminPage=slug=>{
    const p=read(slug);
    return p&&{slug:p.slug,draft_version:p.draft_version,published_version:p.published_version,updated_at:p.updated_at,visible:!!p.visible,translations:JSON.parse(p.draft_json)};
  };
  const noStore=(_req,res,next)=>{res.set('Cache-Control','no-store');next()};
  function validateTranslations(values) {
    if(!values||typeof values!=='object'||Array.isArray(values))return null;
    const parsed={};
    for(const l of LANGS){
      const v=values[l];
      if(!v||typeof v.title!=='string'||typeof v.body!=='string'||v.title.length>200||v.body.length>60000)return null;
      parsed[l]={title:v.title.trim(),body:v.body.trim()};
    }
    return parsed;
  }
  const mutate=db.transaction((slug,action,base,translations,editor)=>{
    const p=read(slug);
    if(!p)return {status:404,error:'unknown_page'};
    if(!Number.isSafeInteger(base)||p.draft_version!==base)return {status:409,error:'stale_revision'};
    const content=action==='draft'?JSON.stringify(translations):p.draft_json;
    const seq=p.draft_version+1, at=now();
    db.prepare('INSERT INTO legal_page_revisions(slug,version,content_json,action,created_at,editor_user_id) VALUES(?,?,?,?,?,?)').run(slug,seq,content,action,at,editor);
    db.prepare('UPDATE legal_pages SET draft_json=?,draft_version=?,updated_at=?,published_version=?,visible=? WHERE slug=?')
      .run(content,seq,at,action==='publish'?seq:p.published_version,action==='publish'?1:action==='hide'?0:p.visible,slug);
    return {page:adminPage(slug)};
  });
  app.get('/api/legal/pages',noStore,(_req,res)=>res.json({
    languages:LANGS,
    pages:listPublic().map(p=>({slug:p.slug,version:p.version,updated_at:p.updated_at,titles:Object.fromEntries(LANGS.map(l=>[l,p.translations[l]?.title||'']))}))
  }));
  app.get('/api/legal/pages/:slug',noStore,(req,res)=>{
    const p=publicPage(req.params.slug);
    if(!p)return res.status(404).json({error:'not_published'});
    res.json(p);
  });
  app.get('/legal/:slug',noStore,(req,res)=>{
    const page=publicPage(req.params.slug);
    if(!page)return res.status(404).set('X-Robots-Tag','noindex').send('Not published');
    return require('./seo').renderLegal(req,res,page);
  });
  app.get('/api/legal/admin/pages',noStore,auth,adminOnly,(_req,res)=>res.json({languages:LANGS,pages:SLUGS.map(adminPage)}));
  // Import a private, separately supplied draft JSON after safe deployment.
  // Published snapshots are retained; all 7 imports are atomic and never make anything public.
  app.post('/api/legal/admin/import',noStore,auth,adminOnly,(req,res)=>{
    const pages=req.body?.pages;
    if(!pages||typeof pages!=='object'||Object.keys(pages).length!==SLUGS.length)
      return res.status(400).json({error:'invalid_import'});
    const inputs={};
    for(const slug of SLUGS){
      const entry=pages[slug],translations=validateTranslations(entry?.translations);
      if(!translations||!Number.isSafeInteger(entry.base_version)||LANGS.some(l=>!translations[l].title||!translations[l].body))
        return res.status(400).json({error:'invalid_import'});
      inputs[slug]={base:entry.base_version,translations};
    }
    const result=db.transaction(()=>{
      if(SLUGS.some(slug=>read(slug)?.draft_version!==inputs[slug].base))
        return {error:'stale_revision'};
      for(const slug of SLUGS){
        const input=inputs[slug];
        const saved=mutate(slug,'draft',input.base,input.translations,req.user.id);
        if(saved.error)throw Error(saved.error);
      }
      return {ok:true,pages:SLUGS.map(adminPage)};
    })();
    if(result.error)return res.status(409).json(result);
    res.json(result);
  });
  app.get('/api/legal/admin/pages/:slug/history',noStore,auth,adminOnly,(req,res)=>{
    const slug=req.params.slug;
    if(!read(slug))return res.status(404).json({error:'unknown_page'});
    res.json(db.prepare('SELECT version,action,created_at,editor_user_id FROM legal_page_revisions WHERE slug=? ORDER BY version DESC').all(slug));
  });
  app.get('/api/legal/admin/pages/:slug/history/:version',noStore,auth,adminOnly,(req,res)=>{
    const r=read(req.params.slug)&&rev(req.params.slug,Number(req.params.version));
    if(!r)return res.status(404).json({error:'unknown_revision'});
    res.json({version:r.version,action:r.action,created_at:r.created_at,translations:JSON.parse(r.content_json)});
  });
  app.put('/api/legal/admin/pages/:slug/draft',noStore,auth,adminOnly,(req,res)=>{
    const translations=validateTranslations(req.body?.translations);
    if(!translations)return res.status(400).json({error:'invalid_translations'});
    const r=mutate(req.params.slug,'draft',req.body.base_version,translations,req.user.id);
    if(r.error)return res.status(r.status).json({error:r.error});
    res.json(r.page);
  });
  app.post('/api/legal/admin/pages/:slug/visibility',noStore,auth,adminOnly,(req,res)=>{
    const {action,base_version,reviewed}=req.body||{};
    if(!['publish','hide'].includes(action))return res.status(400).json({error:'invalid_action'});
    const p=adminPage(req.params.slug);
    if(!p)return res.status(404).json({error:'unknown_page'});
    if(action==='publish'){
      if(reviewed!==true||LANGS.some(l=>!p.translations[l]?.title?.trim()||!p.translations[l]?.body?.trim()))
        return res.status(400).json({error:'translation_review_required'});
      if(['legal-notice','cancellation','privacy'].includes(p.slug)&&req.body.finalized!==true)
        return res.status(400).json({error:'confirm_final_conditions_first'});
      if(['legal-notice','cancellation'].includes(p.slug)){
        const initial=rev(p.slug,1);
        const initialText=initial?JSON.parse(initial.content_json):{};
        if(LANGS.some(l=>p.translations[l]?.body===initialText[l]?.body||
            /（(?:確認後|未確定)|確定後に記載|未確定|確定していません|to be confirmed|not (?:yet )?(?:been )?(?:finalized|determined)|have not (?:yet )?been (?:finalized|determined)|待确认|待确定|尚未确定|尚未最终确定/i.test(p.translations[l].body)))
          return res.status(400).json({error:'remove_unresolved_disclosures_first'});
      }
      // Contact form requires a published privacy notice; no collecting data before that.
      if(p.slug==='contact'&&!publicPage('privacy')) return res.status(409).json({error:'publish_privacy_first'});
    }
    if(action==='hide'&&p.slug==='privacy'&&publicPage('contact'))
      return res.status(409).json({error:'hide_contact_first'});
    const r=mutate(p.slug,action,base_version,null,req.user.id);
    if(r.error)return res.status(r.status).json({error:r.error});
    res.json(r.page);
  });
  // Keep existing registration available while either notice remains unpublished.
  // Only both visible pages enable agreement; never record consent for missing or unseen drafts.
  function registrationAgreement() {
    const t=publicPage('terms'),p=publicPage('privacy');
    return {required:!!(t&&p),available:!!(t&&p),terms:t?.version??null,privacy:p?.version??null};
  }
  function validateRegistration(body){
    const state=registrationAgreement();
    if(!state.required)return null;
    if(!state.available||body?.legal_consent!==true||body?.terms_version!==state.terms||body?.privacy_version!==state.privacy||!validLang(body?.language))
      return 'legal_consent_required_or_changed';
    return null;
  }
  function addConsent(user,slug,version,language){
    db.prepare('INSERT OR IGNORE INTO legal_consents(user_id,slug,version,language,accepted_at,role_at_acceptance) VALUES(?,?,?,?,?,?)')
      .run(user.id,slug,version,language,now(),user.role);
  }
  function registerConsents(user,body){
    const state=registrationAgreement();
    if(!state.required)return;
    addConsent(user,'terms',state.terms,body.language);
    addConsent(user,'privacy',state.privacy,body.language);
  }
  app.get('/api/legal/registration-agreement',noStore,(_req,res)=>res.json(registrationAgreement()));
  app.get('/api/legal/partner-agreement',noStore,auth,(req,res)=>{
    if(!['store','cast'].includes(req.user.role))return res.status(403).json({error:'forbidden'});
    const p=publicPage('partner-terms');
    const row=p&&db.prepare('SELECT accepted_at FROM legal_consents WHERE user_id=? AND slug=? AND version=?').get(req.user.id,p.slug,p.version);
    res.json({version:p?.version??null,accepted_at:row?.accepted_at??null});
  });
  app.post('/api/legal/partner-agreement',noStore,auth,(req,res)=>{
    if(!['store','cast'].includes(req.user.role))return res.status(403).json({error:'forbidden'});
    const p=publicPage('partner-terms');
    if(!p||req.body?.accepted!==true||req.body?.version!==p.version||!validLang(req.body?.language))
      return res.status(409).json({error:'legal_consent_required_or_changed'});
    addConsent(req.user,p.slug,p.version,req.body.language);
    res.json({ok:true,version:p.version});
  });
  app.get('/api/legal/admin/contacts',noStore,auth,adminOnly,(_req,res)=>{
    res.json(db.prepare('SELECT * FROM legal_contact_messages ORDER BY id DESC LIMIT 500').all());
  });
  app.put('/api/legal/admin/contacts/:id/status',noStore,auth,adminOnly,(req,res)=>{
    const id=Number(req.params.id),status=req.body?.status;
    if(!Number.isSafeInteger(id)||!['new','handled'].includes(status))return res.status(400).json({error:'invalid'});
    const r=db.prepare('UPDATE legal_contact_messages SET status=? WHERE id=?').run(status,id);
    if(!r.changes)return res.status(404).json({error:'not_found'});
    res.json({ok:true});
  });
  // Limit anonymous form abuse; no raw IP stored in the database; map bounded and expiring.
  const limits=new Map(), interval=10*60*1000;
  function rateLimit(req,res,next){
    const key=req.ip,ts=Date.now();
    for(const [k,v] of limits)if(ts-v.since>interval)limits.delete(k);
    const value=limits.get(key)||{since:ts,count:0};
    if(value.count>=8||(!limits.has(key)&&limits.size>=10000))return res.status(429).json({error:'rate_limited'});
    value.count++;limits.set(key,value);next();
  }
  const emailPattern=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
  function str(v,max,min=0){if(typeof v!=='string')return null;v=v.trim();return v.length>=min&&v.length<=max&&!v.includes('\u0000')?v:null;}
  // Store only in the admin-protected inbox (no automated mail or external sharing).
  app.post('/api/legal/contact',noStore,rateLimit,(req,res)=>{
    const p=publicPage('privacy');
    if(!p||!publicPage('contact'))return res.status(404).json({error:'not_published'});
    if(!req.is('application/json'))return res.status(415).json({error:'invalid'});
    const b=req.body||{};
    if(b.privacy_consent!==true||b.privacy_version!==p.version||!validLang(b.language))return res.status(409).json({error:'legal_consent_required_or_changed'});
    if(b.website)return res.status(400).json({error:'invalid'});
    const name=str(b.name,100,1), email=str(b.email,254,3), phone=str(b.phone||'',50), body=str(b.body,5000,1);
    if(!name||!email||!emailPattern.test(email)||phone===null||!body||!CONTACT_TYPES.includes(b.category))
      return res.status(400).json({error:'invalid'});
    db.prepare('INSERT INTO legal_contact_messages(name,email,phone,category,body,language,privacy_version,accepted_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(name,email,phone,b.category,body,b.language,p.version,now());
    res.json({ok:true});
  });
  return {registrationAgreement,validateRegistration,registerConsents};
}
module.exports={mountLegal,initLegal,SLUGS,LANGS};
