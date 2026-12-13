/**
 * Tokyo Nightlife Guide - Database schema & seed
 * SQLite (better-sqlite3). Run: node db.js
 */
const Database = require('better-sqlite3');
const crypto = require('crypto');
const path = require('path');

const fs = require('fs');
const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'data.sqlite');
try { fs.mkdirSync(path.dirname(DB_PATH), { recursive: true }); } catch (e) {}
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/* ---------- password utils ---------- */
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return salt + ':' + hash;
}
function verifyPassword(pw, stored) {
  if (!stored) return false;
  const [salt, hash] = stored.split(':');
  try { return crypto.scryptSync(pw, salt, 64).toString('hex') === hash; }
  catch (e) { return false; }
}

/* ---------- schema ---------- */
db.exec(`
CREATE TABLE IF NOT EXISTS areas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE,
  name_ja TEXT, name_en TEXT, name_zh TEXT,
  sort_order INTEGER DEFAULT 0,
  status TEXT DEFAULT 'published'
);
CREATE TABLE IF NOT EXISTS stores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  area_id INTEGER REFERENCES areas(id),
  name_ja TEXT, name_en TEXT, name_zh TEXT,
  desc_ja TEXT, desc_en TEXT, desc_zh TEXT,
  logo TEXT, cover_image TEXT, hue INTEGER DEFAULT 45,
  genre TEXT DEFAULT 'cabaret',
  address TEXT, google_map_url TEXT,
  open_hours TEXT, closed_days TEXT,
  phone TEXT, line_url TEXT, line_id TEXT, line_status TEXT DEFAULT 'link',
  instagram TEXT, website TEXT,
  budget_min INTEGER DEFAULT 0, budget_max INTEGER DEFAULT 0,
  charge TEXT, service_fee TEXT, payment_methods TEXT,
  foreigner_welcome INTEGER DEFAULT 1,
  english_ok INTEGER DEFAULT 0, chinese_ok INTEGER DEFAULT 0,
  credit_card_ok INTEGER DEFAULT 1, reservation_ok INTEGER DEFAULT 1,
  cast_count INTEGER DEFAULT 0,
  is_recommended INTEGER DEFAULT 0,
  sort_order INTEGER DEFAULT 0,
  status TEXT DEFAULT 'published',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS casts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER REFERENCES stores(id) ON DELETE CASCADE,
  name TEXT, display_name TEXT, photo TEXT, hue INTEGER DEFAULT 330,
  profile_ja TEXT, profile_en TEXT, profile_zh TEXT,
  height INTEGER, hobbies TEXT, favorites TEXT,
  languages TEXT DEFAULT 'ja',
  english_ok INTEGER DEFAULT 0, chinese_ok INTEGER DEFAULT 0,
  recommend_ja TEXT, recommend_en TEXT, recommend_zh TEXT,
  sns_instagram TEXT,
  is_popular INTEGER DEFAULT 0,
  sort_order INTEGER DEFAULT 0,
  status TEXT DEFAULT 'published'
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER REFERENCES stores(id) ON DELETE CASCADE,
  user_id INTEGER,
  author_name TEXT,
  rating INTEGER DEFAULT 5,
  rating_service INTEGER, rating_atmosphere INTEGER, rating_price INTEGER,
  rating_cast INTEGER, rating_foreigner INTEGER,
  title TEXT, body TEXT,
  visit_date TEXT, language TEXT DEFAULT 'en',
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER REFERENCES stores(id) ON DELETE CASCADE,
  title_ja TEXT, title_en TEXT, title_zh TEXT,
  desc_ja TEXT, desc_en TEXT, desc_zh TEXT,
  event_date TEXT, start_time TEXT, end_time TEXT,
  image TEXT, hue INTEGER DEFAULT 280,
  status TEXT DEFAULT 'published'
);
CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER REFERENCES stores(id) ON DELETE CASCADE,
  title_ja TEXT, title_en TEXT, title_zh TEXT,
  desc_ja TEXT, desc_en TEXT, desc_zh TEXT,
  conditions_ja TEXT, conditions_en TEXT, conditions_zh TEXT,
  code TEXT, valid_until TEXT, image TEXT, hue INTEGER DEFAULT 45,
  status TEXT DEFAULT 'published'
);
CREATE TABLE IF NOT EXISTS blogs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE,
  category TEXT,
  title_ja TEXT, title_en TEXT, title_zh TEXT,
  body_ja TEXT, body_en TEXT, body_zh TEXT,
  seo_title TEXT, seo_description TEXT,
  image TEXT, hue INTEGER DEFAULT 210,
  status TEXT DEFAULT 'published',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT, email TEXT UNIQUE, password_hash TEXT,
  country TEXT, language TEXT DEFAULT 'en',
  role TEXT DEFAULT 'user',           -- user | store | admin
  store_id INTEGER,
  is_blocked INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tokens (
  token TEXT PRIMARY KEY, user_id INTEGER, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, store_id INTEGER, cast_id INTEGER,
  direction TEXT DEFAULT 'user_to_store',  -- user_to_store | store_to_user
  body TEXT, lang_original TEXT DEFAULT 'en',
  body_ja TEXT, body_en TEXT, body_zh TEXT,
  is_read INTEGER DEFAULT 0, is_reported INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS favorites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, target_type TEXT, target_id INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(user_id, target_type, target_id)
);
CREATE TABLE IF NOT EXISTS user_coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, coupon_id INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(user_id, coupon_id)
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER, user_id INTEGER,
  template_ja TEXT, template_en TEXT, template_zh TEXT,
  channel TEXT DEFAULT 'dm', status TEXT DEFAULT 'draft',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT
);
CREATE TABLE IF NOT EXISTS password_resets (
  token TEXT PRIMARY KEY, email TEXT, expires INTEGER, used INTEGER DEFAULT 0
);
`);

