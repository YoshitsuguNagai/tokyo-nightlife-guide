/**
 * Tokyo Nightlife Guide - API server (Phase 1 改善版)
 * Express + SQLite. 公開サイト / 管理画面 / JSON API / 画像アップロード
 *
 * 環境変数 (Render > Environment Variables):
 *   PORT                       ... Renderが自動設定
 *   CLOUDINARY_CLOUD_NAME      ... 画像の永続保存に使用 (未設定時はローカル保存=再デプロイで消えます)
 *   CLOUDINARY_UPLOAD_PRESET   ... CloudinaryのUnsignedプリセット名
 */
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { db, hashPassword, verifyPassword } = require('./db');
const koTranslations = require('./translation-module');
koTranslations.initTranslations(db);

// Keep existing LINE data intact while moving previously saved TikTok links into their own field.
function officialTikTokUrl(value) {
  if (typeof value !== 'string' || value.length > 1000) return '';
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    const isProfile = ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com'].includes(url.hostname)
      && /^\/@[A-Za-z0-9._]+\/?$/.test(url.pathname);
    const isShare = ['www.tiktok.com', 'tiktok.com'].includes(url.hostname)
      ? /^\/t\/[A-Za-z0-9]+\/?$/.test(url.pathname)
      : ['vm.tiktok.com', 'vt.tiktok.com'].includes(url.hostname) && /^\/[A-Za-z0-9]+\/?$/.test(url.pathname);
    return isProfile || isShare ? url.origin + url.pathname : '';
  } catch { return ''; }
}
db.transaction(() => {
  if (db.prepare('PRAGMA table_info(stores)').all().some(col => col.name === 'tiktok_url')) return;
  db.exec("ALTER TABLE stores ADD COLUMN tiktok_url TEXT NOT NULL DEFAULT ''");
  const update = db.prepare('UPDATE stores SET tiktok_url=? WHERE id=?');
  for (const store of db.prepare('SELECT id, line_url FROM stores').all()) {
    const link = officialTikTokUrl(store.line_url)
      || (store.id === 14 ? 'https://www.tiktok.com/@unjour.tokyo_kaisergroup' : '');
    if (link) update.run(link, store.id);
  }
})();

function prepareStoreTikTok(req, res) {
  const value = req.body.tiktok_url;
  if (value === undefined) return true;
  if (value === '' || (typeof value === 'string' && !value.trim())) {
    req.body.tiktok_url = '';
    return true;
  }
  const link = officialTikTokUrl(value);
  if (!link) {
    res.status(400).json({ error: '公式TikTokのプロフィールURL（https://www.tiktok.com/@…）を入力してください。' });
    return false;
  }
  req.body.tiktok_url = link;
  return true;
}

if (!db.prepare('PRAGMA table_info(casts)').all().some(col => col.name === 'sns_youtube')) {
  db.exec("ALTER TABLE casts ADD COLUMN sns_youtube TEXT NOT NULL DEFAULT ''");
}

function castYouTubeUrl(value) {
  if (typeof value !== 'string' || value.length > 1000) return '';
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) return '';
    const name = decodeURIComponent(url.pathname).replace(/\/$/, '');
    const isChannel = /^\/@[\p{L}\p{M}\p{N}._-]+$/u.test(name) ||
      /^\/channel\/UC[A-Za-z0-9_-]{22}$/.test(name) ||
      /^\/(?:c|user)\/[A-Za-z0-9._-]+$/.test(name);
    return isChannel ? 'https://www.youtube.com' + url.pathname.replace(/\/$/, '') : '';
  } catch { return ''; }
}

function prepareCastYouTube(req, res) {
  const value = req.body.sns_youtube;
  if (value === undefined) return true;
  if (typeof value === 'string' && !value.trim()) {
    req.body.sns_youtube = '';
    return true;
  }
  const link = castYouTubeUrl(value);
  if (!link) {
    res.status(400).json({error:'YouTubeチャンネルのURL（https://www.youtube.com/@…）を入力してください。'});
    return false;
  }
  req.body.sns_youtube = link;
  return true;
}

const app = express();
app.use(express.json({ limit: '12mb' })); // base64画像アップロード許容
app.use('/api',(req,res,next)=>{if(koTranslations.previewEnabled()||req.query?.locale==='ko'||req.query?.lang==='ko')res.set('Cache-Control','no-store');next();});
require('./seo').mountSeo(app,{db});
app.use(express.static(path.join(__dirname, 'public')));
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/* ---------- 簡易翻訳 (本番は翻訳APIに差替え。README参照) ---------- */
/* ---------- 翻訳 (DeepL優先・未設定時はキー不要のGoogle翻訳endpointにフォールバック) ---------- */
const TR_CACHE = new Map();
async function translateText(text, from, to, strict = false) {
  text = String(text || '').trim();
  if (!text) return '';
  if (from === to) return text;
  if ([from,to].some(l=>typeof l==='string'&&/^ko(?:[-_]|$)/i.test(l))) return '';
  const key = process.env.DEEPL_API_KEY;
  // 1) DeepL（キー設定時）
  if (key) {
    try {
      const host = key.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
      const body = new URLSearchParams({ auth_key: key, text, source_lang: from === 'zh' ? 'ZH' : from.toUpperCase(), target_lang: to === 'zh' ? 'ZH' : to.toUpperCase() });
      const r = await fetch(host + '/v2/translate', { method: 'POST', body, signal: AbortSignal.timeout(10000) }).then(r => r.json());
      const out = r && r.translations && r.translations[0] && r.translations[0].text;
      if (out) return out;
    } catch (e) {}
  }
  // 2) Google 翻訳の無料公開エンドポイント（キー不要・best effort）
  try {
    const parts = strict ? text.match(/[\s\S]{1,450}/gu) : [text.slice(0, 4000)];
    const signal = AbortSignal.timeout(10000), translated = [];
    for (const part of parts) {
      const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=' + encodeURIComponent(from)
        + '&tl=' + encodeURIComponent(to === 'zh' ? 'zh-CN' : to) + '&dt=t&q=' + encodeURIComponent(part);
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal }).then(r => r.json());
      if (!Array.isArray(r) || !Array.isArray(r[0])) break;
      const out = r[0].map(seg => (seg && seg[0]) || '').join('').trim();
      if (!out) break;
      translated.push(out);
    }
    if (translated.length === parts.length) {
      const out = translated.join(to === 'en' ? ' ' : '');
      if (out && (strict || out !== text)) return out;
    }
  } catch (e) {}
  // Public reviews must not be submitted to a shared translation memory.
  if (strict) return '';
  // 3) MyMemory（キー不要の公開API・サーバーからの到達性が高い）
  try {
    const mmUrl = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text.slice(0, 500))
      + '&langpair=' + encodeURIComponent(from + '|' + (to === 'zh' ? 'zh-CN' : to));
    const r = await fetch(mmUrl, { signal: AbortSignal.timeout(10000) }).then(r => r.json());
    const out = r && r.responseStatus === 200 && r.responseData && r.responseData.translatedText;
    if (out && String(out).trim() && String(out).trim().toLowerCase() !== text.toLowerCase()) return String(out).trim();
  } catch (e) {}
  // 4) 最終フォールバック: 例外を投げず、日本語のまま返さないよう印を付けて返す
  return (to === 'en' ? '[EN] ' : to === 'zh' ? '[中文] ' : '') + text;
}

