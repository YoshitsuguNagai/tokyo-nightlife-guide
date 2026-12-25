'use strict';
const assert=require('node:assert/strict');
const Database=require('better-sqlite3');
const express=require('express');
const m=require('../translation-module');
const db=new Database(':memory:');
db.exec(`CREATE TABLE areas(id INTEGER PRIMARY KEY,status TEXT,name_ja TEXT,name_en TEXT,name_zh TEXT);
CREATE TABLE stores(id INTEGER PRIMARY KEY,status TEXT,name_ja TEXT,name_en TEXT,name_zh TEXT,desc_ja TEXT,desc_en TEXT,desc_zh TEXT);
CREATE TABLE casts(id INTEGER PRIMARY KEY,status TEXT,store_id INTEGER,name TEXT,display_name TEXT,profile_ja TEXT,profile_en TEXT,profile_zh TEXT,recommend_ja TEXT,recommend_en TEXT,recommend_zh TEXT);
CREATE TABLE reviews(id INTEGER PRIMARY KEY,status TEXT,store_id INTEGER,cast_id INTEGER,language TEXT,title TEXT,body TEXT,author_name TEXT);
CREATE TABLE events(id INTEGER PRIMARY KEY,status TEXT,store_id INTEGER,title_ja TEXT,title_en TEXT,title_zh TEXT,desc_ja TEXT,desc_en TEXT,desc_zh TEXT);
CREATE TABLE blogs(id INTEGER PRIMARY KEY,status TEXT,slug TEXT,title_ja TEXT,title_en TEXT,title_zh TEXT,body_ja TEXT,body_en TEXT,body_zh TEXT);
INSERT INTO areas VALUES(1,'published','六本木','Roppongi','六本木');
INSERT INTO stores VALUES(1,'published','店舗A','Venue A','店A','確認済み原文','Original','原文'),(2,'hidden','非公開','Hidden','隐藏','秘密','Private','秘密');
INSERT INTO casts VALUES(1,'published',1,'A','A','原文','Original','原文','','',''),(2,'published',2,'B','B','非公開','Hidden','秘密','','','');
INSERT INTO events VALUES(1,'published',1,'周年','Anniversary','周年','詳細','Details','详情');
INSERT INTO blogs VALUES(1,'published','test-slug','記事','Article','文章','本文','Body','正文');
INSERT INTO reviews VALUES(1,'approved',1,NULL,'ja','公開口コミ','公開本文','PrivateNickname'),(2,'pending',1,NULL,'ja','未承認','秘密本文','PrivateNickname'),(3,'approved',1,NULL,'ko','','한국어 원문','Guest');`);
const before=JSON.stringify(db.prepare('SELECT * FROM stores ORDER BY id').all());
let checks=0;
function ok(v,msg){assert.ok(v,msg);checks++;}
function eq(a,b,msg){assert.deepEqual(a,b,msg);checks++;}
m.initTranslations(db);m.initTranslations(db);
eq(JSON.stringify(db.prepare('SELECT * FROM stores ORDER BY id').all()),before,'migration non-destructive and idempotent');
const app=express();app.use(express.json());
const auth=(req,res,next)=>{const role=req.headers.authorization;if(!role)return res.sendStatus(401);req.user={id:1,role};next();};
const adminOnly=(req,res,next)=>req.user.role==='admin'?next():res.sendStatus(403);
m.mountTranslations(app,{db,auth,adminOnly});
app.get('/catalog/:type/:id',(req,res)=>res.json(m.decorate(db,req.params.type,m.findEntity(db,req.params.type,req.params.id))));
const server=app.listen(0,'127.0.0.1',async()=>{
try{
 const base='http://127.0.0.1:'+server.address().port;
 const call=async(path,role='admin',method='GET',body)=>{const r=await fetch(base+path,{method,headers:{...(role?{Authorization:role}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json().catch(()=>null),cache:r.headers.get('cache-control')};};
 const p='/api/translations/admin/store/1';
 for(const role of [null,'user','store','cast']){
  const status=role?403:401;
  eq((await call(p,role)).status,status);
  eq((await call(p+'/name',role,'PUT',{})).status,status);
  eq((await call(p+'/name/review',role,'POST',{})).status,status);
 }
 const details=await call(p);
 eq(details.status,200);eq(details.cache,'no-store');
 const fields=Object.fromEntries(details.body.fields.map(x=>[x.field,x]));
 eq(fields.name.source_text,'店舗A');
 for(const [k,v] of [['name','공식 이름'],['desc','검토 예정 소개']]){
  eq((await call(p+'/'+k,'admin','PUT',{translated_text:v,source_fingerprint:'stale'})).status,409);
  eq((await call(p+'/'+k,'admin','PUT',{translated_text:v,source_fingerprint:fields[k].source_fingerprint})).status,200);
 }
 eq(m.isKoreanReady(db,'store',1),false);
 delete process.env.TNG_KO_PREVIEW;
 let r=await call('/catalog/store/1');
 eq(r.body.name_ko,undefined);eq(r.body._ko_preview,false);
 eq(r.body.name_ja,'店舗A');eq(r.body.name_en,'Venue A');eq(r.body.name_zh,'店A');
 process.env.TNG_KO_PREVIEW='1';process.env.NODE_ENV='production';
 eq((await call('/catalog/store/1')).body.name_ko,undefined);
 process.env.NODE_ENV='test'; r=await call('/catalog/store/1');eq(r.body.name_ko,'공식 이름');ok(r.body._ko_preview);eq(r.body._ko_ready,false);
 delete process.env.TNG_KO_PREVIEW;
 for(const [k,v] of [['name','공식 이름'],['desc','검토 예정 소개']]){
  const body={translated_text:v,source_fingerprint:fields[k].source_fingerprint};
  eq((await call(p+'/'+k+'/review','admin','POST',body)).status,400);
  eq((await call(p+'/'+k+'/review','admin','POST',{...body,review_confirmed:true,translated_text:'changed'})).status,409);
  eq((await call(p+'/'+k+'/review','admin','POST',{...body,review_confirmed:true})).status,200);
 }
 eq(m.isKoreanReady(db,'store',1),true);
 eq((await call('/catalog/store/1')).body.name_ko,'공식 이름');
 r=await call('/catalog/cast/1');eq(r.body.store_name_ko,'공식 이름');eq(r.body.name,'A');
 eq(m.isKoreanReady(db,'cast',2),false);eq(m.isKoreanReady(db,'store',2),false);
 const b=await call('/api/translations/admin/blog/test-slug');eq(b.status,200);eq(b.body.id,1);
 eq((await call('/api/translations/admin/review/2')).status,404);
 const reviews=await call('/api/translations/admin/review');ok(!JSON.stringify(reviews.body).includes('PrivateNickname'));eq(reviews.body.items.length,2);
 const kr=await call('/catalog/review/3');eq(kr.body.body_ko,'한국어 원문');
 db.prepare("UPDATE stores SET desc_ja='原文変更' WHERE id=1").run();
 eq(m.isKoreanReady(db,'store',1),false);eq((await call('/catalog/store/1')).body.desc_ko,undefined);
 eq((await call(p)).body.fields.find(x=>x.field==='desc').review_status,'stale');
 eq((await call(p+'/desc/review','admin','POST',{source_fingerprint:fields.desc.source_fingerprint,translated_text:'검토 예정 소개',review_confirmed:true})).status,409);
 db.prepare("UPDATE stores SET status='hidden' WHERE id=1").run();
 eq((await call('/catalog/store/1')).body.name_ko,undefined);eq(m.isKoreanReady(db,'store',1),false);
 console.log('Korean translation tests passed:',checks,'checks');
}catch(e){console.error(e);process.exitCode=1;}finally{server.close();db.close();}
});
