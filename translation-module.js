'use strict';
// Additive translation workflow. Only catalog/review text fields below may be translated.
// Korean draft text is NEVER returned by the normal public APIs or sent to a third party.
const crypto = require('crypto');
const LOCALE = 'ko';
// Fingerprint of the exact 56-field Korean catalog approved for this release.
// No catalog/private translation text is packaged in the release code.
const APPROVED_CATALOG_DIGEST='3909fe7f2703068a3199211a5cbc721065345aae3d943992ba406c27bf29c962';
const APPROVED_CATALOG_COUNT=56;
const CATALOG_KEYS=['entity_type','entity_id','field','locale','source_fingerprint','translated_text'];
function publicEnabled(db) {
  try {return db.prepare('SELECT public_enabled FROM korean_release WHERE id=1').get()?.public_enabled===1;} catch{return false;}
}
function catalogDigest(items) {
  const rows=items.map(x=>CATALOG_KEYS.map(k=>x[k]));
  rows.sort((a,b)=>a[0].localeCompare(b[0])||a[1]-b[1]||a[2].localeCompare(b[2])||a[3].localeCompare(b[3]));
  return crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
const TYPES = {
  area: {table:'areas', fields:{name:['name_ja','name_en','name_zh']}, required:['name']},
  store: {table:'stores', fields:{name:['name_ja','name_en','name_zh'], desc:['desc_ja','desc_en','desc_zh']}, required:['name','desc']},
  cast: {table:'casts', fields:{name:['display_name','name'], profile:['profile_ja','profile_en','profile_zh'], recommend:['recommend_ja','recommend_en','recommend_zh']}, required:['name','profile']},
  event: {table:'events', fields:{title:['title_ja','title_en','title_zh'], desc:['desc_ja','desc_en','desc_zh']}, required:['title','desc']},
  blog: {table:'blogs', fields:{title:['title_ja','title_en','title_zh'], body:['body_ja','body_en','body_zh']}, required:['title','body']},
  review: {table:'reviews', fields:{title:['title'], body:['body']}, required:['body']}
};
function normalize(type) {
  const t = String(type || '');
  return Object.hasOwn(TYPES,t) ? t : Object.hasOwn(TYPES,t.replace(/s$/,'')) ? t.replace(/s$/,'') : null;
}
function previewEnabled() { return process.env.TNG_KO_PREVIEW === '1' && process.env.NODE_ENV !== 'production'; }
function initTranslations(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS content_translations (
    entity_type TEXT NOT NULL CHECK(entity_type IN ('area','store','cast','event','blog','review')),
    entity_id INTEGER NOT NULL CHECK(entity_id>0), field TEXT NOT NULL,
    locale TEXT NOT NULL CHECK(length(locale) BETWEEN 2 AND 12), translated_text TEXT NOT NULL CHECK(length(translated_text)>0),
    source_fingerprint TEXT NOT NULL, review_status TEXT NOT NULL CHECK(review_status IN ('draft','reviewed')),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewed_at TEXT,
    updated_by INTEGER, reviewed_by INTEGER,
    PRIMARY KEY(entity_type,entity_id,field,locale)
  );
  CREATE INDEX IF NOT EXISTS idx_content_translations_review ON content_translations(locale,review_status,entity_type,entity_id);
  CREATE TABLE IF NOT EXISTS korean_release (
    id INTEGER PRIMARY KEY CHECK(id=1),
    public_enabled INTEGER NOT NULL DEFAULT 0 CHECK(public_enabled IN(0,1)),
    catalog_digest TEXT, imported_at TEXT, imported_by INTEGER,
    enabled_at TEXT, enabled_by INTEGER
  );
  INSERT OR IGNORE INTO korean_release(id,public_enabled) VALUES(1,0);
  CREATE TABLE IF NOT EXISTS korean_release_catalog (
    entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL, field TEXT NOT NULL, locale TEXT NOT NULL CHECK(locale='ko'), source_fingerprint TEXT NOT NULL, text_hash TEXT NOT NULL,
    PRIMARY KEY(entity_type,entity_id,field,locale)
  );`);
}
function findEntity(db,type,id) {
  type=normalize(type); if (!type) return null;
  const num = Number(id);
  if (type==='blog' && typeof id==='string' && !/^\d+$/.test(id)) {
    if (id.length>200) return null;
    return db.prepare('SELECT * FROM blogs WHERE slug=?').get(id) || null;
  }
  if (!Number.isSafeInteger(num)||num<1) return null;
  return db.prepare('SELECT * FROM '+TYPES[type].table+' WHERE id=?').get(num)||null;
}
function isPublic(db,type,row) {
  if (!row) return false;
  if (type==='review' ? row.status!=='approved' : row.status!=='published') return false;
  if (['cast','event','review'].includes(type)) {
    if (!db.prepare("SELECT id FROM stores WHERE id=? AND status='published'").get(row.store_id)) return false;
    if (type==='review'&&row.cast_id!=null && !db.prepare("SELECT id FROM casts WHERE id=? AND store_id=? AND status='published'").get(row.cast_id,row.store_id)) return false;
  }
  return true;
}
function getSource(type,row,field) {
  const keys = TYPES[type]?.fields[field];
  if (!keys||!row) return null;
  const key = keys.find(k=>typeof row[k]==='string'&&row[k].trim().length>0);
  if (!key) return null;
  const source_language = type==='review' ? row.language||'ja' : /_(ja|en|zh)$/.exec(key)?.[1] || 'original';
  const text = row[key];
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify([type,row.id,field,LOCALE,key,source_language,text])).digest('hex');
  return {source_text:text,source_language,source_fingerprint:fingerprint};
}
function translationsFor(db,type,row,{preview=false,released=false}={}) {
  type=normalize(type);
  if(!type||!row||!isPublic(db,type,row)) return {values:{},fields:{},ready:false,preview:false};
  const spec=TYPES[type];
  const records=db.prepare("SELECT field,translated_text,source_fingerprint,review_status FROM content_translations WHERE entity_type=? AND entity_id=? AND locale=?").all(type,row.id,LOCALE);
  const byField=new Map(records.map(x=>[x.field,x]));
  const manifest=released?new Map(db.prepare('SELECT field,source_fingerprint,text_hash FROM korean_release_catalog WHERE entity_type=? AND entity_id=? AND locale=?').all(type,row.id,LOCALE).map(x=>[x.field,x])):null;
  const values={},fields={};
  let includedDraft=false;
  for (const field of Object.keys(spec.fields)) {
    const source=getSource(type,row,field), r=byField.get(field);
    if (!source) { fields[field]='not_applicable'; continue; }
    if (!released&&type==='review'&&source.source_language===LOCALE) {
      values[field+'_ko']=source.source_text; fields[field]='reviewed'; continue;
    }
    if (!r||r.source_fingerprint!==source.source_fingerprint) {
      fields[field]='untranslated'; continue;
    }
    if(released){
      const approved=manifest.get(field);
      if(!approved||approved.source_fingerprint!==source.source_fingerprint||approved.text_hash!==crypto.createHash('sha256').update(r.translated_text).digest('hex')){
        fields[field]='untranslated';continue;
      }
    }
    if (r.review_status==='reviewed') {
      values[field+'_ko']=r.translated_text; fields[field]='reviewed';
    } else if (!released&&preview&&previewEnabled()) {
      values[field+'_ko']=r.translated_text; fields[field]='draft'; includedDraft=true;
    } else fields[field]='untranslated';
  }
  // No "complete" detail-page label just for a translated brand; substantive text required.
  const ready=spec.required.every(f=>fields[f]==='reviewed') &&
      Object.values(fields).every(s=>s==='reviewed'||s==='not_applicable');
  return {values,fields,ready,preview:includedDraft};
}
function isKoreanReady(db,type,id) {
  type=normalize(type);
  if (!type) return false;
  const row=findEntity(db,type,id);
  return !!row && translationsFor(db,type,row,{released:publicEnabled(db)}).ready;
}
function decorate(db,type,row,{preview=previewEnabled(),released=publicEnabled(db)&&!preview}={}) {
  if(!row) return row;
  type=normalize(type);
  if(!type)return row;
  // Some list APIs intentionally project only a subset of source columns, so resolve
  // authoritative source by id to prevent stale/incorrect fingerprint calculations.
  const base=findEntity(db,type,row.id);
  const t=translationsFor(db,type,base,{preview,released});
  const out={...row,...t.values,_ko_fields:t.fields,_ko_ready:t.ready,_ko_preview:t.preview};
  if (base?.store_id!=null && ['cast','event','review'].includes(type)) {
    const s=translationsFor(db,'store',findEntity(db,'store',base.store_id),{preview,released});
    if(s.values.name_ko)out.store_name_ko=s.values.name_ko;
    out._ko_fields={...out._ko_fields,store_name:s.fields.name||'untranslated'};
  }
  return out;
}
function inspect(db,type,row) {
  const r=db.prepare('SELECT * FROM content_translations WHERE entity_type=? AND entity_id=? AND locale=?').all(type,row.id,LOCALE);
  const byField=new Map(r.map(x=>[x.field,x]));
  return Object.entries(TYPES[type].fields).map(([field])=>{
    const source=getSource(type,row,field),saved=byField.get(field);
    return {field,...source,translated_text:saved?.translated_text||'',review_status:!source?'not_applicable':!saved?'untranslated':saved.source_fingerprint!==source.source_fingerprint?'stale':saved.review_status,reviewed_at:saved?.reviewed_at||null};
  });
}
function validateTarget(db,type,id,field) {
  const row=findEntity(db,type,id);
  if(!row||!Object.hasOwn(TYPES[type].fields,field))return null;
  if(type==='review'&&!isPublic(db,type,row))return null;
  const source=getSource(type,row,field);
  return source ? {row,source} : null;
}
function saveDraft(db,type,id,field,translated,expected,actor) {
  type=normalize(type);
  if(!type||typeof translated!=='string'||!translated.trim()||translated.length>30000)return {status:400,error:'invalid_translation'};
  const target=validateTarget(db,type,id,field);
  if(!target)return {status:404,error:'source_not_found'};
  if(typeof expected!=='string'||expected!==target.source.source_fingerprint)return {status:409,error:'source_changed'};
  db.prepare(`INSERT INTO content_translations(entity_type,entity_id,field,locale,translated_text,source_fingerprint,review_status,updated_by)
    VALUES(?,?,?,?,?,?,'draft',?) ON CONFLICT(entity_type,entity_id,field,locale) DO UPDATE SET
    translated_text=excluded.translated_text,source_fingerprint=excluded.source_fingerprint,
    review_status='draft',updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP,reviewed_at=NULL,reviewed_by=NULL`)
    .run(type,target.row.id,field,LOCALE,translated.trim(),expected,actor??null);
  return {status:200,ok:true};
}
function approveDraft(db,type,id,field,expected,exactText,actor) {
  type=normalize(type); if(!type)return {status:400,error:'invalid_entity'};
  const target=validateTarget(db,type,id,field);
  if(!target)return {status:404,error:'source_not_found'};
  if(expected!==target.source.source_fingerprint)return {status:409,error:'source_changed'};
  const r=db.prepare("UPDATE content_translations SET review_status='reviewed',reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE entity_type=? AND entity_id=? AND field=? AND locale=? AND source_fingerprint=? AND translated_text=? AND review_status='draft'")
    .run(actor,type,target.row.id,field,LOCALE,expected,exactText);
  return r.changes===1?{status:200,ok:true}:{status:409,error:'draft_changed_or_missing'};
}

function approvedCatalogStatus(db) {
  const release=db.prepare('SELECT public_enabled,catalog_digest,imported_at,enabled_at FROM korean_release WHERE id=1').get();
  const rows=db.prepare(`SELECT m.entity_type,m.entity_id,m.field,m.locale,m.source_fingerprint approved_source,m.text_hash,t.translated_text,t.source_fingerprint,t.review_status
    FROM korean_release_catalog m LEFT JOIN content_translations t
      ON m.entity_type=t.entity_type AND m.entity_id=t.entity_id AND m.field=t.field AND m.locale=t.locale`).all();
  const valid=rows.filter(r=>{
    const row=findEntity(db,r.entity_type,r.entity_id);
    const source=getSource(r.entity_type,row,r.field);
    return isPublic(db,r.entity_type,row)&&r.review_status==='reviewed'&&typeof r.translated_text==='string'&&source?.source_fingerprint===r.source_fingerprint&&r.approved_source===r.source_fingerprint&&r.text_hash===crypto.createHash('sha256').update(r.translated_text).digest('hex');
  });
  const digest=rows.length===APPROVED_CATALOG_COUNT&&valid.length===rows.length?catalogDigest(valid):null;
  return {public_enabled:release.public_enabled===1,imported_at:release.imported_at,enabled_at:release.enabled_at,
    expected_count:APPROVED_CATALOG_COUNT,imported_count:rows.length,current_reviewed_count:valid.length,
    stale_or_missing_count:rows.length-valid.length,approved_bundle_verified:release.catalog_digest===APPROVED_CATALOG_DIGEST&&digest===APPROVED_CATALOG_DIGEST};
}
function importApprovedCatalog(db,body,actor) {
  if(!body||body.review_confirmed!==true||!Array.isArray(body.items)||body.items.length!==APPROVED_CATALOG_COUNT||Object.keys(body).some(k=>!['review_confirmed','items'].includes(k)))return {status:400,error:'approved_catalog_required'};
  const {items}=body, seen=new Set();
  for(const x of items){
    if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==CATALOG_KEYS.length||!CATALOG_KEYS.every(k=>Object.hasOwn(x,k))
      ||!['area','store','cast'].includes(x.entity_type)||!Number.isSafeInteger(x.entity_id)||x.entity_id<1||x.locale!==LOCALE
      ||!Object.hasOwn(TYPES[x.entity_type].fields,x.field)||typeof x.translated_text!=='string'||!x.translated_text.trim()
      ||x.translated_text!==x.translated_text.trim()||x.translated_text.length>30000||typeof x.source_fingerprint!=='string'||! /^[a-f0-9]{64}$/.test(x.source_fingerprint))return {status:400,error:'invalid_catalog_item'};
    const key=JSON.stringify([x.entity_type,x.entity_id,x.field,x.locale]);
    if(seen.has(key))return {status:400,error:'duplicate_catalog_item'};seen.add(key);
  }
  if(catalogDigest(items)!==APPROVED_CATALOG_DIGEST)return {status:409,error:'approved_catalog_digest_mismatch'};
  return db.transaction(()=>{
    if(publicEnabled(db))return {status:409,error:'disable_release_first'};
    // Validate ALL source fields before any mutation. A source change aborts the full batch.
    for(const x of items){
      const row=findEntity(db,x.entity_type,x.entity_id), source=getSource(x.entity_type,row,x.field);
      if(!isPublic(db,x.entity_type,row)||source?.source_fingerprint!==x.source_fingerprint)
        return {status:409,error:'source_changed',entity_type:x.entity_type,entity_id:x.entity_id,field:x.field};
    }
    const upsert=db.prepare(`INSERT INTO content_translations(entity_type,entity_id,field,locale,translated_text,source_fingerprint,review_status,updated_by,reviewed_by,reviewed_at)
      VALUES(?,?,?,?,?,?,'reviewed',?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(entity_type,entity_id,field,locale) DO UPDATE SET translated_text=excluded.translated_text,source_fingerprint=excluded.source_fingerprint,
      review_status='reviewed',updated_by=excluded.updated_by,reviewed_by=excluded.reviewed_by,updated_at=CURRENT_TIMESTAMP,reviewed_at=CURRENT_TIMESTAMP`);
    const add=db.prepare('INSERT INTO korean_release_catalog VALUES(?,?,?,?,?,?)');
    db.prepare('DELETE FROM korean_release_catalog').run();
    for(const x of items){
      upsert.run(x.entity_type,x.entity_id,x.field,x.locale,x.translated_text,x.source_fingerprint,actor,actor);
      add.run(x.entity_type,x.entity_id,x.field,x.locale,x.source_fingerprint,crypto.createHash('sha256').update(x.translated_text).digest('hex'));
    }
    db.prepare('UPDATE korean_release SET catalog_digest=?,imported_at=CURRENT_TIMESTAMP,imported_by=? WHERE id=1').run(APPROVED_CATALOG_DIGEST,actor);
    return {status:200,ok:true,...approvedCatalogStatus(db)};
  })();
}
function setPublicRelease(db,body,actor){
  if(!body||typeof body.enabled!=='boolean'||body.confirmed!==true||Object.keys(body).some(k=>!['enabled','confirmed'].includes(k)))return {status:400,error:'explicit_release_confirmation_required'};
  return db.transaction(()=>{
    if(body.enabled&&!approvedCatalogStatus(db).approved_bundle_verified)return {status:409,error:'approved_catalog_not_current'};
    db.prepare('UPDATE korean_release SET public_enabled=?,enabled_at=CURRENT_TIMESTAMP,enabled_by=? WHERE id=1').run(body.enabled?1:0,actor);
    return {status:200,ok:true,...approvedCatalogStatus(db)};
  })();
}

function mountTranslations(app,{db,auth,adminOnly}) {
  initTranslations(db);
  const noStore=(_req,res,next)=>{res.set('Cache-Control','no-store').set('X-Robots-Tag','noindex, nofollow');next();};
  app.get('/api/translations/admin/release/status',noStore,auth,adminOnly,(_req,res)=>res.json(approvedCatalogStatus(db)));
  app.post('/api/translations/admin/release/import',noStore,auth,adminOnly,(req,res)=>{
    const {status,...body}=importApprovedCatalog(db,req.body,req.user.id);res.status(status).json(body);
  });
  app.post('/api/translations/admin/release/enable',noStore,auth,adminOnly,(req,res)=>{
    const {status,...body}=setPublicRelease(db,req.body,req.user.id);res.status(status).json(body);
  });
  app.get('/api/translations/admin/:type',noStore,auth,adminOnly,(req,res)=>{
    const type=normalize(req.params.type); if(!type)return res.status(400).json({error:'invalid_entity'});
    const rows=db.prepare('SELECT * FROM '+TYPES[type].table+' ORDER BY id').all()
      .filter(r=>type!=='review'||isPublic(db,type,r));
    res.json({locale:LOCALE,type,items:rows.map(row=>({
      id:row.id,label:getSource(type,row,'name')?.source_text||getSource(type,row,'title')?.source_text||('ID '+row.id),
      status:row.status,ready:translationsFor(db,type,row).ready
    }))});
  });
  app.get('/api/translations/admin/:type/:id',noStore,auth,adminOnly,(req,res)=>{
    const type=normalize(req.params.type),row=findEntity(db,type,req.params.id);
    if(!type||!row||(type==='review'&&!isPublic(db,type,row)))return res.status(404).json({error:'source_not_found'});
    res.json({locale:LOCALE,type,id:row.id,status:row.status,fields:inspect(db,type,row)});
  });
  app.put('/api/translations/admin/:type/:id/:field',noStore,auth,adminOnly,(req,res)=>{
    const b=req.body||{};
    const {status,...body}=db.transaction(()=>saveDraft(db,req.params.type,req.params.id,req.params.field,b.translated_text,b.source_fingerprint,req.user.id))();
    res.status(status).json(body);
  });
  app.post('/api/translations/admin/:type/:id/:field/review',noStore,auth,adminOnly,(req,res)=>{
    const b=req.body||{};
    if(b.review_confirmed!==true||typeof b.translated_text!=='string')return res.status(400).json({error:'review_confirmation_required'});
    const {status,...body}=db.transaction(()=>approveDraft(db,req.params.type,req.params.id,req.params.field,b.source_fingerprint,b.translated_text,req.user.id))();
    res.status(status).json(body);
  });
}
module.exports={initTranslations,mountTranslations,previewEnabled,publicEnabled,approvedCatalogStatus,importApprovedCatalog,setPublicRelease,catalogDigest,findEntity,getSource,translationsFor,isKoreanReady,decorate,saveDraft};