/* ---------- auth ---------- */
function makeToken(uid) {
  const t = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO tokens (token,user_id) VALUES (?,?)').run(t, uid);
  return t;
}
function auth(req, res, next) {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  const row = t && db.prepare('SELECT u.* FROM tokens tk JOIN users u ON u.id=tk.user_id WHERE tk.token=?').get(t);
  if (!row || row.is_blocked) return res.status(401).json({ error: 'unauthorized' });
  req.user = row; next();
}
function staffOnly(req, res, next) {
  if (!['admin','store','cast'].includes(req.user.role)) return res.status(403).json({ error: 'forbidden' });
  next();
}
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  next();
}
const legal = require('./legal').mountLegal(app, {db, auth, adminOnly});
// Only authenticated administrators may prepare/import reviewed Korean content.
// Public visibility remains disabled until an explicit persisted release action.
koTranslations.mountTranslations(app,{db,auth,adminOnly});
const wantsKo=req=>req?.query?.locale==='ko'||req?.query?.lang==='ko';
const koPublicRequest=req=>wantsKo(req)&&koTranslations.publicEnabled(db);
const koRequest=req=>koTranslations.previewEnabled()||koPublicRequest(req);
const addKo = (type,row,req) => koRequest(req)?koTranslations.decorate(db,type,row,{preview:koTranslations.previewEnabled()}):row;
const addKoRows = (type,rows,req) => rows.map(row=>addKo(type,row,req));
/* リソース所有権チェック: admin=全権限 / store=自店舗のみ / cast=自分のみ */
const owns = {
  stores:  (u,id)=> u.role==='admin' || (u.role==='store' && u.store_id===id),
  casts:   (u,id)=>{ if(u.role==='admin')return true; const c=db.prepare('SELECT store_id FROM casts WHERE id=?').get(id); if(!c)return false; return (u.role==='store'&&u.store_id===c.store_id)||(u.role==='cast'&&u.cast_id===id); },
  reviews: (u,id)=>{ if(u.role==='admin')return true; const r=db.prepare('SELECT store_id,cast_id FROM reviews WHERE id=?').get(id); if(!r)return false; if(u.role==='store')return r.store_id===u.store_id; if(u.role==='cast')return r.cast_id===u.cast_id; return false; },
  events:  (u,id)=>{ if(u.role==='admin')return true; const r=db.prepare('SELECT store_id FROM events WHERE id=?').get(id); return !!(r&&u.role==='store'&&u.store_id===r.store_id); },
  coupons: (u,id)=>{ if(u.role==='admin')return true; const r=db.prepare('SELECT store_id FROM coupons WHERE id=?').get(id); return !!(r&&u.role==='store'&&u.store_id===r.store_id); }
};
const convId = (uid, sid, cid) => cid ? `u${uid}-c${cid}` : `u${uid}-s${sid}`;

/* ---------- utils ---------- */
const clean = s => String(s ?? '').slice(0, 8000);
const int = v => parseInt(v, 10) || 0;
function storeWithStats(s,req) {
  const r = db.prepare(`SELECT ROUND(AVG(rating),1) avg, COUNT(*) cnt FROM reviews WHERE store_id=? AND cast_id IS NULL AND status='approved'`).get(s.id);
  const area = s.area_id ? db.prepare('SELECT * FROM areas WHERE id=?').get(s.area_id) : null;
  return { ...addKo('store',s,req), rating_avg: r.avg || 0, review_count: r.cnt, area:addKo('area',area,req) };
}

/* ---------- 画像アップロード (Cloudinary優先 / 未設定時ローカル) ---------- */
app.post('/api/upload', auth, adminOnly, async (req, res) => {
  try {
    const { filename, data } = req.body || {};
    const m = /^data:(image\/(png|jpeg|jpg|webp|gif));base64,(.+)$/.exec(data || '');
    if (!m) return res.status(400).json({ error: '画像データ(png/jpg/webp/gif)を選択してください' });
    const buf = Buffer.from(m[3], 'base64');
    if (buf.length > 5 * 1024 * 1024) return res.status(400).json({ error: '画像は5MB以下にしてください' });
    const cloud = process.env.CLOUDINARY_CLOUD_NAME, preset = process.env.CLOUDINARY_UPLOAD_PRESET;
    if (cloud && preset) {
      const fd = new FormData();
      fd.append('file', new Blob([buf], { type: m[1] }), (filename || 'image').replace(/[^\w.\-]/g, '_'));
      fd.append('upload_preset', preset);
      const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: 'POST', body: fd }).then(r => r.json());
      if (r.secure_url) return res.json({ url: r.secure_url, storage: 'cloudinary' });
      return res.status(502).json({ error: 'Cloudinaryアップロード失敗: ' + (r.error && r.error.message || 'unknown') });
    }
    const ext = m[2] === 'jpeg' ? 'jpg' : m[2];
    const name = Date.now() + '-' + crypto.randomBytes(4).toString('hex') + '.' + ext;
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
    res.json({ url: '/uploads/' + name, storage: 'local', warning: 'ローカル保存のため再デプロイで消えます。Cloudinaryを設定してください(README参照)。' });
  } catch (e) { res.status(500).json({ error: 'upload failed' }); }
});

