'use strict';
// Read-only discovery of public, stable URLs. Never derive URLs from Host or
// arbitrary query strings, and never enumerate visitors or private records.
const fs = require('fs');
const path = require('path');
const BASE = 'https://tngtokyo.jp';
// Only approved, existing locales are indexable. Korean is a local preview in
// Phase 1; promotion requires a separate reviewed release (incl. legal + consent).
const LANGUAGES = [['en','en'],['ja','ja'],['zh','zh-Hans']];
const translations=require('./translation-module');
const koreanPreview = translations.previewEnabled;
const koreanPublic=db=>translations.publicEnabled(db);
const ALL_LANGUAGES=[...LANGUAGES,['ko','ko']];
const KO_GUIDES=new Set(['best-clubs-roppongi.html','how-to-enjoy-japanese-clubs.html','roppongi-vip-private-rooms.html','tokyo-nightlife-beginners-guide.html']);
const legalKo=(db,slug)=>koreanPublic(db)?require('./legal').getReleasedKoreanLegal(db,slug):null;
const catalogKo=(db,type,id)=>koreanPublic(db)&&translations.isKoreanReady(db,type,id);
const KO_TITLES = {store:'도쿄 나이트라이프 매장',cast:'캐스트 프로필',event:'이벤트',blog:'도쿄 나이트라이프 가이드'};
const KO_DESCRIPTIONS = {home:'도쿄의 나이트라이프 매장과 캐스트, 이벤트를 살펴보고 TNG에 방문을 상담할 수 있습니다.',store:'매장 정보와 공개된 이용 요금, 위치를 확인하고 TNG에 상담하세요.',cast:'공개된 캐스트 프로필과 소속 매장 정보를 확인하세요.',event:'도쿄 나이트라이프 이벤트 정보를 확인하세요.',blog:'도쿄 나이트라이프에 관한 이용 안내입니다.'};
const GUIDE_DIR = path.join(__dirname,'public','guides');
const PUBLIC = path.join(__dirname,'public');
const escape = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validId = x => typeof x === 'string' && /^[1-9]\d*$/.test(x) && Number.isSafeInteger(Number(x));
const validSlug = x => typeof x === 'string' && /^[a-z0-9][a-z0-9-]{0,159}$/.test(x);
const validLanguage = l => LANGUAGES.some(([lang])=>lang===l);
const detailSql = {
  // Mirror the public listing's visibility rules (a published parent is required).
  store:"SELECT id,name_ja,name_en,name_zh FROM stores WHERE status='published'",
  cast:"SELECT c.id,c.display_name,c.name FROM casts c JOIN stores s ON s.id=c.store_id WHERE c.status='published' AND s.status='published'",
  event:"SELECT e.id,e.title_ja,e.title_en,e.title_zh FROM events e JOIN stores s ON s.id=e.store_id WHERE e.status='published' AND s.status='published'",
  blog:"SELECT slug,title_ja,title_en,title_zh FROM blogs WHERE status='published'"
};
function listGuides(db) {
  const groups = new Map();
  for(const [lang] of (koreanPublic(db)?ALL_LANGUAGES:LANGUAGES)) {
    for(const file of fs.readdirSync(path.join(GUIDE_DIR, lang)).sort()){
      if(!file.endsWith('.html') || !validSlug(file.slice(0,-5)) || (lang==='ko'&&!KO_GUIDES.has(file)))continue;
      const slug=file.slice(0,-5), group=groups.get(slug)||{};
      group[lang]=BASE+'/guides/'+lang+'/'+file;
      groups.set(slug, group);
    }
  }
  return groups;
}
function urlsFor(type,id,ko=false){
  return Object.fromEntries((ko?ALL_LANGUAGES:LANGUAGES).map(([lang])=>{
    const target = type==='home' ? (lang==='en'?'':'?lang='+lang)
      : type==='legal' ? 'legal/'+encodeURIComponent(id)+'?lang='+lang
      : '?'+type+'='+encodeURIComponent(id)+'&lang='+lang;
    return [lang, BASE+'/'+target];
  }));
}
function publishedLegal(db){
  const allowed = require('./legal').SLUGS;
  return db.prepare("SELECT p.slug FROM legal_pages p JOIN legal_page_revisions r ON r.slug=p.slug AND r.version=p.published_version WHERE p.visible=1 AND p.published_version IS NOT NULL ORDER BY p.slug")
    .all().filter(({slug})=>allowed.includes(slug));
}
function collectGroups(db){
  const guides = listGuides(db), groups=[urlsFor('home',null,koreanPublic(db))];
  for(const t of ['store','cast','event','blog']){
    for(const row of db.prepare(detailSql[t]+' ORDER BY '+({store:'id',cast:'c.id',event:'e.id',blog:'slug'}[t])).all()){
      if(t==='blog'){
        // A static guide with the same slug is already represented by its
        // three preferred article URLs. Avoid indexing its alternate SPA copy.
        if(!validSlug(row.slug)||guides.has(row.slug))continue;
        groups.push(urlsFor(t,row.slug,catalogKo(db,t,row.slug)));
      } else if(validId(String(row.id)))groups.push(urlsFor(t,row.id,catalogKo(db,t,row.id)));
    }
  }
  for(const urls of guides.values())groups.push(urls);
  for(const {slug} of publishedLegal(db))groups.push(urlsFor('legal',slug,!!legalKo(db,slug)));
  return groups;
}
function linksFor(urls){
  const a=ALL_LANGUAGES.filter(([lang])=>urls[lang]).map(([lang,code])=>[code,urls[lang]]);
  if(urls.en)a.push(['x-default',urls.en]);
  return a;
}
function sitemapXml(groups){
  const entries=[];
  for(const urls of groups) for(const [lang] of ALL_LANGUAGES){
    if(!urls[lang])continue;
    entries.push('<url><loc>'+escape(urls[lang])+'</loc>'+
      linksFor(urls).map(([code,url])=>'<xhtml:link rel="alternate" hreflang="'+code+'" href="'+escape(url)+'"/>').join('')+
      '</url>');
  }
  // This catalog is small (currently ~1,000 URLs). Refuse a malformed
  // oversize response instead of silently omitting records if it grows.
  if(entries.length>50000)throw Error('Sitemap exceeds 50,000 URLs; configure an index with shards.');
  const xml='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'+entries.join('\n')+'\n</urlset>';
  if(Buffer.byteLength(xml)>50*1024*1024)throw Error('Sitemap exceeds 50 MiB.');
  return xml;
}
const local = (row, key, lang) => row[key+'_'+lang] || row[key+'_en'] || row[key+'_ja'] || '';
const BRAND = 'Tokyo Nightlife Guide';
function htmlWithSeo(html,{lang,urls,title,description,ogUrl,noindex=false}){
  if(lang)html=html.replace(/(<html\b[^>]*\blang=")[^"]+(")/i,(_,a,b)=>a+lang+b);
  if(title)html=html.replace(/<title>[^<]*<\/title>/i,()=>'<title>'+escape(title)+'</title>');
  if(description){
    const meta='<meta name="description" content="'+escape(description)+'">';
    html=/<meta\s+name="description"[^>]*>/i.test(html)?html.replace(/<meta\s+name="description"[^>]*>/i,()=>meta):html.replace(/<\/head>/i,()=>meta+'\n</head>');
  }
  // Korean preview metadata helps review; the noindex header prevents indexing.
  if(lang==='ko'&&title&&description){
    const og='<meta property="og:locale" content="ko_KR">\n<meta property="og:title" content="'+escape(title)+'">\n<meta property="og:description" content="'+escape(description)+'">\n'+
      (ogUrl?'<meta property="og:url" content="'+escape(ogUrl)+'">\n':'');
    html=html.replace(/<\/head>/i,()=>og+'</head>');
  }
  const tags=noindex?'<meta name="robots" content="noindex">'+(lang==='ko'&&ogUrl?'\n<link rel="canonical" href="'+escape(ogUrl)+'">':'')
    : '<link rel="canonical" href="'+escape(urls[lang])+'">\n'+
      linksFor(urls).map(([code,url])=>'<link rel="alternate" hreflang="'+code+'" href="'+escape(url)+'">').join('\n');
  return html.replace(/<\/head>/i,()=>tags+'\n</head>');
}
function requestedQuery(req,allowed,unique=true){
  // Parse the request's query alone, not an absolute URL supplied by a client.
  const q=new URLSearchParams(req.originalUrl.split('?').slice(1).join('?'));
  return {q,safe:[...q.keys()].every(k=>allowed.includes(k) && (!unique || q.getAll(k).length===1))};
}
function homeMetadata(db,req){
  const types=Object.keys(detailSql);
  const {q,safe}=requestedQuery(req,['lang',...types]);
  const requestedLang=q.get('lang');
  const isKo=requestedLang==='ko';
  if(isKo&&!koreanPreview()&&!koreanPublic(db))return {lang:'en',noindex:true,status:404};
  const lang=isKo?'ko':validLanguage(requestedLang)?requestedLang:'en';
  const keys=types.filter(k=>q.has(k));
  if(!safe||keys.length>1|| (requestedLang!==null&&!validLanguage(requestedLang)&&!isKo))return {lang,noindex:true,status:200};
  if(!keys.length)return isKo?{lang,noindex:!koreanPublic(db),urls:urlsFor('home',null,koreanPublic(db)),status:200,title:'도쿄 나이트라이프 가이드 | '+BRAND,description:KO_DESCRIPTIONS.home,ogUrl:BASE+'/?lang=ko'}:{lang,urls:urlsFor('home',null,koreanPublic(db)),status:200};
  const type=keys[0],id=q.get(type);
  // Existing frontend-only RIO survey has a synthetic negative ID. It is
  // reachable within the UI, but isn't a database-backed public event.
  if(type==='event'&&id==='-911')return {lang,noindex:true,status:200};
  if(type==='blog'?!validSlug(id):!validId(id))return {lang,noindex:true,status:404};
  const key={store:'id',cast:'c.id',event:'e.id',blog:'slug'}[type];
  const row=db.prepare(detailSql[type]+' AND '+key+'=?').get(type==='blog'?id:Number(id));
  if(!row)return {lang,noindex:true,status:404};
  const guides=type==='blog'?listGuides(db).get(id):null;
  const ready=catalogKo(db,type,id);
  if(isKo){
    // Preserve the original verified name. Do not invent a Korean rendering
    // of venue/cast names. A translated title may be supplied by the
    // translation module in the later approved publication revision.
    const original=type==='store'?local(row,'name','ja'):type==='cast'?(row.display_name||row.name):local(row,'title','ja');
    const record=translations.findEntity(db,type,id), localized=translations.translationsFor(db,type,record,{preview:!koreanPublic(db)&&koreanPreview(),released:koreanPublic(db)}).values;
    const localizedName=(type==='store'||type==='cast'?localized.name_ko:localized.title_ko)||original;
    const localizedDesc=(type==='store'||type==='event'?localized.desc_ko:type==='cast'?localized.profile_ko:'')||KO_DESCRIPTIONS[type];
    const heading=(localizedName?localizedName+' | ':'')+KO_TITLES[type]+' | '+BRAND;
    return {lang,noindex:!ready||!!guides,urls:urlsFor(type,id,ready),status:200,title:heading,description:String(localizedDesc).replace(/\s+/g,' ').trim().slice(0,170),ogUrl:guides?.ko||BASE+'/?'+type+'='+encodeURIComponent(id)+'&lang=ko'};
  }
  const name=type==='store'?local(row,'name',lang):type==='cast'?(row.display_name||row.name):local(row,'title',lang);
  return {lang,urls:(guides&&guides[lang])?guides:urlsFor(type,id,ready),title:name?name+' | '+BRAND:BRAND,status:200};
}
function mountSeo(app,{db}){
  // Sitemap is generated from the current database on every request.
  app.get('/sitemap.xml',(req,res)=>{
    res.type('application/xml').set('Cache-Control','no-store').send(sitemapXml(collectGroups(db)));
  });
  app.get(['/','/index.html'],(req,res)=>{
    const meta=homeMetadata(db,req);
    if(meta.noindex)res.set('X-Robots-Tag','noindex');
    res.status(meta.status).type('html').set('Cache-Control','no-store').send(htmlWithSeo(fs.readFileSync(path.join(PUBLIC,'index.html'),'utf8'),meta));
  });
  // /legal.html is only a shell; /legal/:slug is the indexable public route.
  // Keep crawlers able to fetch the public API data needed to render SPA
  // pages, while preventing API responses and private shells from indexing.
  // Draft Korean guides are available only in explicitly enabled, non-production
  // preview. Static middleware must never accidentally expose them in production.
  app.use((req,res,next)=>{
    // Express static decodes encoded paths. Apply the same canonicalization
    // before letting it serve a draft (e.g. /guides/%6bo/...).
    let decoded;
    try{decoded=path.posix.normalize(decodeURIComponent(req.path)).toLowerCase();}catch{return res.status(400).send('Bad path');}
    const guide=/^\/guides\/(ja|en|zh|ko)\/([a-z0-9][a-z0-9-]*\.html)$/.exec(decoded);
    if(decoded==='/guides/ko'||decoded.startsWith('/guides/ko/')){
      res.set('Cache-Control','no-store');
      if(!guide||!KO_GUIDES.has(guide[2])||(!koreanPreview()&&!koreanPublic(db)))return res.status(404).set('X-Robots-Tag','noindex, nofollow').send('Not published');
      if(!koreanPublic(db)){res.set('X-Robots-Tag','noindex, nofollow');return res.type('html').send(fs.readFileSync(path.join(GUIDE_DIR,'ko',guide[2]),'utf8'));}
    }
    if(guide&&KO_GUIDES.has(guide[2])&&koreanPublic(db)){
      const [,lang,file]=guide, urls=listGuides(db).get(file.slice(0,-5));
      if(urls?.[lang]&&urls.ko){
        let html=fs.readFileSync(path.join(GUIDE_DIR,lang,file),'utf8');
        if(lang==='ko'){
          html=html.replace(/<meta name="robots" content="noindex,nofollow">/i,'')
            .replace(/<aside role="status"[^>]*>한국어 번역 검토용 초안[^<]*<\/aside>/i,'')
            .replace(/<\/head>/i,'<script id="tng-analytics-js" src="/assets/analytics.js?v=ko-release-1" defer></script></head>');
        }
        html=html.replace(/<link\s+rel="(?:canonical|alternate)"[^>]*>/gi,'');
        const docLang=lang==='zh'?'zh-Hans':lang;
        html=htmlWithSeo(html,{lang:docLang,urls:{...urls,...(lang==='zh'?{'zh-Hans':urls.zh}:{})}});
        if(lang==='ko'&&req.originalUrl.includes('?'))res.set('X-Robots-Tag','noindex, nofollow');
        if(lang!=='ko')html=html.replace(/(<nav class="langs"[^>]*>[\s\S]*?)(<\/nav>)/i,(_,nav,close)=>nav+'<a href="/guides/ko/'+file+'" hreflang="ko">한국어</a>'+close);
        return res.type('html').set('Cache-Control','no-store').send(html);
      }
    }
    next();
  });
  app.get('/contact.html',(req,res,next)=>{
    if(new URLSearchParams(req.originalUrl.split('?').slice(1).join('?')).get('lang')==='ko'){
      res.set('X-Robots-Tag','noindex, nofollow').set('Cache-Control','no-store');
      if(!koreanPreview()&&!koreanPublic(db))return res.status(404).send('Not published');
      return res.type('html').set('X-Content-Type-Options','nosniff').send(htmlWithSeo(fs.readFileSync(path.join(PUBLIC,'contact.html'),'utf8'),{lang:'ko',title:'TNG 컨시어지 예약 상담 | '+BRAND,description:'TNG 예약 상담 안내입니다. 상담만으로 예약이 확정되지 않습니다.',noindex:true}));
    }
    next();
  });
  app.use(['/admin.html','/legal.html','/contact.html','/api'],(_req,res,next)=>{
    res.set('X-Robots-Tag','noindex');next();
  });
}
function renderLegal(req,res,page,db){
  const {q,safe}=requestedQuery(req,['lang']);
  const released=legalKo(db,page.slug);
  const requestedLang=q.get('lang'),isKo=requestedLang==='ko',lang=isKo?'ko':validLanguage(requestedLang)?requestedLang:'ja';
  if(isKo&&!koreanPreview()&&!koreanPublic(db))return res.status(404).set('X-Robots-Tag','noindex').send('Not published');
  if(isKo){
    const names={about:'운영자 정보',terms:'이용약관',privacy:'개인정보 처리방침','partner-terms':'업체·캐스트용 이용약관','legal-notice':'일본 특정상거래법에 따른 표시',cancellation:'취소 및 환불 정책',contact:'문의하기'};
    const noindex=!released||!safe;
    res.set('Cache-Control','no-store');if(noindex)res.set('X-Robots-Tag','noindex, nofollow');
    return res.type('html').set('X-Content-Type-Options','nosniff').send(htmlWithSeo(fs.readFileSync(path.join(PUBLIC,'legal.html'),'utf8'),{lang:'ko',urls:urlsFor('legal',page.slug,!!released),title:(released?.title||names[page.slug]||'법적 정보')+' | '+BRAND,description:released?'Tokyo Nightlife Guide의 '+(released.title||names[page.slug])+'입니다.':'한국어 번역 검토용 페이지입니다. 현재 공개된 원문을 확인해 주세요.',ogUrl:safe?BASE+'/legal/'+encodeURIComponent(page.slug)+'?lang=ko':undefined,noindex}));
  }
  const noindex=!safe||(requestedLang!==null&&!validLanguage(requestedLang));
  if(noindex)res.set('X-Robots-Tag','noindex');
  const title=page.translations[lang]?.title;
  const html=htmlWithSeo(fs.readFileSync(path.join(PUBLIC,'legal.html'),'utf8'),{lang,urls:urlsFor('legal',page.slug,!!released),title:title?title+' | '+BRAND:BRAND,noindex});
  return res.type('html').set('X-Content-Type-Options','nosniff').send(html);
}
module.exports={mountSeo,renderLegal,collectGroups,sitemapXml};
