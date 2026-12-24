'use strict';
// Read-only discovery of public, stable URLs. Never derive URLs from Host or
// arbitrary query strings, and never enumerate visitors or private records.
const fs = require('fs');
const path = require('path');
const BASE = 'https://tngtokyo.jp';
const LANGUAGES = [['en','en'],['ja','ja'],['zh','zh-Hans']];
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
function listGuides() {
  const groups = new Map();
  for(const [lang] of LANGUAGES) {
    for(const file of fs.readdirSync(path.join(GUIDE_DIR, lang)).sort()){
      if(!file.endsWith('.html') || !validSlug(file.slice(0,-5)))continue;
      const slug=file.slice(0,-5), group=groups.get(slug)||{};
      group[lang]=BASE+'/guides/'+lang+'/'+file;
      groups.set(slug, group);
    }
  }
  return groups;
}
function urlsFor(type,id){
  return Object.fromEntries(LANGUAGES.map(([lang])=>{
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
  const guides = listGuides(), groups=[urlsFor('home')];
  for(const t of ['store','cast','event','blog']){
    for(const row of db.prepare(detailSql[t]+' ORDER BY '+({store:'id',cast:'c.id',event:'e.id',blog:'slug'}[t])).all()){
      if(t==='blog'){
        // A static guide with the same slug is already represented by its
        // three preferred article URLs. Avoid indexing its alternate SPA copy.
        if(!validSlug(row.slug)||guides.has(row.slug))continue;
        groups.push(urlsFor(t,row.slug));
      } else if(validId(String(row.id)))groups.push(urlsFor(t,row.id));
    }
  }
  for(const urls of guides.values())groups.push(urls);
  for(const {slug} of publishedLegal(db))groups.push(urlsFor('legal',slug));
  return groups;
}
function linksFor(urls){
  const a=LANGUAGES.filter(([lang])=>urls[lang]).map(([lang,code])=>[code,urls[lang]]);
  if(urls.en)a.push(['x-default',urls.en]);
  return a;
}
function sitemapXml(groups){
  const entries=[];
  for(const urls of groups) for(const [lang] of LANGUAGES){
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
function htmlWithSeo(html,{lang,urls,title,noindex=false}){
  if(lang)html=html.replace(/(<html\b[^>]*\blang=")[^"]+(")/i,(_,a,b)=>a+lang+b);
  if(title)html=html.replace(/<title>[^<]*<\/title>/i,()=>'<title>'+escape(title)+'</title>');
  const tags=noindex?'<meta name="robots" content="noindex">'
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
  const lang=validLanguage(requestedLang)?requestedLang:'en';
  const keys=types.filter(k=>q.has(k));
  if(!safe||keys.length>1|| (requestedLang!==null&&!validLanguage(requestedLang)))return {lang,noindex:true,status:200};
  if(!keys.length)return {lang,urls:urlsFor('home'),status:200};
  const type=keys[0],id=q.get(type);
  // Existing frontend-only RIO survey has a synthetic negative ID. It is
  // reachable within the UI, but isn't a database-backed public event.
  if(type==='event'&&id==='-911')return {lang,noindex:true,status:200};
  if(type==='blog'?!validSlug(id):!validId(id))return {lang,noindex:true,status:404};
  const key={store:'id',cast:'c.id',event:'e.id',blog:'slug'}[type];
  const row=db.prepare(detailSql[type]+' AND '+key+'=?').get(type==='blog'?id:Number(id));
  if(!row)return {lang,noindex:true,status:404};
  const guides=type==='blog'?listGuides().get(id):null;
  const name=type==='store'?local(row,'name',lang):type==='cast'?(row.display_name||row.name):local(row,'title',lang);
  return {lang,urls:(guides&&guides[lang])?guides:urlsFor(type,id),title:name?name+' | '+BRAND:BRAND,status:200};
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
  app.use(['/admin.html','/legal.html','/contact.html','/api'],(_req,res,next)=>{
    res.set('X-Robots-Tag','noindex');next();
  });
}
function renderLegal(req,res,page){
  const {q,safe}=requestedQuery(req,['lang']);
  const requestedLang=q.get('lang'),lang=validLanguage(requestedLang)?requestedLang:'ja';
  const noindex=!safe||(requestedLang!==null&&!validLanguage(requestedLang));
  if(noindex)res.set('X-Robots-Tag','noindex');
  const title=page.translations[lang]?.title;
  const html=htmlWithSeo(fs.readFileSync(path.join(PUBLIC,'legal.html'),'utf8'),{lang,urls:urlsFor('legal',page.slug),title:title?title+' | '+BRAND:BRAND,noindex});
  return res.type('html').set('X-Content-Type-Options','nosniff').send(html);
}
module.exports={mountSeo,renderLegal,collectGroups,sitemapXml};