/* ---------- PUBLIC API ---------- */
app.get('/api/settings', (req, res) => {
  const rows = db.prepare('SELECT * FROM settings').all();
  res.set('Cache-Control','no-store');
  res.json({...Object.fromEntries(rows.map(r => [r.key, r.value])),ko_preview:koTranslations.previewEnabled(),ko_public:koTranslations.publicEnabled(db)});
});
app.get('/api/areas', (req, res) => res.json(addKoRows('area',db.prepare(`SELECT * FROM areas WHERE status='published' ORDER BY sort_order`).all(),req)));

app.get('/api/stores', (req, res) => {
  const q = req.query;
  let sql = `SELECT * FROM stores WHERE status='published'`;
  const p = [];
  if (q.area)  { sql += ' AND area_id=?'; p.push(int(q.area)); }
  if (q.genre) { sql += ' AND genre=?'; p.push(clean(q.genre)); }
  if (q.lang === 'en') sql += ' AND english_ok=1';
  if (q.lang === 'zh') sql += ' AND chinese_ok=1';
  if (q.foreigner === '1') sql += ' AND foreigner_welcome=1';
  if (q.card === '1') sql += ' AND credit_card_ok=1';
  if (q.budget) { // "0-50000" | "50000-100000" | "100000-" : 価格帯が重なる店舗を抽出
    const [lo, hi] = String(q.budget).split('-');
    if (lo) { sql += ' AND budget_max>=?'; p.push(int(lo)); }
    if (hi) { sql += ' AND budget_min<=?'; p.push(int(hi)); }
  }
  const koreanSearch=koRequest(req)&&typeof q.q==='string'&&/\p{Script=Hangul}/u.test(q.q);
  if (q.q&&!koreanSearch) { sql += ' AND (name_ja LIKE ? OR name_en LIKE ? OR name_zh LIKE ?)'; const w = '%' + clean(q.q) + '%'; p.push(w, w, w); }
  if (q.recommended === '1') sql += ' AND is_recommended=1';
  sql += q.sort === 'popular'
    ? ` ORDER BY (SELECT COUNT(*) FROM reviews r WHERE r.store_id=stores.id AND r.status='approved') DESC, sort_order`
    : ' ORDER BY is_recommended DESC, sort_order';
  let rows=db.prepare(sql).all(...p).map(s=>storeWithStats(s,req));
  if(koreanSearch) { const needle=clean(q.q).trim().toLowerCase(); rows=rows.filter(r=>['name_ja','name_en','name_zh','name_ko'].some(k=>String(r[k]||'').toLowerCase().includes(needle))); }
  res.json(rows);
});

app.get('/api/stores/:id', (req, res) => {
  const s = db.prepare(`SELECT * FROM stores WHERE id=? AND status='published'`).get(int(req.params.id));
  if (!s) return res.status(404).json({ error: 'not found' });
  const out = storeWithStats(s,req);
  out.casts = addKoRows('cast',db.prepare(`SELECT * FROM casts WHERE store_id=? AND status='published' ORDER BY sort_order`).all(s.id),req);
  out.reviews = addKoRows('review',db.prepare(`SELECT * FROM reviews WHERE store_id=? AND cast_id IS NULL AND status='approved' ORDER BY created_at DESC`).all(s.id),req);
  out.events = addKoRows('event',db.prepare(`SELECT * FROM events WHERE store_id=? AND status='published' ORDER BY event_date`).all(s.id),req);
  out.coupons = [];
  res.json(out);
});

app.get('/api/casts', (req, res) => {
  const q = req.query;
  let sql = `SELECT c.*, s.name_ja store_name_ja, s.name_en store_name_en, s.name_zh store_name_zh, s.area_id store_area_id FROM casts c JOIN stores s ON s.id=c.store_id WHERE c.status='published' AND s.status='published'`;
  const p = [];
  if (q.lang === 'en') sql += ' AND c.english_ok=1';
  if (q.lang === 'zh') sql += ' AND c.chinese_ok=1';
  if (q.popular === '1') sql += ' AND c.is_popular=1';
  if (q.area)      { sql += ' AND s.area_id=?'; p.push(int(q.area)); }
  if (q.height_min){ sql += ' AND c.height>=?'; p.push(int(q.height_min)); }
  if (q.height_max){ sql += ' AND c.height<=?'; p.push(int(q.height_max)); }
  if (q.bust)      { sql += ' AND c.bust=?'; p.push(clean(q.bust)); }
  ['birthplace','style_type','alcohol','skill','face','body_style','hair'].forEach(k => {
    if (q[k]) { sql += ` AND c.${k}=?`; p.push(clean(q[k])); }
  });
  res.json(addKoRows('cast',db.prepare(sql + ' ORDER BY c.is_popular DESC, c.sort_order').all(...p),req));
});
app.get('/api/casts/:id', (req, res) => {
  const c = db.prepare(`SELECT c.*, s.name_ja store_name_ja, s.name_en store_name_en, s.name_zh store_name_zh FROM casts c JOIN stores s ON s.id=c.store_id WHERE c.id=? AND c.status='published'`).get(int(req.params.id));
  if (!c) return res.status(404).json({ error: 'not found' });
  c.reviews = addKoRows('review',db.prepare(`SELECT * FROM reviews WHERE cast_id=? AND status='approved' ORDER BY created_at DESC`).all(c.id),req);
  const r = db.prepare(`SELECT ROUND(AVG(rating),1) avg, COUNT(*) cnt FROM reviews WHERE cast_id=? AND status='approved'`).get(c.id);
  c.rating_avg = r.avg || 0; c.review_count = r.cnt;
  c.others = db.prepare(`SELECT c2.id, c2.display_name, c2.name, c2.photo, c2.hue, c2.english_ok, c2.chinese_ok, c2.height, c2.recommend_ja, c2.recommend_en, c2.recommend_zh, s2.name_ja store_name_ja, s2.name_en store_name_en, s2.name_zh store_name_zh FROM casts c2 JOIN stores s2 ON s2.id=c2.store_id WHERE c2.store_id=? AND c2.id!=? AND c2.status='published' ORDER BY c2.is_popular DESC, c2.sort_order LIMIT 8`).all(c.store_id, c.id);
  c.others=addKoRows('cast',c.others,req);
  res.json(addKo('cast',c,req));
});