/* ---------- migration: 新規カラム追加 (冪等・既存DB互換) ---------- */
function addCol(t, c, def) { try { db.prepare(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`).run(); } catch (e) {} }
addCol('stores', 'images', 'TEXT');           // 店舗写真(複数, JSON配列)
addCol('reviews', 'cast_id', 'INTEGER');      // キャスト口コミ用
['photos','bust','birthplace','style_type','alcohol','skill','face','body_style','hair']
  .forEach(c => addCol('casts', c, 'TEXT'));  // 複数写真 + 絞り込み検索項目
/* V4 追加カラム (冪等) */
addCol('casts', 'sns_tiktok', 'TEXT');
addCol('casts', 'sns_x', 'TEXT');
addCol('users', 'cast_id', 'INTEGER');        // キャストアカウントの紐付け
addCol('messages', 'conversation_id', 'TEXT');
addCol('reviews', 'reply_body', 'TEXT');
addCol('reviews', 'reply_by', 'TEXT');
addCol('reviews', 'reply_role', 'TEXT');
addCol('reviews', 'reply_at', 'TEXT');
addCol('events', 'end_date', 'TEXT');
addCol('events', 'category', "TEXT NOT NULL DEFAULT 'other'");
addCol('coupons', 'valid_from', 'TEXT');
addCol('messages', 'kind', 'TEXT');        // store_chat | cast_chat | inquiry | reservation
addCol('messages', 'resv_date', 'TEXT');
addCol('messages', 'resv_time', 'TEXT');
addCol('messages', 'resv_people', 'INTEGER');

/* ---------- seed ---------- */
const areaCount = db.prepare('SELECT COUNT(*) c FROM areas').get().c;
if (areaCount === 0) {
  console.log('Seeding database...');

  const insArea = db.prepare('INSERT INTO areas (slug,name_ja,name_en,name_zh,sort_order) VALUES (?,?,?,?,?)');
  [['roppongi','六本木','Roppongi','六本木',1],['shinjuku','新宿・歌舞伎町','Shinjuku','新宿・歌舞伎町',2],
   ['ginza','銀座','Ginza','银座',3],['shibuya','渋谷','Shibuya','涩谷',4],
   ['ueno','上野','Ueno','上野',5],['ikebukuro','池袋','Ikebukuro','池袋',6]
  ].forEach(a => insArea.run(...a));

  const insStore = db.prepare(`INSERT INTO stores
    (area_id,name_ja,name_en,name_zh,desc_ja,desc_en,desc_zh,hue,genre,address,google_map_url,open_hours,closed_days,phone,line_url,instagram,website,budget_min,budget_max,charge,service_fee,payment_methods,foreigner_welcome,english_ok,chinese_ok,credit_card_ok,reservation_ok,cast_count,is_recommended,sort_order)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  insStore.run(1,'クラブ ヴェール 六本木','Club VELVET Roppongi','VELVET俱乐部 六本木',
    '六本木の中心に位置するラグジュアリーキャバクラ。英語・中国語対応スタッフ常駐で、海外からのお客様にも安心してお楽しみいただけます。',
    'A luxury club in the heart of Roppongi. English & Chinese speaking staff make it easy and comfortable for international guests.',
    '位于六本木中心的高级俱乐部。常驻会英语和中文的工作人员，让海外客人也能安心享受。',
    45,'cabaret','東京都港区六本木3-11-6','https://maps.google.com/?q=Roppongi+Tokyo','20:00 - 01:00','日曜・祝日','03-1234-0001','https://line.me/R/ti/p/@velvet','https://instagram.com/velvet_roppongi','https://example.com',30000,80000,'¥10,000','20%','Cash, VISA, Master, AMEX',1,1,1,1,1,25,1,1);
  insStore.run(2,'ラウンジ 琥珀 歌舞伎町','Lounge KOHAKU Kabukicho','琥珀酒廊 歌舞伎町',
    '歌舞伎町の隠れ家的ラウンジ。落ち着いた大人の空間で上質なひとときを。',
    'A hidden lounge in Kabukicho. A refined adult space for a quality evening.',
    '歌舞伎町的隐秘酒廊。在沉稳的成人空间中度过高品质的时光。',
    30,'lounge','東京都新宿区歌舞伎町1-2-3','https://maps.google.com/?q=Kabukicho+Shinjuku','19:00 - 24:00','不定休','03-1234-0002','https://line.me/R/ti/p/@kohaku','https://instagram.com/kohaku_kabukicho','',20000,50000,'¥8,000','15%','Cash, VISA, Master',1,1,0,1,1,18,1,2);
  insStore.run(3,'銀座 クラブ ルミエール','Club LUMIERE Ginza','LUMIERE俱乐部 银座',
    '銀座の格式高い会員制クラブ。ビジネス接待や特別な夜に。',
    'A prestigious members club in Ginza, perfect for business entertainment and special nights.',
    '银座的高级会员制俱乐部。适合商务接待和特别的夜晚。',
    50,'cabaret','東京都中央区銀座8-5-6','https://maps.google.com/?q=Ginza+Tokyo','20:00 - 01:00','土日祝','03-1234-0003','https://line.me/R/ti/p/@lumiere','','',50000,150000,'¥20,000','25%','VISA, Master, AMEX, JCB',1,1,1,1,1,30,1,3);
  insStore.run(4,'クラブ ネオン 渋谷','Club NEON Shibuya','NEON俱乐部 涩谷',
    '渋谷のカジュアルでフレンドリーなクラブ。初めての方にもおすすめ。',
    'A casual, friendly club in Shibuya. Great for first-timers.',
    '涩谷轻松友好的俱乐部。推荐初次体验的客人。',
    300,'club','東京都渋谷区道玄坂2-10-7','https://maps.google.com/?q=Shibuya+Tokyo','19:00 - 25:00','年中無休','03-1234-0004','','https://instagram.com/neon_shibuya','',15000,40000,'¥6,000','10%','Cash, VISA',1,1,0,1,0,20,0,4);
  insStore.run(5,'上野 スカイラウンジ','Ueno Sky Lounge','上野天空酒廊',
    '上野の夜景を望むスカイラウンジ。リーズナブルに楽しめる。',
    'A sky lounge overlooking Ueno. Affordable luxury with a view.',
    '可以眺望上野夜景的天空酒廊。价格实惠。',
    220,'lounge','東京都台東区上野4-1-2','https://maps.google.com/?q=Ueno+Tokyo','18:00 - 24:00','月曜','03-1234-0005','','','',10000,30000,'¥5,000','10%','Cash',1,0,1,0,1,12,0,5);
  insStore.run(6,'池袋 クラブ ミラージュ','Club MIRAGE Ikebukuro','MIRAGE俱乐部 池袋',
    '池袋の人気クラブ。元気なキャストと楽しい夜を。',
    'A popular club in Ikebukuro with a lively cast.',
    '池袋的人气俱乐部。与活泼的公关共度欢乐夜晚。',
    260,'club','東京都豊島区西池袋1-20-5','https://maps.google.com/?q=Ikebukuro+Tokyo','19:00 - 01:00','年中無休','03-1234-0006','','','',12000,35000,'¥6,000','15%','Cash, VISA, Master',1,1,1,1,1,22,0,6);

  const insCast = db.prepare(`INSERT INTO casts (store_id,name,display_name,photo,photos,hue,profile_ja,profile_en,profile_zh,height,hobbies,favorites,languages,english_ok,chinese_ok,recommend_ja,recommend_en,recommend_zh,sns_instagram,is_popular,sort_order,status,bust,birthplace,style_type,alcohol,skill,face,body_style,hair) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  insCast.run(1,'美咲','MISAKI','','[]',330,'六本木店No.1。英語ペラペラで海外のお客様に大人気。','No.1 at Roppongi. Fluent in English and loved by international guests.','六本木店No.1。英语流利，深受海外客人喜爱。',162,'旅行・ワイン','シャンパン','ja,en',1,0,'英語OK! 笑顔が素敵な人気キャスト','English OK! Beloved for her smile','会说英语！以笑容著称的人气公关','https://instagram.com/misaki',1,1,'published','D','関東','綺麗','強い','話し上手','綺麗系','スレンダー','ロング');
  insCast.run(1,'麗奈','REINA','','[]',320,'中国語対応可能。落ち着いた大人の魅力。','Speaks Chinese. A calm, mature charm.','会中文。成熟稳重的魅力。',158,'カラオケ','日本酒','ja,zh',0,1,'中国語OKのおすすめキャスト','Recommended: Chinese OK','推荐：会中文','',1,2,'published','C','関東','セクシー','飲む','聞き上手','クール系','普通','ミディアム');
  insCast.run(1,'あんな','ANNA','','[]',340,'明るく元気なムードメーカー。','A bright, cheerful mood-maker.','开朗活泼的气氛担当。',160,'ダンス','カクテル','ja',0,0,'ノリの良さNo.1','Best energy in the club','气氛最好的公关','',0,3,'published','B','関東','ギャル','強い','盛り上げ上手','可愛い系','普通','ミディアム');
  insCast.run(2,'さくら','SAKURA','','[]',350,'歌舞伎町の癒やし系。英語勉強中。','The soothing presence of Kabukicho. Studying English.','歌舞伎町的治愈系。正在学习英语。',155,'読書','紅茶','ja',0,0,'優しい接客でリピート多数','Gentle service, many repeat guests','服务温柔，回头客众多','',1,1,'published','C','関東','童顔','飲めない','聞き上手','癒やし系','スレンダー','ロング');
  insCast.run(2,'りん','RIN','','[]',10,'元モデルのスタイル抜群キャスト。','Former model with stunning style.','前模特，身材出众。',168,'ヨガ','ワイン','ja,en',1,0,'スタイル抜群!','Amazing style','身材超棒！','',1,2,'published','D','関東','綺麗','飲む','接待上手','綺麗系','モデル体型','ロング');
  insCast.run(3,'ゆり','YURI','','[]',45,'銀座の高級感あふれるキャスト。英語・中国語OK。','Elegant Ginza cast. English & Chinese OK.','银座的高贵公关。会英语和中文。',163,'ゴルフ','シャンパン','ja,en,zh',1,1,'トリリンガルの高級キャスト','Trilingual premium cast','会三种语言的高级公关','',1,1,'published','D','関東','綺麗','飲む','ゴルフ','綺麗系','スレンダー','ミディアム');
  insCast.run(4,'もも','MOMO','','[]',300,'渋谷の元気印!英語OK。','Shibuya’s bundle of energy! English OK.','涩谷的元气担当！会英语。',157,'ショッピング','スイーツ','ja,en',1,0,'初めての方におすすめ','Great for first-timers','推荐初次体验的客人','',1,1,'published','F','関西','ギャル','強い','盛り上げ上手','可愛い系','グラマー','ボブ');
  insCast.run(6,'なな','NANA','','[]',260,'池袋の人気者。中国語対応。','Ikebukuro favorite. Chinese OK.','池袋的人气公关。会中文。',159,'アニメ','焼酎','ja,zh',0,1,'中国語OK','Chinese OK','会中文','',1,1,'published','C','海外','ハーフ顔','飲む','話し上手','ハーフ系','普通','ショート');
  /* テスト用仮画像 (Cloudinaryの公式サンプル画像を使用・管理画面から差替え可能) */
  const DP = 'https://res.cloudinary.com/demo/image/upload/w_900,h_620,c_fill/';
  const S1 = JSON.stringify([DP + 'sample.jpg', DP + 'sample2.jpg', DP + 'samples/food/spices.jpg']);
  const S2 = JSON.stringify([DP + 'samples/landscapes/beach-boat.jpg', DP + 'sample.jpg', DP + 'samples/food/dessert.jpg']);
  const S3 = JSON.stringify([DP + 'samples/landscapes/nature-mountains.jpg', DP + 'samples/food/pot-mussels.jpg', DP + 'sample2.jpg']);
  const C1 = JSON.stringify([DP + 'sample.jpg', DP + 'samples/animals/cat.jpg', DP + 'samples/people/bicycle.jpg', DP + 'sample2.jpg']);
  const C2 = JSON.stringify([DP + 'sample2.jpg', DP + 'samples/people/smiling-man.jpg', DP + 'samples/food/spices.jpg']);
  db.prepare("UPDATE stores SET images=? WHERE id IN (1,2)").run(S1);
  db.prepare("UPDATE stores SET images=? WHERE id IN (3,4)").run(S2);
  db.prepare("UPDATE stores SET images=? WHERE id IN (5,6)").run(S3);
  [1,2,3].forEach(i => db.prepare("UPDATE casts SET photos=? WHERE id=?").run(C1, i));
  [4,5,6,7,8].forEach(i => db.prepare("UPDATE casts SET photos=? WHERE id=?").run(C2, i));
  db.prepare("UPDATE events SET image=?").run(DP + 'samples/landscapes/beach-boat.jpg');
  db.prepare("UPDATE coupons SET image=?").run(DP + 'samples/food/dessert.jpg');

  const insReview = db.prepare(`INSERT INTO reviews (store_id,author_name,rating,rating_service,rating_atmosphere,rating_price,rating_cast,rating_foreigner,title,body,visit_date,language,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  insReview.run(1,'Michael (USA)',5,5,5,4,5,5,'Amazing night in Roppongi!','Staff spoke perfect English and made everything easy. The girls were friendly and the atmosphere was luxurious. Highly recommended for foreigners!', '2026-08-10','en','approved');
  insReview.run(1,'王先生 (中国)',5,5,4,4,5,5,'非常棒的地方','工作人员会说中文，沟通完全没有问题。环境很高级，下次还会再来。','2026-08-05','zh','approved');
  insReview.run(1,'田中太郎',4,4,5,3,4,4,'落ち着いた高級店','六本木の中でも落ち着いた雰囲気。料金はやや高めですが納得のクオリティ。','2026-07-28','ja','approved');
  insReview.run(2,'David (UK)',4,4,4,4,5,4,'Hidden gem in Kabukicho','Cozy lounge with a relaxed vibe. SAKURA was wonderful. A bit hard to find but worth it.','2026-08-12','en','approved');
  insReview.run(3,'James (Australia)',5,5,5,3,5,5,'True Ginza luxury','Expensive but absolutely worth it. YURI spoke three languages and the service was impeccable.','2026-08-01','en','approved');
  insReview.run(4,'Kevin (Korea)',4,4,4,5,4,4,'Fun and casual','Good prices and friendly staff. MOMO was super fun to talk with. Great for first-timers.','2026-08-15','en','approved');

  const insEvent = db.prepare(`INSERT INTO events (store_id,title_ja,title_en,title_zh,desc_ja,desc_en,desc_zh,event_date,start_time,end_time,hue,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const today = new Date().toISOString().slice(0,10);
  const week = new Date(Date.now()+5*86400000).toISOString().slice(0,10);
  insEvent.run(1,'今夜限定シャンパンナイト','Tonight Only: Champagne Night','今晚限定香槟之夜','今夜だけの特別シャンパンイベント。','Special champagne event, tonight only.','今晚限定的特别香槟活动。',today,'20:00','01:00',280,'published');
  insEvent.run(2,'ゲストDJナイト','Guest DJ Night','嘉宾DJ之夜','人気DJが登場するスペシャルナイト。','A special night with a popular guest DJ.','人气DJ登场的特别之夜。',today,'21:00','24:00',200,'published');
  insEvent.run(3,'バースデーイベント','Birthday Event','生日活动','今週末はYURIのバースデーイベント!','This weekend: YURI’s birthday event!','本周末是YURI的生日活动！',week,'20:00','01:00',45,'published');

  const insCoupon = db.prepare(`INSERT INTO coupons (store_id,title_ja,title_en,title_zh,desc_ja,desc_en,desc_zh,conditions_ja,conditions_en,conditions_zh,code,valid_until,hue,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const until = new Date(Date.now()+30*86400000).toISOString().slice(0,10);
  insCoupon.run(1,'初回来店 10%OFF','First Visit 10% OFF','首次光临9折','初めてのご来店で総額10%OFF。','10% off your total bill on your first visit.','首次光临，总消费9折。','初回来店の方限定','First-time visitors only','仅限首次光临的客人','WELCOME10',until,45,'published');
  insCoupon.run(2,'テーブルチャージ無料','Free Table Charge','免台费','クーポン提示でテーブルチャージ無料。','Show this coupon for a free table charge.','出示此券可免台费。','1組1回限り','Once per group','每组限用一次','FREETABLE',until,30,'published');
  insCoupon.run(4,'シャンパン1本サービス','Free Bottle of Champagne','赠送香槟一瓶','3名様以上のご来店でシャンパン1本サービス。','Free champagne bottle for groups of 3+.','3人以上光临赠送香槟一瓶。','3名様以上','Groups of 3 or more','3人以上','CHAMPAGNE',until,300,'published');

  const insBlog = db.prepare(`INSERT INTO blogs (slug,category,title_ja,title_en,title_zh,body_ja,body_en,body_zh,seo_title,seo_description,hue,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  insBlog.run('tokyo-nightlife-beginners-guide','Tokyo Nightlife','東京ナイトライフ入門ガイド','Tokyo Nightlife: A Beginner’s Guide','东京夜生活入门指南',
    '初めて東京の夜を楽しむ方へ。キャバクラの基本システム、料金、マナーを解説します。\n\n■ キャバクラとは\nキャストとお酒を楽しむ日本独自の夜遊びです。\n\n■ 料金システム\nセット料金+チャージ+税金・サービス料が基本です。',
    'A guide for first-timers in Tokyo at night: how clubs work, pricing, and etiquette.\n\n■ What is a club?\nA uniquely Japanese nightlife experience where you drink and chat with hostesses.\n\n■ Pricing\nSet fee + table charge + tax/service is standard.',
    '为第一次体验东京夜生活的客人准备的指南：俱乐部的基本制度、价格和礼仪。\n\n■ 什么是俱乐部\n与公关一起喝酒聊天的日本特色夜生活。\n\n■ 收费制度\n基本为套餐费+台费+税费/服务费。',
    'Tokyo Nightlife Beginner Guide | Tokyo Nightlife Guide','Learn how Japanese clubs work: pricing, etiquette and tips for foreigners.',210,'published');
  insBlog.run('best-clubs-roppongi','Roppongi','六本木おすすめクラブ5選','Best 5 Clubs in Roppongi','六本木推荐俱乐部5选',
    '外国人におすすめの六本木クラブを厳選しました。\n\n1. Club VELVET — 英語OKの高級店\n2. ...',
    'Our handpicked clubs in Roppongi for international guests.\n\n1. Club VELVET — luxury, English OK\n2. ...',
    '精选适合外国客人的六本木俱乐部。\n\n1. Club VELVET — 高级店，会英语\n2. ...',
    'Best Clubs in Roppongi | Tokyo Nightlife Guide','Top clubs in Roppongi for foreigners, with English support.',45,'published');
  insBlog.run('how-to-enjoy-japanese-clubs','How to Enjoy','日本のクラブの楽しみ方','How to Enjoy Japanese Clubs','如何享受日本俱乐部',
    '予約から会計まで、日本のクラブの流れを説明します。\n\n1. 予約 or 直接来店\n2. 席に案内\n3. キャストと会話を楽しむ\n4. 会計',
    'From reservation to payment: the flow of a Japanese club night.\n\n1. Reserve or walk in\n2. Get seated\n3. Chat with the cast\n4. Pay the bill',
    '从预约到结账，介绍日本俱乐部的流程。\n\n1. 预约或直接到店\n2. 入座\n3. 与公关聊天\n4. 结账',
    'How to Enjoy Japanese Clubs | Tokyo Nightlife Guide','Step-by-step guide to enjoying clubs in Japan.',320,'published');

  /* admin + demo accounts */
  const insUser = db.prepare('INSERT INTO users (name,email,password_hash,country,language,role,store_id,cast_id) VALUES (?,?,?,?,?,?,?,?)');
  insUser.run('Administrator','admin@tng.jp',hashPassword(process.env.ADMIN_INITIAL_PASSWORD || 'admin123'),'JP','ja','admin',null,null);
  insUser.run('Demo User','user@tng.jp',hashPassword('user123'),'US','en','user',null,null);
  insUser.run('VELVET Club Admin','club1@tng.jp',hashPassword('club123'),'JP','ja','store',1,null);
  insUser.run('KOHAKU Club Admin','club2@tng.jp',hashPassword('club123'),'JP','ja','store',2,null);
  insUser.run('MISAKI (Cast)','cast1@tng.jp',hashPassword('cast123'),'JP','ja','cast',1,1);

  const insSet = db.prepare('INSERT INTO settings (key,value) VALUES (?,?)');
  [['site_name','Tokyo Nightlife Guide'],['site_name_ja','東京ナイトライフガイド'],['site_name_zh','东京夜生活指南'],
   ['color_primary','#c9a227'],['color_bg','#0a0a0a'],['seo_title','Tokyo Nightlife Guide | Find the Best Clubs in Tokyo'],
   ['seo_description','Discover the best clubs & nightlife in Tokyo. English & Chinese support. Roppongi, Shinjuku, Ginza and more.'],
   ['sns_instagram',''],['sns_x',''],['line_url','']
  ].forEach(s => insSet.run(...s));

  console.log('Seed complete.');
}

/* ---------- migration: 旧ジャンル値→新体系 (冪等・既存データ互換) ---------- */
db.exec("UPDATE stores SET genre='cabaret' WHERE genre IN ('cabaret','cabaret')");
db.exec("UPDATE stores SET genre='club' WHERE genre='casual'");

/* V6 migrations: アカウント(cast_id/must_change_pw) + キャスト誕生月 */
addCol('users','cast_id','INTEGER');
addCol('users','must_change_pw','INTEGER DEFAULT 0');
addCol('casts','birth_month','INTEGER');

/* V4 migrations (冪等・既存データ保持) */
db.exec("UPDATE casts SET birthplace='関東' WHERE birthplace IN ('東京','神奈川','埼玉','千葉')");
db.exec("UPDATE casts SET birthplace='関西' WHERE birthplace IN ('大阪','京都','兵庫')");
db.exec("UPDATE casts SET style_type='綺麗' WHERE style_type IN ('清楚','モデル','お姉さん')");
db.exec("UPDATE casts SET style_type='童顔' WHERE style_type IN ('可愛い','癒やし')");
db.exec("UPDATE casts SET alcohol='飲む' WHERE alcohol='普通'");
db.exec("UPDATE casts SET alcohol='飲めない' WHERE alcohol='弱い'");
db.exec("UPDATE casts SET skill='接待上手' WHERE skill IN ('ベテラン','経験者')");
db.exec("UPDATE casts SET skill='話し上手' WHERE skill IN ('初心者','未経験')");
db.exec("UPDATE casts SET hair='ミディアム' WHERE hair='ボブ'");
db.exec("UPDATE casts SET bust='B' WHERE bust='〜79'");
db.exec("UPDATE casts SET bust='C' WHERE bust='80〜84'");
db.exec("UPDATE casts SET bust='D' WHERE bust='85〜89'");
db.exec("UPDATE casts SET bust='F' WHERE bust='90〜94'");
db.exec("UPDATE casts SET bust='H以上' WHERE bust='95〜'");
db.exec("UPDATE messages SET conversation_id='u'||user_id||'-c'||cast_id WHERE conversation_id IS NULL AND cast_id IS NOT NULL");
db.exec("UPDATE messages SET conversation_id='u'||user_id||'-s'||store_id WHERE conversation_id IS NULL AND store_id IS NOT NULL");

/* One-time, fill-only update for Bijin Chaya Roppongi's verified official cast roster. */
function applyBijinChayaOfficialCastUpdate(db) {
  const roster = [
  [71, "もも", "https://img.fankura.com/img/t1w600h450/z8/xu/z8xuZmFZa16a_6_2005101.jpg"],
  [110, "ゆな", "https://img.fankura.com/img/t1w600h450/OL/F9/OLF9HfnAQHdf_6_2295535.jpg"],
  [111, "ゆい", "https://img.fankura.com/img/t1w600h450/Nl/ge/NlgevlLINW4R_6_1937673.jpg"],
  [112, "れん", "https://img.fankura.com/img/t1w600h450/T5/xN/T5xNHn4ZpddV_6_2034793.jpg"],
  [113, "りな", "https://img.fankura.com/img/t1w600h450/57/Pg/57PgY4nwn64G_6_2137029.jpg"],
  [114, "はな", "https://img.fankura.com/img/t1w600h450/9C/8I/9C8Iw87lQN1A_6_2246325.jpg"],
  [115, "あすな", "https://img.fankura.com/img/t1w600h450/Oj/Qw/OjQwiKOOH8Q1_6_2137042.jpg"],
  [116, "星花", "https://img.fankura.com/img/t1w600h450/EG/hs/EGhsiPuLvAog_6_1938400.jpg"],
  [117, "しずく", "https://img.fankura.com/img/t1w600h450/6Z/5q/6Z5qj6NwFMif_6_2034916.jpg"],
  [118, "ゆきの", "https://img.fankura.com/img/t1w600h450/lI/OH/lIOHM5lUteX7_6_1937565.jpg"],
  [119, "いちか", "https://img.fankura.com/img/t1w600h450/aV/Zu/aVZu4lDQ4zxK_6_2005545.jpg"],
  [120, "いよ", "https://img.fankura.com/img/t1w600h450/An/Ad/AnAd26VMAeNA_6_1937918.jpg"],
  [121, "りこ", "https://img.fankura.com/img/t1w600h450/Za/BH/ZaBHlt8Mwhq3_6_1985993.jpg"],
  [122, "せら", "https://img.fankura.com/img/t1w600h450/ci/6f/ci6fyN15J7UC_6_1938349.jpg"],
  [123, "さり", "https://img.fankura.com/img/t1w600h450/sy/cr/sycr1qVnD1xZ_6_2137050.jpg"],
  [124, "さくら", "https://img.fankura.com/img/t1w600h450/Iv/Uq/IvUqAgTuQtXm_6_2228355.jpg"],
  [125, "るな", "https://img.fankura.com/img/t1w600h450/BX/Pv/BXPvYOwhhZ03_6_2007353.jpg"],
  [126, "つき", "https://img.fankura.com/img/t1w600h450/53/nD/53nDxh7Vvx6d_6_2265456.jpg"]
];
  const key = 'bijin_chaya_roppongi_official_cast_20261213';
  db.exec('CREATE TABLE IF NOT EXISTS tng_content_updates (key TEXT PRIMARY KEY)');
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const store = db.prepare('SELECT name_ja FROM stores WHERE id = 12').get();
    if (!store || !/^美人茶屋\s*六本木$/.test(store.name_ja)) return;
    const find = db.prepare("SELECT name FROM casts WHERE id = ? AND store_id = 12 AND status = 'published'");
    if (!roster.every(([id, name]) => find.get(id)?.name === name)) return;
    const photo = db.prepare("UPDATE casts SET photo = ? WHERE id = ? AND store_id = 12 AND name = ? AND TRIM(COALESCE(photo, '')) = ''");
    for (const [id, name, url] of roster) photo.run(url, id, name);
    db.prepare(`UPDATE casts SET
      birth_month = CASE WHEN COALESCE(birth_month,0) = 0 THEN 2 ELSE birth_month END,
      height = CASE WHEN COALESCE(height,0) = 0 THEN 166 ELSE height END,
      hobbies = COALESCE(NULLIF(TRIM(hobbies),''), 'ダンス'),
      profile_ja = COALESCE(NULLIF(TRIM(profile_ja),''), ?),
      profile_en = COALESCE(NULLIF(TRIM(profile_en),''), ?),
      profile_zh = COALESCE(NULLIF(TRIM(profile_zh),''), ?)
      WHERE id = 71 AND store_id = 12 AND name = 'もも'`).run(
      '趣味はダンス。ピアノが得意で、カラオケとお寿司が好きです。',
      'Momo enjoys dancing and karaoke, plays the piano, and loves sushi.',
      'Momo 平时喜欢跳舞和唱卡拉 OK，也擅长弹钢琴，喜欢吃寿司。');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyBijinChayaOfficialCastUpdate(db);

/* Fill-only, one-time update from verified venue rosters and profile pages. */
function applyVerifiedCastRefresh20261213(db) {
  const photos = [
    [13,176,"せな","https://img.fankura.com/img/t1w400h300/HV/wM/HVwM98a6kSwr_6_2362781.jpg"],
    [13,177,"のあ","https://img.fankura.com/img/t1w400h300/PM/ND/PMND7g52Gef6_6_2362779.jpg"],
    [13,178,"みりあ","https://img.fankura.com/img/t1w400h300/5b/ed/5bedM8xuB2W7_6_2362778.jpg"],
    [13,179,"さき","https://img.fankura.com/img/t1w400h300/Ts/CS/TsCSAeellB8l_6_2362780.jpg"],
    [13,180,"まこと","https://img.fankura.com/img/t1w400h300/7W/Si/7WSi1xg9JN7i_6_2362777.jpg"],
    [13,181,"るか","https://img.fankura.com/img/t1w400h300/vp/DB/vpDBZkcuoKRR_6_2362775.jpg"],
    [13,182,"もあ","https://img.fankura.com/img/t1w400h300/T9/qT/T9qTZiTAA0a0_6_2362782.jpg"],
    [13,183,"りん","https://img.fankura.com/img/t1w400h300/qz/KM/qzKMY0XejsbQ_5_773027.jpg"],
    [13,184,"みあ","https://img.fankura.com/img/t1w400h300/81/yu/81yuJfEzrTxT_6_2362774.jpg"],
    [13,185,"みらい","https://img.fankura.com/img/t1w400h300/5Z/R0/5ZR0YFyvUJB1_6_2362773.jpg"],
    [13,186,"あいり","https://img.fankura.com/img/t1w400h300/ux/BL/uxBLYkGpvdZH_6_2362772.jpg"],
    [13,187,"さや","https://img.fankura.com/img/t1w400h300/Rq/EF/RqEFUAP88YGE_6_2362771.jpg"],
    [13,188,"みよ","https://img.fankura.com/img/t1w400h300/94/UK/94UKD9x0HOus_6_2362770.jpg"],
    [13,189,"かれん","https://img.fankura.com/img/t1w400h300/CK/mv/CKmvHCYbXZKy_6_2362783.jpg"],
    [13,190,"れいな","https://img.fankura.com/img/t1w400h300/Bs/FC/BsFCBUl8joeo_5_773028.jpg"],
    [13,191,"こまち","https://img.fankura.com/img/t1w400h300/i9/Ht/i9Ht8u0yP3Wc_6_2362768.jpg"],
    [13,192,"ゆい","https://img.fankura.com/img/t1w400h300/NB/4O/NB4OOgFmMQLR_6_2362766.jpg"],
    [13,193,"もも","https://img.fankura.com/img/t1w400h300/M7/NF/M7NFlkYirYtL_6_2362765.jpg"],
    [13,195,"なつめ","https://img.fankura.com/img/t1w400h300/WO/Nw/WONwmAfPOd2G_6_2362763.jpg"],
    [13,197,"みみ","https://img.fankura.com/img/t1w400h300/aq/QA/aqQALnFr9H8d_6_2362762.jpg"],
    [13,198,"しおん","https://img.fankura.com/img/t1w400h300/pE/FS/pEFSIe4pnGef_6_2362761.jpg"],
    [13,200,"かりな","https://img.fankura.com/img/t1w400h300/Ly/RK/LyRKSEMchIcS_6_2362760.jpg"],
    [13,201,"ことり","https://img.fankura.com/img/t1w400h300/53/P3/53P39a7EFxDP_6_2362759.jpg"],
    [13,202,"ふたば","https://img.fankura.com/img/t1w400h300/m5/Cg/m5CgsWxNccvQ_6_2412478.jpg"],
    [13,203,"すみれ","https://img.fankura.com/img/t1w400h300/lk/E9/lkE9z8bwo2yI_6_2412472.jpg"],
    [13,204,"ひより","https://img.fankura.com/img/t1w400h300/FU/C1/FUC14mrHNs8S_6_2362756.jpg"],
    [13,205,"とも","https://img.fankura.com/img/t1w400h300/0F/uf/0FufsZnXLB0C_6_2362755.jpg"],
    [13,206,"かな","https://img.fankura.com/img/t1w400h300/SI/X4/SIX4HkZ947D8_6_2362754.jpg"],
    [13,207,"まりな","https://img.fankura.com/img/t1w400h300/bQ/Gs/bQGsdnhLqV35_6_2362753.jpg"],
    [13,208,"まいか","https://img.fankura.com/img/t1w400h300/q0/9C/q09CLMqBoIjT_6_2362752.jpg"],
    [13,209,"もか","https://img.fankura.com/img/t1w400h300/Sm/ir/SmirrwItNiks_6_2362751.jpg"],
    [6,221,"はな","https://img.fankura.com/img/t1w400h300/n6/Xb/n6Xb2UPSqbUJ_6_1878259.jpg"],
    [6,222,"ゆみは","https://img.fankura.com/img/t1w400h300/s4/XP/s4XP8n6sFtl4_6_1878281.jpg"],
    [6,223,"しずく","https://img.fankura.com/img/t1w400h300/xe/II/xeIIKAL46VpV_6_1878270.jpg"],
    [6,224,"みなみ","https://img.fankura.com/img/t1w400h300/8h/wg/8hwgKTVwhqLm_6_1878268.jpg"],
    [6,225,"ゆか","https://img.fankura.com/img/t1w400h300/XD/jq/XDjqXXiaLNFw_6_1878267.jpg"],
    [6,226,"るな","https://img.fankura.com/img/t1w400h300/c1/Rt/c1Rtje7WqJ7a_6_1941871.jpg"],
    [6,227,"あむ","https://img.fankura.com/img/t1w400h300/ZZ/cG/ZZcGXlESsm94_6_2073854.jpg"],
    [6,232,"りのん","https://img.fankura.com/img/t1w400h300/2N/pb/2Npb8cpqrjkg_6_2141874.jpg"],
    [6,233,"まなか","https://img.fankura.com/img/t1w400h300/iK/UL/iKUL6z9Pt5Lr_6_2141877.jpg"],
    [6,234,"むぎ","https://img.fankura.com/img/t1w400h300/ZM/5R/ZM5R6SBfAT69_6_2141878.jpg"],
    [6,235,"しゅう","https://img.fankura.com/img/t1w400h300/ND/v5/NDv5T83ETNCJ_6_2141879.jpg"],
    [6,236,"うむ","https://img.fankura.com/img/t1w400h300/2b/Yy/2bYywJ9vCx4O_6_2213076.jpg"],
    [6,237,"れおな","https://img.fankura.com/img/t1w400h300/N1/ks/N1ksCkD12HCF_6_2213080.jpg"],
    [6,238,"まいか","https://img.fankura.com/img/t1w400h300/ZZ/yo/ZZyoorTS6BzB_6_2213082.jpg"],
    [6,240,"あきな","https://img.fankura.com/img/t1w400h300/SQ/lh/SQlhIJ3nio0S_6_2311391.jpg"],
    [6,241,"あいり","https://img.fankura.com/img/t1w400h300/Ql/L8/QlL8dKJj9f7E_6_2311400.jpg"],
    [6,243,"ねね","https://img.fankura.com/img/t1w400h300/J2/i4/J2i45OHFvBiG_6_2311408.jpg"],
    [6,244,"まりえ","https://img.fankura.com/img/t1w400h300/FU/c6/FUc6E6BSbMaD_6_2311409.jpg"],
    [6,245,"みお","https://img.fankura.com/img/t1w400h300/wa/Y5/waY54Aj1b8ek_6_2311411.jpg"],
    [6,246,"あゆ","https://img.fankura.com/img/t1w400h300/5z/CQ/5zCQf3YRN6wp_6_2311414.jpg"],
    [6,247,"ひかり","https://img.fankura.com/img/t1w400h300/fj/9G/fj9G1DhJome9_6_2311415.jpg"],
    [6,248,"しゅうか","https://img.fankura.com/img/t1w400h300/6H/et/6HetkbS4HjSa_6_2311416.jpg"],
    [6,249,"らら","https://img.fankura.com/img/t1w400h300/LO/Bw/LOBwgB2ThfhC_6_2398177.jpg"],
    [6,250,"りな","https://img.fankura.com/img/t1w400h300/2V/Hh/2VHh74Dx7S0A_6_2311419.jpg"],
    [6,251,"ゆき","https://img.fankura.com/img/t1w400h300/zw/nA/zwnAcy3nFKZg_6_2347364.jpg"],
    [6,252,"まりな","https://img.fankura.com/img/t1w400h300/FS/PV/FSPV83TmqbmO_6_2347369.jpg"],
    [6,253,"りりか","https://img.fankura.com/img/t1w400h300/vs/A9/vsA9b8ShW8xZ_6_2347372.jpg"],
    [6,256,"あや","https://img.fankura.com/img/t1w400h300/38/KD/38KD7bJr3eO6_6_1878164.jpg"],
    [6,257,"まりあ","https://img.fankura.com/img/t1w400h300/Xs/zG/XszGTPZNXXRG_6_2380326.jpg"],
    [6,258,"もえ","https://img.fankura.com/img/t1w400h300/LQ/hN/LQhNKRel7PZ3_6_1878167.jpg"],
    [6,259,"りあ","https://img.fankura.com/img/t1w400h300/OT/K7/OTK7Rm1Himzj_6_1878172.jpg"],
    [6,260,"あさみ","https://img.fankura.com/img/t1w400h300/wH/92/wH92In2Nz7Si_6_1878173.jpg"],
    [6,261,"ゆあ","https://img.fankura.com/img/t1w400h300/tc/6i/tc6ie5YKujUQ_6_1878181.jpg"],
    [6,262,"みつ","https://img.fankura.com/img/t1w400h300/CT/4O/CT4OtlBitV5Y_6_1878185.jpg"],
    [6,263,"もな","https://img.fankura.com/img/t1w400h300/DL/Mp/DLMpHRjqd6WX_6_1878247.jpg"],
    [6,264,"ゆりあ","https://img.fankura.com/img/t1w400h300/fX/76/fX76F4OyGRKe_6_1878250.jpg"],
    [6,265,"れいな","https://img.fankura.com/img/t1w400h300/3c/7W/3c7W28m35TgZ_6_1878251.jpg"],
    [6,266,"さくら","https://img.fankura.com/img/t1w400h300/HP/FL/HPFLgn7shJGk_6_1878252.jpg"],
    [6,267,"はるか","https://img.fankura.com/img/t1w400h300/kH/7L/kH7LbXeWPr1z_6_1878257.jpg"],
    [13,210,"ふうか","https://img.fankura.com/img/t1w600h450/iC/Qw/iCQwSyFBK4J7_6_2408350.jpg"],
    [13,211,"みか","https://img.fankura.com/img/t1w400h300/Iz/jX/IzjXCJijraMj_6_2408347.jpg"],
    [13,212,"ゆめ","https://img.fankura.com/img/t1w600h450/8T/h7/8Th7D5umRaeF_6_2408344.jpg"],
    [13,213,"しずく","https://img.fankura.com/img/t1w600h450/CM/Fm/CMFmAuYnTlCJ_6_2408341.jpg"],
    [13,214,"そら","https://img.fankura.com/img/t1w600h450/QT/Sy/QTSyfe4yX4Zg_6_2408338.jpg"],
    [13,215,"ゆら","https://img.fankura.com/img/t1w600h450/Qm/jP/QmjPqdtzO5zL_6_2408335.jpg"],
    [13,216,"すい","https://img.fankura.com/img/t1w400h300/m6/eI/m6eI5KY7j8KM_6_2408331.jpg"]
  ];
  const bios = [
    [11,279,"はる",161,null,"料理、写真、カフェ巡り、旅行","普通","料理や写真、カフェ巡り、旅が好きです。","Haru enjoys cooking, photography, visiting cafés, and traveling.","Haru 喜欢做饭、摄影、探访咖啡馆和旅行。"],
    [13,214,"そら",161,2,"動物の動画を見る",null,"動物の動画を見るのが好きです。","Sora enjoys watching animal videos.","Sora 喜欢看动物视频。"]
  ];
  const key = 'verified_cast_refresh_xee_muserva_zoo_20261213';
  db.exec('CREATE TABLE IF NOT EXISTS tng_content_updates (key TEXT PRIMARY KEY)');
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const store = db.prepare('SELECT name_ja FROM stores WHERE id = ?');
    if (store.get(6)?.name_ja !== 'XEE（ジー）' ||
        store.get(11)?.name_ja !== 'ミュゼルヴァ 六本木（MUSERVA ROPPONGI）' ||
        store.get(13)?.name_ja !== 'ZOO 東京（ズー東京）') return;
    const find = db.prepare("SELECT 1 FROM casts WHERE id = ? AND store_id = ? AND name = ? AND status = 'published'");
    if (!photos.concat(bios).every(([s,i,n]) => find.get(i,s,n))) return;
    const putPhoto = db.prepare("UPDATE casts SET photo = ? WHERE store_id = ? AND id = ? AND name = ? AND TRIM(COALESCE(photo,'')) = ''");
    for (const [s,i,n,url] of photos) putPhoto.run(url,s,i,n);
    const putBio = db.prepare(`UPDATE casts SET
      height = CASE WHEN COALESCE(height,0)=0 THEN COALESCE(?,height) ELSE height END,
      birth_month = CASE WHEN COALESCE(birth_month,0)=0 THEN COALESCE(?,birth_month) ELSE birth_month END,
      hobbies = COALESCE(NULLIF(TRIM(hobbies),''), ?, hobbies),
      body_style = COALESCE(NULLIF(TRIM(body_style),''), ?, body_style),
      profile_ja = COALESCE(NULLIF(TRIM(profile_ja),''), ?),
      profile_en = COALESCE(NULLIF(TRIM(profile_en),''), ?),
      profile_zh = COALESCE(NULLIF(TRIM(profile_zh),''), ?)
      WHERE store_id = ? AND id = ? AND name = ?`);
    for (const [s,i,n,h,m,hobby,body,ja,en,zh] of bios) putBio.run(h,m,hobby,body,ja,en,zh,s,i,n);
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyVerifiedCastRefresh20261213(db);

/* One-time addition from the official Club Lalah Roppongi website. */
function addOfficialLalahRoppongi(db) {
  const key = 'official_lalah_roppongi_store_20261213';
  const venue = {
  "name_ja": "ララァ 六本木（Club Lalah）",
  "name_en": "Club Lalah Roppongi",
  "name_zh": "六本木 Club Lalah（拉拉）",
  "desc_ja": "六本木駅から徒歩約1分。地下1階と1階に広がり、1階にはLEDが彩る「ブラックホール」、金色の天井が印象的な「サン」、鏡と白大理石を使った「シリウス」があります。メインルームの基本セットは60分16,500円から（税込・サービス料別）。個室は2名様から。来店・個室のご相談はTNGへ。",
  "desc_en": "About a minute’s walk from Roppongi Station, Club Lalah spans the basement and ground floor. Its rooms include the LED-lit Black Hole, the gold-ceilinged Sun, and Sirius, with mirrors and white marble. A 60-minute main-room set starts at ¥16,500 per person, including tax and excluding service. Private rooms are for two or more guests. Contact TNG for visit or private-room inquiries.",
  "desc_zh": "从六本木站步行约1分钟。店内分为地下一层和一层，设有以LED灯光为特色的「Black Hole」、金色天花板的「Sun」以及采用镜面和白色大理石的「Sirius」。主厅60分钟套餐每位16,500日元起（含税，服务费另计）。独立包厢限两位或以上宾客使用。到店与包厢安排请咨询TNG。",
  "genre": "cabaret",
  "address": "東京都港区六本木3-13-14 ゴトウビルディング3rd B1F-1F",
  "google_map_url": "https://maps.google.com/?q=%E6%9D%B1%E4%BA%AC%E9%83%BD%E6%B8%AF%E5%8C%BA%E5%85%AD%E6%9C%AC%E6%9C%A83-13-14",
  "open_hours": "20:00〜翌1:00",
  "closed_days": "土曜・日曜・祝日",
  "phone": "03-5775-5311",
  "instagram": "https://www.instagram.com/roppongi_lalah/",
  "website": "https://www.roppongi-lalah.com/",
  "budget_min": 16500,
  "charge": "メインルーム60分16,500円／VIPルーム60分22,000円（税込・サービス料別）",
  "service_fee": "税抜価格の30％",
  "logo": "https://www.roppongi-lalah.com/media/logo/horizontal.png",
  "cover_image": "https://www.roppongi-lalah.com/media/img/main-room-damask-1440.jpg",
  "images": "[\"https://www.roppongi-lalah.com/media/img/main-room-damask-1440.jpg\",\"https://www.roppongi-lalah.com/media/img/gold-room-1440.jpg\",\"https://www.roppongi-lalah.com/media/img/mirror-spike-1440.jpg\",\"https://www.roppongi-lalah.com/media/img/b1-lounge-1440.jpg\"]",
  "foreigner_welcome": 0,
  "english_ok": 0,
  "chinese_ok": 0,
  "credit_card_ok": 0,
  "reservation_ok": 1,
  "is_recommended": 0,
  "hue": 45,
  "status": "published"
};
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key=?').get(key)) return;
    const area = db.prepare("SELECT id FROM areas WHERE slug='roppongi'").get();
    if (!area) return;
    const existing = db.prepare("SELECT 1 FROM stores WHERE name_ja=? OR name_en=? OR lower(COALESCE(website,'')) IN ('https://www.roppongi-lalah.com','https://www.roppongi-lalah.com/','https://roppongi-lalah.com','https://roppongi-lalah.com/')").get(venue.name_ja,venue.name_en);
    if (!existing) {
      const order = db.prepare('SELECT COALESCE(MAX(sort_order),0)+1 AS n FROM stores').get().n;
      const data = {area_id:area.id,sort_order:order,...venue};
      const columns = Object.keys(data);
      db.prepare(`INSERT INTO stores (${columns.join(',')}) VALUES (${columns.map(()=>'?').join(',')})`).run(...Object.values(data));
    }
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
addOfficialLalahRoppongi(db);

// One-time venue budget refresh from the published main-floor rate sheets.
function applyMainFloorPriceEstimates20261213(db) {
  const changes = [[6,"www.club-xee.com",20000,17160,null,null],[7,"baron-roppongi.com",21750,22275,null,null],[8,"liric-tokyo-roppongi.jp",21450,21450,null,null],[9,"roppongi.clubrio.jp",18000,14300,null,null],[10,"www.club-bisser.com",16000,15730,null,null],[11,"www.club-muserva.com",16000,15730,null,null],[12,"www.bijin-chaya-roppongi.com",18000,11440,null,null],[13,"www.zoo-tokyo.com",18000,8250,null,null],[14,"unjour-tokyo.jp",0,21450,"メイン60分15,000円（税・サービス料別）／VIPセット60分20,000円＋VIPチャージ10,000円／人（1名利用でもVIPセットは2名分）","メイン30%／VIP35%・消費税10%別"],[15,"www.club-binoma.com",0,32670,"基本90分20,900円＋テーブルチャージ3,300円（税込）","メイン35%（22:59までの入店）／40%（23:00以降の入店）"],[16,"www.roppongi-lalah.com",16500,21000,null,null]];
  const key = 'main_floor_price_estimates_20261213';
  const read = db.prepare('SELECT website, budget_min FROM stores WHERE id = ?');
  const update = db.prepare('UPDATE stores SET budget_min = ?, charge = COALESCE(?, charge), service_fee = COALESCE(?, service_fee) WHERE id = ?');
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    for (const [id, host, old, min, charge, fee] of changes) {
      const store = read.get(id);
      if (!store || Number(store.budget_min) !== old) continue;
      let actual;
      try { actual = new URL(store.website).hostname; } catch { continue; }
      if (actual !== host) continue;
      update.run(min, charge, fee, id);
    }
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyMainFloorPriceEstimates20261213(db);

// Owner-confirmed public profile: BISSER Roppongi / Amina (official roster galId 1438580).
function applyBisserAminaInstagram20261213(db) {
  const key = 'bisser_amina_instagram_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const store = db.prepare('SELECT website FROM stores WHERE id = 10').get();
    if (!store || !/^https:\/\/www\.club-bisser\.com(?:\/|$)/.test(store.website || '')) return;
    const cast = db.prepare("SELECT id FROM casts WHERE id = 105 AND store_id = 10 AND name = 'あみな' AND status = 'published'").get();
    if (!cast) return;
    db.prepare("UPDATE casts SET sns_instagram = ? WHERE id = ? AND TRIM(COALESCE(sns_instagram, '')) = ''")
      .run('https://www.instagram.com/tensinoamina/', cast.id);
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyBisserAminaInstagram20261213(db);

// UNJOUR Tokyo: owner-confirmed accounts and official Kaiser Call video descriptions
// (tEdHJzMdpiU, iZC3v--5rLo, LfQflVQaTuI), cross-checked against the public cast roster.
function applyUnjourInstagram20261213(db) {
  const key = 'unjour_cast_instagram_20261213';
  const target = 14;
  const known = [[73,"鈴音りん","rin_suzune1216"],[80,"ねぶた","nebutachan_0303"],[77,"すず","suzu__0715"],[76,"みすず","misu_zutan"],[74,"あいり","airi_el12"],[139,"ありす","__arisu1122__"],[82,"ニア","lllliixx_oo"],[78,"ゆのん","yunon.111"]];
  const additions = [["りな","rinya_n0"],["はな","hn0504_0"]];
  const toUrl = handle => 'https://www.instagram.com/' + handle + '/';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const store = db.prepare('SELECT website FROM stores WHERE id = ?').get(target);
    if (!store || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(store.website || '')) return;
    const assign = db.prepare("UPDATE casts SET sns_instagram = ? WHERE id = ? AND store_id = ? AND name = ? AND status = 'published' AND TRIM(COALESCE(sns_instagram, '')) = ''");
    for (const [id, name, handle] of known) assign.run(toUrl(handle), id, target, name);
    const roster = db.prepare('SELECT id, name, display_name, status, sns_instagram FROM casts WHERE store_id = ?');
    const add = db.prepare("INSERT INTO casts (store_id, name, display_name, sns_instagram, sort_order, status) VALUES (?, ?, ?, ?, ?, 'published')");
    const rank = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM casts WHERE store_id = ?');
    for (const [name, handle] of additions) {
      const url = toUrl(handle);
      const aliases = name === 'りな' ? ['りな', 'リナ', 'rina', 'lina'] : ['はな', 'ハナ', 'hana'];
      const matches = roster.all(target).filter(c => [c.name, c.display_name].some(v => aliases.includes(String(v || '').trim().toLowerCase())) || String(c.sns_instagram || '').toLowerCase().replace(/\/$/, '') === url.slice(0, -1).toLowerCase());
      if (matches.length === 1 && matches[0].status === 'published') assign.run(url, matches[0].id, target, matches[0].name);
      if (matches.length === 0) add.run(target, name, name, url, rank.get(target).n);
    }
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourInstagram20261213(db);

// Add the owner-confirmed Instagram account to the existing UNJOUR profile.
function applyUnjourYasunaInstagram20261213(db) {
  const key = 'unjour_yasuna_instagram_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const store = db.prepare('SELECT website FROM stores WHERE id = ?').get(14);
    if (!store || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(store.website || '')) return;
    const updated = db.prepare("UPDATE casts SET sns_instagram = ? WHERE id = ? AND store_id = ? AND name = ? AND status = 'published' AND TRIM(COALESCE(sns_instagram, '')) = ''")
      .run('https://www.instagram.com/babygalyasuna/', 147, 14, 'やすな');
    if (updated.changes === 1) db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourYasunaInstagram20261213(db);

// Owner-provided photos for Aoyagi Nana, not the separate profile named なな.
function applyUnjourAoyagiNanaPhotos20261213(db) {
  const key = 'unjour_aoyagi_nana_photos_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = ?').get(14);
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 72 AND store_id = 14 AND name = '青柳なな' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const first = '/assets/cast/unjour/aoyagi-nana-01.jpg';
    const second = '/assets/cast/unjour/aoyagi-nana-02.jpg';
    const primary = cast.photo || first;
    const additional = [...new Set([...gallery, first, second])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ? WHERE id = 72 AND store_id = 14 AND name = '青柳なな' AND status = 'published'").run(primary, JSON.stringify(additional));
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourAoyagiNanaPhotos20261213(db);

// Owner-provided gallery and TikTok for UNJOUR cast Suzune Rin.
function applyUnjourSuzuneRin20261213(db) {
  const key = 'unjour_suzune_rin_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 73 AND store_id = 14 AND name = '鈴音りん' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02', '03'].map(n => '/assets/cast/unjour/suzune-rin-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ?, sns_tiktok = ? WHERE id = 73 AND store_id = 14 AND name = '鈴音りん' AND status = 'published'")
      .run(primary, JSON.stringify(photos), 'https://www.tiktok.com/@rin_suzune1216');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourSuzuneRin20261213(db);

// Owner-provided gallery and TikTok for UNJOUR cast Airi.
function applyUnjourAiri20261213(db) {
  const key = 'unjour_airi_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 74 AND store_id = 14 AND name = 'あいり' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02', '03'].map(n => '/assets/cast/unjour/airi-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ?, sns_tiktok = ? WHERE id = 74 AND store_id = 14 AND name = 'あいり' AND status = 'published'")
      .run(primary, JSON.stringify(photos), 'https://www.tiktok.com/@airi_el12');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourAiri20261213(db);

// Owner-provided gallery and Instagram for UNJOUR cast Rea.
function applyUnjourRea20261213(db) {
  const key = 'unjour_rea_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 75 AND store_id = 14 AND name = 'れあ' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02'].map(n => '/assets/cast/unjour/rea-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ?, sns_instagram = ? WHERE id = 75 AND store_id = 14 AND name = 'れあ' AND status = 'published'")
      .run(primary, JSON.stringify(photos), 'https://www.instagram.com/rea__really/');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourRea20261213(db);

// Owner-provided gallery and TikTok for UNJOUR cast Misuzu.
function applyUnjourMisuzu20261213(db) {
  const key = 'unjour_misuzu_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 76 AND store_id = 14 AND name = 'みすず' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02', '03'].map(n => '/assets/cast/unjour/misuzu-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ?, sns_tiktok = ? WHERE id = 76 AND store_id = 14 AND name = 'みすず' AND status = 'published'")
      .run(primary, JSON.stringify(photos), 'https://www.tiktok.com/@misuzu_tan');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourMisuzu20261213(db);

// Owner-provided gallery for UNJOUR cast Suzu.
function applyUnjourSuzu20261213(db) {
  const key = 'unjour_suzu_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 77 AND store_id = 14 AND name = 'すず' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02', '03', '04', '05'].map(n => '/assets/cast/unjour/suzu-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ? WHERE id = 77 AND store_id = 14 AND name = 'すず' AND status = 'published'")
      .run(primary, JSON.stringify(photos));
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourSuzu20261213(db);

// Owner-provided portrait for UNJOUR cast Yunon; preserve the existing Instagram.
function applyUnjourYunonPhoto20261213(db) {
  const key = 'unjour_yunon_photo_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 78 AND store_id = 14 AND name = 'ゆのん' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = '/assets/cast/unjour/yunon-01.jpg';
    const primary = cast.photo || supplied;
    const photos = [...new Set([...gallery, supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ? WHERE id = 78 AND store_id = 14 AND name = 'ゆのん' AND status = 'published'").run(primary, JSON.stringify(photos));
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourYunonPhoto20261213(db);

// Owner-provided gallery and Instagram for UNJOUR cast Nana (separate from Aoyagi Nana).
function applyUnjourNana20261213(db) {
  const key = 'unjour_nana_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 79 AND store_id = 14 AND name = 'なな' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01'].map(n => '/assets/cast/unjour/nana-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ?, sns_instagram = ? WHERE id = 79 AND store_id = 14 AND name = 'なな' AND status = 'published'")
      .run(primary, JSON.stringify(photos), 'https://www.instagram.com/nanapi.co/');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourNana20261213(db);

// Owner-provided portraits for UNJOUR cast Nebuta; retain the existing Instagram.
function applyUnjourNebutaPhotos20261213(db) {
  const key = 'unjour_nebuta_photos_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 80 AND store_id = 14 AND name = 'ねぶた' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02', '03'].map(n => '/assets/cast/unjour/nebuta-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ? WHERE id = 80 AND store_id = 14 AND name = 'ねぶた' AND status = 'published'").run(primary, JSON.stringify(photos));
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourNebutaPhotos20261213(db);

// Owner-provided gallery and Instagram for UNJOUR cast Mirano.
function applyUnjourMirano20261213(db) {
  const key = 'unjour_mirano_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 81 AND store_id = 14 AND name = 'みらの' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02'].map(n => '/assets/cast/unjour/mirano-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ?, sns_instagram = ? WHERE id = 81 AND store_id = 14 AND name = 'みらの' AND status = 'published'")
      .run(primary, JSON.stringify(photos), 'https://www.instagram.com/44_11_gram/');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourMirano20261213(db);

// Owner-provided portraits for UNJOUR cast Nia; retain the existing Instagram.
function applyUnjourNiaPhotos20261213(db) {
  const key = 'unjour_nia_photos_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 82 AND store_id = 14 AND name = 'ニア' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02', '03'].map(n => '/assets/cast/unjour/nia-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ? WHERE id = 82 AND store_id = 14 AND name = 'ニア' AND status = 'published'").run(primary, JSON.stringify(photos));
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourNiaPhotos20261213(db);

// Owner-provided portraits for UNJOUR cast Ron.
function applyUnjourRonPhotos20261213(db) {
  const key = 'unjour_ron_photos_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 83 AND store_id = 14 AND name = 'ろん' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02'].map(n => '/assets/cast/unjour/ron-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ? WHERE id = 83 AND store_id = 14 AND name = 'ろん' AND status = 'published'").run(primary, JSON.stringify(photos));
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourRonPhotos20261213(db);

// Owner-provided gallery and Instagram for UNJOUR cast Uni.
function applyUnjourUni20261213(db) {
  const key = 'unjour_uni_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 85 AND store_id = 14 AND name = 'うに' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01'].map(n => '/assets/cast/unjour/uni-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ?, sns_instagram = ? WHERE id = 85 AND store_id = 14 AND name = 'うに' AND status = 'published'")
      .run(primary, JSON.stringify(photos), 'https://www.instagram.com/moe_uni_latechi1800/');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourUni20261213(db);

// Owner-provided portraits for UNJOUR cast Riko.
function applyUnjourRikoPhotos20261213(db) {
  const key = 'unjour_riko_photos_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 87 AND store_id = 14 AND name = 'りこ' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02', '03', '04'].map(n => '/assets/cast/unjour/riko-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ? WHERE id = 87 AND store_id = 14 AND name = 'りこ' AND status = 'published'").run(primary, JSON.stringify(photos));
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourRikoPhotos20261213(db);

// Owner-provided gallery and Instagram for UNJOUR cast Nagisa.
function applyUnjourNagisa20261213(db) {
  const key = 'unjour_nagisa_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 88 AND store_id = 14 AND name = 'なぎさ' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02'].map(n => '/assets/cast/unjour/nagisa-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ?, sns_instagram = ? WHERE id = 88 AND store_id = 14 AND name = 'なぎさ' AND status = 'published'")
      .run(primary, JSON.stringify(photos), 'https://www.instagram.com/iam_nagi.sa/');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourNagisa20261213(db);

// Owner-provided gallery and Instagram for UNJOUR cast Kirara.
function applyUnjourKirara20261213(db) {
  const key = 'unjour_kirara_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 89 AND store_id = 14 AND name = 'きらら' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02', '03', '04'].map(n => '/assets/cast/unjour/kirara-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ?, sns_instagram = ? WHERE id = 89 AND store_id = 14 AND name = 'きらら' AND status = 'published'")
      .run(primary, JSON.stringify(photos), 'https://www.instagram.com/kira___1546/');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourKirara20261213(db);

// Owner-provided gallery and social links for UNJOUR cast Mayu.
function applyUnjourMayu20261213(db) {
  const key = 'unjour_mayu_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 136 AND store_id = 14 AND name = 'まゆ' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02', '03', '04'].map(n => '/assets/cast/unjour/mayu-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ?, sns_instagram = ?, sns_tiktok = ? WHERE id = 136 AND store_id = 14 AND name = 'まゆ' AND status = 'published'")
      .run(primary, JSON.stringify(photos), 'https://www.instagram.com/unjour_omayu/', 'https://www.tiktok.com/@omayudayo_12');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourMayu20261213(db);

// Owner-provided profile media for UNJOUR cast Haku.
function applyUnjourHaku20261213(db) {
  const key = 'unjour_haku_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 137 AND store_id = 14 AND name = 'はく' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02', '03', '04', '05'].map(n => '/assets/cast/unjour/haku-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ? WHERE id = 137 AND store_id = 14 AND name = 'はく' AND status = 'published'")
      .run(primary, JSON.stringify(photos));
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourHaku20261213(db);

// Owner-provided profile media for UNJOUR cast Ryo.
function applyUnjourRyo20261213(db) {
  const key = 'unjour_ryo_media_20261213';
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM tng_content_updates WHERE key = ?').get(key)) return;
    const venue = db.prepare('SELECT website FROM stores WHERE id = 14').get();
    if (!venue || !/^https:\/\/unjour-tokyo\.jp(?:\/|$)/.test(venue.website || '')) return;
    const cast = db.prepare("SELECT photo, photos FROM casts WHERE id = 138 AND store_id = 14 AND name = 'りょう' AND status = 'published'").get();
    if (!cast) return;
    let gallery;
    try { gallery = JSON.parse(cast.photos || '[]'); } catch { return; }
    if (!Array.isArray(gallery)) return;
    const supplied = ['01', '02', '03', '04', '05'].map(n => '/assets/cast/unjour/ryo-' + n + '.jpg');
    const primary = cast.photo || supplied[0];
    const photos = [...new Set([...gallery, ...supplied])].filter(url => url && url !== primary);
    db.prepare("UPDATE casts SET photo = ?, photos = ?, sns_instagram = ? WHERE id = 138 AND store_id = 14 AND name = 'りょう' AND status = 'published'")
      .run(primary, JSON.stringify(photos), 'https://www.instagram.com/ryo_chan_1104/');
    db.prepare('INSERT INTO tng_content_updates (key) VALUES (?)').run(key);
  })();
}
applyUnjourRyo20261213(db);

module.exports = { db, hashPassword, verifyPassword };

if (require.main === module) {
  console.log('Database ready: data.sqlite');
  console.log('Admin login: admin@tng.jp / admin123');
  console.log('Demo user:   user@tng.jp / user123');
}