app.get('/api/events', (req, res) => {
  let sql = `SELECT e.*, s.name_en store_name_en, s.name_ja store_name_ja, s.name_zh store_name_zh FROM events e JOIN stores s ON s.id=e.store_id WHERE e.status='published' AND s.status='published'`;
  const today = "date('now','+9 hours')";
  const lastDay = "COALESCE(NULLIF(e.end_date,''),e.event_date)";
  const args = [];
  if (req.query.when === 'today') sql += ` AND e.event_date<=${today} AND ${lastDay}>=${today}`;
  else if (req.query.when === 'week') sql += ` AND e.event_date<=date('now','+9 hours','+7 days') AND ${lastDay}>=${today}`;
  else if (req.query.when === 'upcoming') sql += ` AND ${lastDay}>=${today}`;
  if (EVENT_CATEGORIES.includes(req.query.category)) { sql += ' AND e.category=?'; args.push(req.query.category); }
  res.json(addKoRows('event',db.prepare(sql + ' ORDER BY e.event_date,e.start_time,e.id').all(...args),req));
});
app.get('/api/events/:id', (req, res) => {
  const e = db.prepare(`SELECT e.*, s.name_en store_name_en, s.name_ja store_name_ja, s.name_zh store_name_zh, s.address store_address, s.open_hours store_hours, s.budget_min, s.budget_max, s.hue store_hue FROM events e JOIN stores s ON s.id=e.store_id WHERE e.id=? AND e.status='published' AND s.status='published'`).get(int(req.params.id));
  if (!e) return res.status(404).json({ error: 'not found' });
  res.json(addKo('event',e,req));
});

// Coupons are retired on the public site. Keep historical records and admin access.
app.get('/api/coupons', (req, res) => res.json([]));
app.get('/api/blogs', (req, res) => res.json(addKoRows('blog',db.prepare(`SELECT id,slug,category,title_ja,title_en,title_zh,seo_description,hue,created_at FROM blogs WHERE status='published' ORDER BY created_at DESC`).all(),req)));
app.get('/api/blogs/:slug', (req, res) => {
  const b = db.prepare(`SELECT * FROM blogs WHERE slug=? AND status='published'`).get(clean(req.params.slug));
  if (!b) return res.status(404).json({ error: 'not found' });
  res.json(addKo('blog',b,req));
});
app.get('/api/reviews', (req, res) => res.json(
  addKoRows('review',db.prepare(`SELECT r.*, s.name_en store_name_en, s.name_ja store_name_ja, s.name_zh store_name_zh FROM reviews r JOIN stores s ON s.id=r.store_id WHERE r.status='approved' ORDER BY r.created_at DESC LIMIT 50`).all(),req)));
app.get('/api/reviews/summary', (req, res) => {
  const r = db.prepare(`SELECT ROUND(AVG(rating),1) avg, COUNT(*) cnt FROM reviews WHERE status='approved'`).get();
  res.json({ avg: r.avg || 0, cnt: r.cnt });
});

/* Review publication still requires moderator approval. */
const REVIEW_LANGS = new Set(['ja', 'en', 'zh', 'ko']);
const REVIEW_BODY_MAX = 1500;
app.post('/api/reviews', (req, res) => {
  const b = req.body || {};
  const storeId = Number(b.store_id), castId = b.cast_id == null ? null : Number(b.cast_id);
  const rating = Number(b.rating), body = typeof b.body === 'string' ? b.body.trim() : '';
  if (!Number.isSafeInteger(storeId) || storeId < 1 || !Number.isInteger(rating) || rating < 1 || rating > 5 || !body || body.length > REVIEW_BODY_MAX || !REVIEW_LANGS.has(b.language) || (b.language==='ko'&&!koTranslations.previewEnabled()))
    return res.status(400).json({ error: 'invalid_review' });
  if (!db.prepare("SELECT id FROM stores WHERE id=? AND status='published'").get(storeId)
      || (castId !== null && (!Number.isSafeInteger(castId) || !db.prepare("SELECT id FROM casts WHERE id=? AND store_id=? AND status='published'").get(castId, storeId))))
    return res.status(404).json({ error: 'review_target_not_found' });
  db.prepare(`INSERT INTO reviews (store_id,cast_id,author_name,rating,title,body,language,status) VALUES (?,?,?,?,?,?,?,'pending')`)
    .run(storeId, castId, clean(b.author_name).trim().slice(0,60) || 'Guest', rating, clean(b.title).trim().slice(0,120), body, b.language);
  res.json({ ok: true, message: 'pending_approval' });
});

// Translate only already-public text, never the nickname or a pending review.
// Deduplicate parallel requests and cap provider load. Failed translations leave the original intact.
const reviewTranslations = new Map(), reviewTranslationsPending = new Map();
app.get('/api/reviews/:id/translation', async (req,res) => {
  const id = Number(req.params.id), to = req.query.lang;
  if (!Number.isSafeInteger(id) || id < 1 || !REVIEW_LANGS.has(to)) return res.status(400).json({error:'invalid_translation_request'});
  const r = db.prepare("SELECT id,title,body,language FROM reviews WHERE id=? AND status='approved'").get(id);
  if (!r) return res.status(404).json({error:'review_not_found'});
  if (r.language === to || !REVIEW_LANGS.has(r.language)) return res.json({original:true});
  // New Korean workflow never transmits user review text to an external provider.
  // Moderator-reviewed manual Korean translation only; Korean originals are kept intact.
  if (to==='ko'||r.language==='ko') {
    if(!koTranslations.previewEnabled()&&!koTranslations.publicEnabled(db))return res.status(404).json({error:'translation_unavailable'});
    if(to==='ko') {
      const full=koTranslations.findEntity(db,'review',id);
      const t=koTranslations.translationsFor(db,'review',full,{released:koTranslations.publicEnabled(db)&&!koTranslations.previewEnabled()});
      if(t.ready) return res.json({title:t.values.title_ko||'',body:t.values.body_ko});
    }
    return res.json({error:'translation_unavailable'});
  }
  const key = crypto.createHash('sha256').update(JSON.stringify([id,to,r.language,r.title,r.body])).digest('hex');
  if (reviewTranslations.has(key)) return res.json(reviewTranslations.get(key));
  if (!reviewTranslationsPending.has(key)) {
    if (reviewTranslationsPending.size >= 6) return res.status(503).json({error:'translation_busy'});
    const work = Promise.all([r.title ? translateText(r.title,r.language,to,true) : '', translateText(r.body,r.language,to,true)])
      .then(([title,body]) => {
        if (!body || (r.title && !title)) return {error:'translation_unavailable'};
        const result = {title,body}; reviewTranslations.set(key,result);
        if (reviewTranslations.size > 250) reviewTranslations.delete(reviewTranslations.keys().next().value);
        return result;
      }).catch(() => ({error:'translation_unavailable'}))
      .finally(() => reviewTranslationsPending.delete(key));
    reviewTranslationsPending.set(key,work);
  }
  res.json(await reviewTranslationsPending.get(key));
});

/* 翻訳 */
app.post('/api/translate', async (req, res) => {
  try {
    const { text, from, to } = req.body || {};
    // Korean catalog translation is manual/reviewed, never a generic third-party translation request.
    if ([from,to].some(l=>typeof l==='string'&&/^ko(?:[-_]|$)/i.test(l))) return res.status(400).json({error:'manual_korean_translation_required'});
    const translated = await translateText(clean(text), clean(from || 'ja'), clean(to || 'en'));
    res.json({ translated });
  } catch (e) {
    console.error('[translate]', e && e.message);
    res.json({ translated: '', error: 'translate_failed' });
  }
});

/* ---------- AUTH ---------- */
app.post('/api/auth/register', (req, res) => {
  const { name, email, password, country, language } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'email & password required' });
  try {
    const create = db.transaction(() => {
      const error = legal.validateRegistration(req.body);
      if (error) return {error};
      const r = db.prepare('INSERT INTO users (name,email,password_hash,country,language) VALUES (?,?,?,?,?)')
        .run(clean(name), clean(email).toLowerCase(), hashPassword(String(password)), clean(country), clean(language || 'en'));
      const user = { id: r.lastInsertRowid, name, email, role: 'user' };
      legal.registerConsents(user, req.body);
      return { token: makeToken(r.lastInsertRowid), user };
    });
    const result = create();
    if (result.error) return res.status(409).json(result);
    res.json(result);
  } catch (e) { res.status(400).json({ error: 'email already registered' }); }
});
app.post('/api/auth/login', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(clean(req.body.email).toLowerCase());
  if (!u || !verifyPassword(String(req.body.password), u.password_hash) || u.is_blocked)
    return res.status(401).json({ error: 'invalid credentials' });
  res.json({ token: makeToken(u.id), user: { id: u.id, name: u.name, email: u.email, role: u.role, language: u.language, store_id: u.store_id, cast_id: u.cast_id } });
});
app.get('/api/me', auth, (req, res) => {
  const u = req.user;
  res.json({
    id: u.id, name: u.name, email: u.email, country: u.country, language: u.language, role: u.role, store_id: u.store_id, cast_id: u.cast_id,
    favorites: db.prepare('SELECT * FROM favorites WHERE user_id=?').all(u.id),
    coupons: [],
    messages: db.prepare('SELECT * FROM messages WHERE user_id=? ORDER BY created_at DESC').all(u.id)
  });
});

/* ---------- USER actions ---------- */
app.post('/api/favorites', auth, (req, res) => {
  const { target_type, target_id } = req.body;
  const ex = db.prepare('SELECT id FROM favorites WHERE user_id=? AND target_type=? AND target_id=?').get(req.user.id, target_type, int(target_id));
  if (ex) { db.prepare('DELETE FROM favorites WHERE id=?').run(ex.id); return res.json({ favorited: false }); }
  db.prepare('INSERT INTO favorites (user_id,target_type,target_id) VALUES (?,?,?)').run(req.user.id, clean(target_type), int(target_id));
  res.json({ favorited: true });
});
app.post('/api/coupons/:id/get', (req, res) => res.status(410).json({ error: 'coupons discontinued' }));
// New customer inquiries go to the TNG concierge contact page.
app.post('/api/messages', (_req, res) => {
  res.set('Cache-Control','no-store');
  res.status(410).json({error:'direct_messaging_discontinued',contact_url:'/contact.html'});
});
/* 会話スレッド取得 (本人 or 権限者のみ) */
app.get('/api/messages/thread', auth, (req, res) => {
  const cid = clean(req.query.cid || '');
  const m = /^u(\d+)-([sc])(\d+)$/.exec(cid);
  if (!m) return res.status(400).json({ error: 'bad cid' });
  const uid = int(m[1]), sid = int(m[3]);
  const u = req.user;
  const allowed = u.role==='admin' || u.id===uid ||
    (m[2]==='s' && u.role==='store' && u.store_id===sid) ||
    (m[2]==='c' && u.role==='cast' && u.cast_id===sid);
  if (!allowed) return res.status(403).json({ error: 'forbidden' });
  const rows = db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at').all(cid);
  db.prepare(`UPDATE messages SET is_read=1 WHERE conversation_id=? AND direction='user_to_store'`).run(cid); // 店側が読んだ
  res.json(rows);
});
/* 口コミ公式返信 (店舗管理者/キャスト本人/Super Admin のみ) */
app.post('/api/reviews/:id/reply', auth, staffOnly, (req, res) => {
  const r = db.prepare('SELECT * FROM reviews WHERE id=?').get(int(req.params.id));
  if (!r) return res.status(404).json({ error: 'not found' });
  const u = req.user; let role = null;
  if (u.role === 'admin') role = 'site';
  else if (u.role === 'store' && r.store_id === u.store_id) role = 'store';
  else if (u.role === 'cast' && r.cast_id === u.cast_id) role = 'cast';
  if (!role) return res.status(403).json({ error: 'forbidden' });
  let byName = clean(u.name);
  if (role === 'store') byName = (db.prepare('SELECT name_ja FROM stores WHERE id=?').get(r.store_id)||{}).name_ja || u.name;
  if (role === 'cast') byName = (db.prepare('SELECT display_name FROM casts WHERE id=?').get(r.cast_id)||{}).display_name || u.name;
  db.prepare(`UPDATE reviews SET reply_body=?, reply_by=?, reply_role=?, reply_at=datetime('now','+9 hours') WHERE id=?`)
    .run(clean(req.body.body), byName, role, r.id);
  res.json({ ok: true });
});

/* ---------- ADMIN ---------- */
const TABLES = {
  areas:   ['slug','name_ja','name_en','name_zh','sort_order','status'],
  stores:  ['area_id','name_ja','name_en','name_zh','desc_ja','desc_en','desc_zh','logo','cover_image','images','hue','genre','address','google_map_url','open_hours','closed_days','phone','line_url','tiktok_url','instagram','website','budget_min','budget_max','charge','service_fee','payment_methods','foreigner_welcome','english_ok','chinese_ok','credit_card_ok','reservation_ok','cast_count','is_recommended','sort_order','status'],
  casts:   ['store_id','name','display_name','photo','photos','hue','profile_ja','profile_en','profile_zh','height','hobbies','favorites','languages','english_ok','chinese_ok','recommend_ja','recommend_en','recommend_zh','sns_instagram','sns_tiktok','sns_x','sns_youtube','is_popular','sort_order','status','bust','birthplace','style_type','alcohol','skill','face','body_style','hair','birth_month'],
  reviews: ['store_id','cast_id','author_name','rating','rating_service','rating_atmosphere','rating_price','rating_cast','rating_foreigner','title','body','visit_date','language','status'],
  events:  ['store_id','title_ja','title_en','title_zh','desc_ja','desc_en','desc_zh','event_date','start_time','end_date','end_time','image','hue','status','category'],
  coupons: ['store_id','title_ja','title_en','title_zh','desc_ja','desc_en','desc_zh','conditions_ja','conditions_en','conditions_zh','code','valid_from','valid_until','image','hue','status'],
  blogs:   ['slug','category','title_ja','title_en','title_zh','body_ja','body_en','body_zh','seo_title','seo_description','image','hue','status'],
  users:   ['name','email','country','language','role','store_id','is_blocked'],
  messages:['user_id','store_id','cast_id','direction','body','lang_original','body_ja','body_en','body_zh','is_read','is_reported','kind','resv_date','resv_time','resv_people'],
  notifications:['store_id','user_id','template_ja','template_en','template_zh','channel','status'],
  settings:['key','value']
};

const EVENT_CATEGORIES = ['anniversary','birthday','seasonal','other'];
const EVENT_STATUSES = ['draft','published','hidden'];
const eventDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
const eventTime = v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function prepareEvent(req, res, previous) {
  const u = req.user, b = req.body || {};
  const input = Object.fromEntries(TABLES.events.filter(k => Object.prototype.hasOwnProperty.call(b,k)).map(k => [k,b[k]]));
  if (u.role === 'store') {
    const sid = Number(u.store_id);
    if (!Number.isSafeInteger(sid) || sid < 1 || (input.store_id != null && input.store_id !== '' && Number(input.store_id) !== sid))
      return res.status(403).json({error:'担当店舗のイベントのみ登録・編集できます'});
    input.store_id = sid;
  }
  const event = {...previous,...input};
  const fail = error => res.status(400).json({error});
  const sid = Number(event.store_id);
  const venue = Number.isSafeInteger(sid) && sid > 0 && db.prepare('SELECT id FROM stores WHERE id=?').get(sid);
  if (!venue) return fail('開催店舗を選択してください');
  if (!['ja','en','zh'].some(l => String(event['title_'+l] ?? '').trim())) return fail('イベント名を入力してください');
  if (!eventDay(event.event_date) || (event.end_date && (!eventDay(event.end_date) || event.end_date < event.event_date)))
    return fail('開催期間を確認してください');
  if ((event.start_time && !eventTime(event.start_time)) || (event.end_time && !eventTime(event.end_time)))
    return fail('開催時間を確認してください');
  if ((event.end_date || event.event_date) === event.event_date && event.start_time && event.end_time && event.end_time < event.start_time)
    return fail('翌日に終了する場合は、終了日を翌日にしてください');
  const category = event.category || 'other', status = event.status || 'draft';
  if (!EVENT_CATEGORIES.includes(category) || !EVENT_STATUSES.includes(status)) return fail('イベント種別・公開状態を確認してください');
  if (input.image && !/^https:\/\/[^\s]+$|^\/uploads\/[a-zA-Z0-9._-]+$/.test(input.image))
    return fail('画像はHTTPSまたは既存のアップロード画像を指定してください');
  if (input.hue !== undefined) input.hue = input.hue == null || input.hue === '' ? 45 : Math.max(0,Math.min(360,int(input.hue)));
  req.body = {...input,store_id:sid,category,status};
  return null;
}

app.get('/api/admin/stats', auth, staffOnly, (req, res) => {
  const c = t => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
  const u = req.user;
  const base = { pending_reviews: 0, unread_msgs: 0 };
  if (u.role === 'admin') {
    return res.json({ scope:'admin', stores: c('stores'), casts: c('casts'), users: c('users'), reviews: c('reviews'),
      pending_reviews: db.prepare(`SELECT COUNT(*) n FROM reviews WHERE status='pending'`).get().n,
      messages: c('messages'), events: c('events'), coupons: c('coupons'), blogs: c('blogs'),
      unread_msgs: db.prepare(`SELECT COUNT(*) n FROM messages WHERE is_read=0 AND direction='user_to_store'`).get().n });
  }
  if (u.role === 'store') {
    const sid = u.store_id;
    return res.json({ scope:'store',
      my_casts: db.prepare('SELECT COUNT(*) n FROM casts WHERE store_id=?').get(sid).n,
      my_reviews: db.prepare('SELECT COUNT(*) n FROM reviews WHERE store_id=?').get(sid).n,
      pending_reviews: db.prepare(`SELECT COUNT(*) n FROM reviews WHERE status='pending' AND store_id=?`).get(sid).n,
      my_messages: db.prepare('SELECT COUNT(*) n FROM messages WHERE store_id=?').get(sid).n,
      unread_msgs: db.prepare(`SELECT COUNT(*) n FROM messages WHERE is_read=0 AND direction='user_to_store' AND store_id=?`).get(sid).n,
      my_events: db.prepare('SELECT COUNT(*) n FROM events WHERE store_id=?').get(sid).n,
      my_coupons: db.prepare('SELECT COUNT(*) n FROM coupons WHERE store_id=?').get(sid).n,
      my_reservations: db.prepare(`SELECT COUNT(*) n FROM messages WHERE store_id=? AND kind='reservation'`).get(sid).n });
  }
  const cid = u.cast_id;
  return res.json({ scope:'cast',
    my_reviews: db.prepare('SELECT COUNT(*) n FROM reviews WHERE cast_id=?').get(cid).n,
    pending_reviews: 0,
    my_messages: db.prepare('SELECT COUNT(*) n FROM messages WHERE cast_id=?').get(cid).n,
    unread_msgs: db.prepare(`SELECT COUNT(*) n FROM messages WHERE is_read=0 AND direction='user_to_store' AND cast_id=?`).get(cid).n });
});
app.get('/api/admin/:table', auth, staffOnly, (req, res) => {
  const tbl = req.params.table;
  if (!TABLES[tbl]) return res.status(404).json({ error: 'unknown table' });
  if (tbl === 'settings' && req.user.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  if (tbl === 'users' && req.user.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  const u = req.user;
  if (tbl === 'events' && u.role === 'cast') return res.status(403).json({error:'forbidden'});
  let rows = tbl === 'events' && u.role === 'store'
    ? db.prepare('SELECT * FROM events WHERE store_id=? ORDER BY event_date DESC,id DESC LIMIT 500').all(u.store_id)
    : db.prepare(`SELECT * FROM ${tbl} ORDER BY ${tbl === 'settings' ? 'key' : 'id DESC'} LIMIT 500`).all();
  if (u.role === 'store') {
    if (tbl === 'stores') rows = rows.filter(r => r.id === u.store_id);
    if (['casts','events','coupons','notifications'].includes(tbl)) rows = rows.filter(r => r.store_id === u.store_id);
    if (tbl === 'reviews') rows = rows.filter(r => r.store_id === u.store_id);
    if (tbl === 'messages') rows = rows.filter(r => r.store_id === u.store_id);
  } else if (u.role === 'cast') {
    if (tbl === 'casts') rows = rows.filter(r => r.id === u.cast_id);
    if (tbl === 'reviews') rows = rows.filter(r => r.cast_id === u.cast_id);
    if (tbl === 'messages') rows = rows.filter(r => r.cast_id === u.cast_id);
    if (['stores','events','coupons','blogs','areas','notifications'].includes(tbl)) return res.status(403).json({ error: 'forbidden' });
  }
  const q = req.query.q;
  if (q) { const needle = String(q).toLowerCase(); rows = rows.filter(r => JSON.stringify(r).toLowerCase().includes(needle)); }
  if (tbl === 'users') rows = rows.map(r => { const { password_hash, ...safe } = r; return safe; });
  res.json(rows);
});
app.post('/api/admin/:table', auth, staffOnly, (req, res) => {
  const _tbl = req.params.table;
  if (_tbl === 'users' && req.user.role === 'store') {
    const b = req.body || {};
    if (b.role !== 'cast') return res.status(403).json({ error: 'forbidden' });
    const c = db.prepare('SELECT store_id FROM casts WHERE id=?').get(parseInt(b.cast_id,10)||0);
    if (!c || c.store_id !== req.user.store_id) return res.status(403).json({ error: 'forbidden' });
    b.store_id = req.user.store_id;
    req.body = b;
  } else if (_tbl === 'users' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'forbidden' });
  }
  const cols = TABLES[req.params.table];
  if (!cols) return res.status(404).json({ error: 'unknown table' });
  const tbl = req.params.table, u = req.user;
  if (tbl === 'users' && u.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  if (tbl === 'messages' && u.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  if (tbl === 'settings' && u.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  if (tbl === 'users') { // 初期パスワード設定（招待リンクは停止中）
    const b = req.body;
    if (!b.email) return res.status(400).json({ error: 'email required' });
    const pw = String(b.password || '');
    if (pw.length < 8) return res.status(400).json({ error: '招待リンクは停止中です。8文字以上の初期パスワードを入力してください。' });
    try {
      const r = db.prepare('INSERT INTO users (name,email,password_hash,country,language,role,store_id,cast_id) VALUES (?,?,?,?,?,?,?,?)')
        .run(clean(b.name), clean(b.email).toLowerCase(), hashPassword(pw), clean(b.country || ''), clean(b.language || 'ja'), clean(b.role || 'user'), int(b.store_id) || null, int(b.cast_id) || null);
      return res.json({ id: r.lastInsertRowid });
    } catch (e) { return res.status(400).json({ error: 'email already registered' }); }
  }
  if (u.role === 'cast' && tbl !== 'casts') return res.status(403).json({ error: 'forbidden' });
  if (u.role === 'store' && ['blogs','areas','users','settings'].includes(tbl)) return res.status(403).json({ error: 'forbidden' });
  if (tbl === 'events' && prepareEvent(req,res)) return;
  if (u.role !== 'admin' && req.body.store_id && owns.stores && tbl !== 'stores') {
    if (u.role === 'store' && int(req.body.store_id) !== u.store_id) return res.status(403).json({ error: 'forbidden' });
  }
  if (u.role === 'cast') req.body.store_id = (db.prepare('SELECT store_id FROM casts WHERE id=?').get(u.cast_id)||{}).store_id;
  if (tbl === 'stores' && !prepareStoreTikTok(req, res)) return;
  if (tbl === 'casts' && !prepareCastYouTube(req, res)) return;
  const keys = cols.filter(k => req.body[k] !== undefined);
  if (!keys.length) return res.status(400).json({ error: 'no fields' });
  const r = db.prepare(`INSERT INTO ${tbl} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...keys.map(k => typeof req.body[k] === 'number' ? req.body[k] : clean(req.body[k])));
  res.json({ id: r.lastInsertRowid });
});
app.put('/api/admin/:table/:id', auth, staffOnly, (req, res) => {
  const cols = TABLES[req.params.table];
  if (!cols) return res.status(404).json({ error: 'unknown table' });
  const tbl = req.params.table, u = req.user, rid = req.params.id;
  if (tbl === 'users' && u.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  if (tbl === 'messages' && u.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  if (tbl === 'settings' && u.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  if (u.role !== 'admin' && owns[tbl] && !owns[tbl](u, int(rid))) return res.status(403).json({ error: 'forbidden' });
  if (u.role === 'cast' && tbl !== 'casts' && tbl !== 'reviews') return res.status(403).json({ error: 'forbidden' });
  if (u.role === 'store' && ['blogs','areas'].includes(tbl)) return res.status(403).json({ error: 'forbidden' });
  if (tbl === 'events') {
    const prev = db.prepare('SELECT * FROM events WHERE id=?').get(int(rid));
    if (!prev) return res.status(404).json({error:'not found'});
    if (prepareEvent(req,res,prev)) return;
  }
  if (tbl === 'stores' && !prepareStoreTikTok(req, res)) return;
  if (tbl === 'casts' && !prepareCastYouTube(req, res)) return;
  const keys = cols.filter(k => req.body[k] !== undefined);
  if (!keys.length) return res.status(400).json({ error: 'no fields' });
  const keyCol = tbl === 'settings' ? 'key' : 'id';
  db.prepare(`UPDATE ${req.params.table} SET ${keys.map(k => k + '=?').join(',')} WHERE ${keyCol}=?`)
    .run(...keys.map(k => typeof req.body[k] === 'number' ? req.body[k] : clean(req.body[k])), req.params.id);
  res.json({ ok: true });
});
app.delete('/api/admin/:table/:id', auth, staffOnly, (req, res) => {
  const tbl = req.params.table, u = req.user, rid = req.params.id;
  if (!TABLES[tbl]) return res.status(404).json({ error: 'unknown table' });
  if (u.role !== 'admin' && owns[tbl] && !owns[tbl](u, int(rid))) return res.status(403).json({ error: 'forbidden' });
  if (u.role === 'cast') return res.status(403).json({ error: 'forbidden' });
  if (u.role === 'store' && ['blogs','areas','users','settings','stores'].includes(tbl)) return res.status(403).json({ error: 'forbidden' });
  const keyCol = tbl === 'settings' ? 'key' : 'id';
  db.prepare(`DELETE FROM ${req.params.table} WHERE ${keyCol}=?`).run(req.params.id);
  res.json({ ok: true });
});
app.post('/api/admin/messages/:id/reply', auth, adminOnly, async (req, res) => {
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(int(req.params.id));
  if (!m) return res.status(404).json({ error: 'not found' });
  const body = clean(req.body.body), lang = clean(req.body.lang || 'ja');
  db.prepare(`INSERT INTO messages (user_id,store_id,cast_id,direction,body,lang_original,body_ja,body_en,body_zh) VALUES (?,?,?,'store_to_user',?,?,?,?,?)`)
    .run(m.user_id, m.store_id, m.cast_id, body, lang,
      await translateText(body, lang, 'ja'), await translateText(body, lang, 'en'), await translateText(body, lang, 'zh'));
  res.json({ ok: true });
});

/* Temporarily suspend password recovery and previously issued setup links. */
app.post(['/api/auth/forgot', '/api/auth/reset'], (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(503).json({ error: 'password_reset_unavailable' });
});
/* パスワード変更 (ログイン中のみ・平文保存なし) */
app.post('/api/auth/password', auth, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!verifyPassword(String(req.body.current || ''), u.password_hash)) return res.status(400).json({ error: 'current password incorrect' });
  if (!req.body.next || String(req.body.next).length < 8) return res.status(400).json({ error: 'new password must be 8+ chars' });
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(String(req.body.next)), u.id);
  res.json({ ok: true });
});

/* ---------- 公式サイトインポート (Super Admin専用) ---------- */
require('./importer')(app, { db, auth, adminOnly, UPLOAD_DIR });

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Tokyo Nightlife Guide running: http://localhost:${PORT}`));
