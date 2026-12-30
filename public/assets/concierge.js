(() => {
'use strict';
// Load optional same-origin analytics controller on public static pages.
// It alone owns consent and may load the Google tag only after approval.
if(!document.getElementById('tng-analytics-js')){
 const analytics=document.createElement('script');
 analytics.id='tng-analytics-js';analytics.src='/assets/analytics.js?v=ko-release-1';
 document.head.append(analytics);
}

const wording = {
 ja:{home:'ホームへ戻る',language:'言語切り替え',title:'TNGコンシェルジュへのご相談',cta:'TNGに相談する',lead:'六本木のお店選び、VIP個室、接待やお祝いでのご来店について、店舗ではなくTNGへ直接ご相談いただく窓口です。',ways:'お問い合わせ方法',wait:'現在、お問い合わせ先を準備しています。このページからはまだ送信できません。',info:'ご相談の際にお知らせいただきたいこと',list:['ご希望の日時（日本時間）・人数','ご予算・VIP席や個室のご希望','ご利用目的・ご希望の言語'],note:'ご相談だけでは予約は確定しません。パスポート番号やカード情報は送らないでください。',mail:'メールで相談する',wa:'WhatsAppで相談する',wechat:'WeChat（微信）で相談する',line:'LINEで相談する',qr:'TNGのWeChat連絡先QRコード',subject:'TNGへの来店相談'},
 en:{home:'Back to home',language:'Language',title:'Contact the TNG Concierge',cta:'Contact TNG',lead:'Contact TNG directly, not the venue, for guidance on Roppongi nightlife, VIP private rooms, business entertaining or a special occasion.',ways:'How to contact us',wait:'We’re setting up our contact channels. This page does not accept messages yet.',info:'What to include in your inquiry',list:['Preferred date and time (Japan time) and number of guests','Budget and whether you prefer VIP seating or a private room','Occasion and preferred language'],note:'An inquiry is not a confirmed reservation. Please don’t send passport numbers or payment card details.',mail:'Email TNG',wa:'Chat on WhatsApp',wechat:'Contact us on WeChat',line:'Chat on LINE',qr:'TNG contact QR code for WeChat',subject:'TNG concierge inquiry'},
 zh:{home:'返回首页',language:'切换语言',title:'联系 TNG 礼宾团队',cta:'咨询 TNG',lead:'如需了解六本木夜生活场所、VIP 包厢、商务招待或庆祝安排，请直接咨询 TNG 礼宾团队，无需联系店家。',ways:'联系方式',wait:'目前正在准备联系方式，暂时无法通过此页面发送消息。',info:'咨询时请提供',list:['希望到访的日期和时间（日本时间）及人数','预算，以及是否希望安排 VIP 座位或独立包厢','到访目的及希望使用的语言'],note:'提交咨询不代表预订已确认。请勿发送护照号码或银行卡信息。',mail:'通过电子邮件咨询',wa:'通过 WhatsApp 咨询',wechat:'通过微信咨询',line:'通过 LINE 咨询',qr:'TNG 微信联系二维码',subject:'TNG 礼宾咨询'},
 ko:{home:'홈으로 돌아가기',language:'언어 선택',title:'TNG 컨시어지 예약 상담',cta:'TNG에 문의하기',lead:'롯폰기의 매장 선택, VIP 프라이빗 룸, 접대 및 기념일 방문은 매장이 아닌 TNG에 직접 문의해 주세요.',ways:'문의 방법',wait:'문의 방법을 준비 중입니다. 현재 이 페이지에서 바로 전송할 수 없습니다.',info:'문의 시 알려 주실 내용',list:['희망 방문 일시(일본 시간) 및 희망 인원','예산과 VIP석·프라이빗 룸 선호 여부','방문 목적 및 희망 언어'],note:'문의만으로는 예약이 확정되지 않습니다. 여권 번호나 결제 카드 정보는 보내지 마세요.',mail:'이메일로 문의',wa:'WhatsApp으로 문의',wechat:'WeChat으로 문의',line:'LINE으로 문의',kakao:'카카오톡으로 문의',qr:'TNG WeChat 문의용 QR 코드',subject:'TNG 방문 상담'}
};
const inquiryBody = {
 "ja": "お名前：\r\nご希望の来店日時（日本時間）：\r\n人数：\r\nご予算（お一人あたり・円）：\r\nVIP席・個室のご希望（任意）：\r\nご利用目的・その他のご要望（任意）：\r\nご希望の対応言語（任意）：\r\n言語対応可能なコンシェルジュの同行を希望しますか？（任意・はい／いいえ）：",
 "en": "Name:\r\nPreferred visit date and time (Japan time):\r\nNumber of guests:\r\nBudget per guest (JPY):\r\nVIP seating or private room preference (optional):\r\nOccasion or special requests (optional):\r\nPreferred language (optional):\r\nWould you like a concierge who speaks your preferred language to accompany you to the venue? (Optional, yes/no):",
 "zh": "姓名：\r\n希望到访的日期和时间（日本时间）：\r\n到访人数：\r\n每位客人的预算（日元）：\r\nVIP 座位或包厢偏好（选填）：\r\n到访目的或其他需求（选填）：\r\n希望使用的沟通语言（选填）：\r\n是否希望会说您所选语言的礼宾人员陪同您到店？（选填，是／否）："
};
inquiryBody.ko='이름：\r\n희망 방문 일시(일본 시간)：\r\n희망 인원：\r\n1인당 예산(엔)：\r\nVIP석·프라이빗 룸 선호 여부(선택)：\r\n방문 목적 및 기타 요청(선택)：\r\n희망 언어(선택)：\r\n다국어 컨시어지 동행 서비스(제공 예정)에 관심이 있으신가요? (선택·예/아니요)：';
let koEnabled=false;
const getLang = raw => /^(zh)(-|$)/i.test(raw || '') ? 'zh' : ['ja','en'].includes(raw)||(koEnabled&&raw==='ko') ? raw : 'ja';
const safeTarget=v=>['store','cast','general'].includes(v)?v:'';
const safeId=v=>/^[1-9][0-9]{0,14}$/.test(v||'')?v:'';
const contextParams=()=>{
 const q=new URLSearchParams(location.search),out=new URLSearchParams();
 const target=safeTarget(q.get('target'));
 const name=(q.get('name')||'').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g,' ').trim().slice(0,160);
 if(target)out.set('target',target);
 if(name&&['store','cast'].includes(target))out.set('name',name);
 if(q.get('booking')==='1')out.set('booking','1');
 const store=safeId(q.get('store_id'))||safeId(q.get('store'));
 const cast=safeId(q.get('cast_id'));
 if(store&&['store','cast'].includes(target))out.set('store_id',store);
 if(cast&&target==='cast')out.set('cast_id',cast);
 return out;
};
const safeLink = (raw, hosts) => {
 try {const u = new URL(raw); return u.protocol==='https:' && hosts.includes(u.hostname) && !u.port && !u.username && !u.password && u.pathname!=='/' ? u.href : ''; } catch {return '';}
};
function configured(raw) {
 const c=raw || {};
 return {
  email:typeof c.email==='string' && /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(c.email) ? c.email : '',
  whatsapp:safeLink(c.whatsapp,['wa.me','api.whatsapp.com']),
  line:safeLink(c.line,['lin.ee','line.me']),
  // Japanese contact only; never expose this channel in other locales.
  lineJaUrl:safeLink(c.lineJaUrl,['lin.ee','line.me']),
  lineJaId:typeof c.lineJaId==='string' && /^@[a-z0-9._-]{3,30}$/i.test(c.lineJaId) ? c.lineJaId : '',
  lineJaQr:typeof c.lineJaQr==='string' && /^\/assets\/contact\/line-[a-z0-9-]+\.png$/.test(c.lineJaQr) ? c.lineJaQr : '',
  // No Kakao destination is synthesized. Requires an administrator-verified config.
  kakao:c.kakaoVerified===true?safeLink(c.kakao,['pf.kakao.com','open.kakao.com','talk.kakao.com','kakao.com']):'',
  wechatId:typeof c.wechatId==='string' && /^[a-z0-9_-]{6,20}$/i.test(c.wechatId) ? c.wechatId : '',
  wechatQr:typeof c.wechatQr==='string' && /^\/assets\/contact\/wechat-[a-z0-9-]+\.(png|webp|jpg)$/.test(c.wechatQr) ? c.wechatQr : ''
 };
}
const page = document.getElementById('contactTitle');
async function init(){
 if(page){
  try{const r=await fetch('/api/settings',{cache:'no-cache'});const s=await r.json();koEnabled=r.ok&&(s.ko_preview===true||s.ko_public===true)}catch{}
 }
 if (page) {
 const lang=getLang(new URLSearchParams(location.search).get('lang'));
 const w=wording[lang]; document.documentElement.lang=lang==='zh'?'zh-Hans':lang;
 document.title=w.title+' | Tokyo Nightlife Guide';
 const labels={contactTitle:'title',contactLead:'lead',contactWays:'ways',contactStatus:'wait',contactInfo:'info',contactNote:'note'};
 for(const [id,k] of Object.entries(labels))document.getElementById(id).textContent=w[k];
 document.getElementById('contactHome').href='/?lang='+lang;
 document.getElementById('contactHome').textContent=lang==='ko'?'◆ 도쿄 나이트라이프 가이드':'◆ Tokyo Nightlife Guide';
 document.getElementById('contactBack').href='/?lang='+lang;
 document.getElementById('contactBackLabel').textContent=w.home;
 document.querySelector('.contact-header-actions nav').setAttribute('aria-label',w.language);
 document.querySelector('[data-contact-lang="'+lang+'"]').setAttribute('aria-current','page');
 document.querySelectorAll('[data-contact-lang]').forEach(a=>{
  const next=a.dataset.contactLang;
  if(next==='ko')a.hidden=!koEnabled;
  const q=contextParams();q.set('lang',next);
  a.href='?'+q.toString();
 });
 document.getElementById('contactList').replaceChildren(...w.list.map(t=>Object.assign(document.createElement('li'),{textContent:t})));
}
 // Non-contact pages are already routed/gated by their own public entry point.
 if(!page)koEnabled=document.documentElement.lang==='ko'||!!document.querySelector('[data-lang="ko"]:not([hidden])');
 fetch('/assets/concierge-channels.json',{cache:'no-cache'})
 .then(r=>r.ok?r.json():{}).then(configured).then(c=>{
 if(!Object.values(c).some(Boolean))return;
 if (page) {
  const w=wording[getLang(document.documentElement.lang)];
  const list=document.getElementById('contactChannels');
  const link=(label,href)=>{if(href){const a=document.createElement('a');a.className='channel';a.textContent=label;a.href=href;list.append(a);}};
  const lang=getLang(document.documentElement.lang);
  const q=contextParams();
  const target=q.get('target');
  const name=q.get('name')||'';
  const fields={ja:{store:'ご相談の店舗：',cast:'ご相談のキャスト：',booking:'TNGへの予約相談'},en:{store:'Venue: ',cast:'Cast member: ',booking:'TNG booking inquiry'},zh:{store:'咨询店铺：',cast:'咨询公关：',booking:'TNG 预订咨询'},ko:{store:'문의 매장：',cast:'문의 캐스트：',booking:'TNG 예약 상담'}};
  const field=fields[lang];
  const sourceIds=[q.has('store_id')?'Store ID: '+q.get('store_id'):'',q.has('cast_id')?'Cast ID: '+q.get('cast_id'):''].filter(Boolean);
  const context=[name&&(target==='store'||target==='cast')?field[target]+name:'',...sourceIds].filter(Boolean).join('\r\n');

  const subject=q.get('booking')==='1'?field.booking:w.subject;
  const body=(context?context+'\r\n\r\n':'')+inquiryBody[lang];
  if(lang==='ko')link(w.kakao,c.kakao);
  link(w.mail,c.email?'mailto:'+c.email+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body):'');
  link(w.wa,c.whatsapp);
  if(lang==='ja'&&c.lineJaUrl&&c.lineJaId&&c.lineJaQr){
   const box=document.createElement('div');box.className='channel channel-line-ja';
   const heading=document.createElement('strong');heading.textContent='LINEで相談する';
   const desc=document.createElement('p');desc.textContent='お店選びやVIP個室、接待・記念日などのご相談は、TNG公式LINEからお気軽にお問い合わせください。';
   const btn=document.createElement('a');btn.className='line-ja-action';btn.href=c.lineJaUrl;btn.rel='noreferrer noopener';btn.textContent='LINEで相談する';
   const id=document.createElement('p');id.className='line-ja-id';id.textContent='LINE ID: '+c.lineJaId;
   const qr=document.createElement('img');qr.src=c.lineJaQr;qr.alt='TNG TOKYO LINE公式アカウントの友だち追加QRコード';qr.width=192;qr.height=192;
   const note=document.createElement('p');note.className='small line-ja-note';note.textContent='QRコードを読み取るか、上のボタンからTNG TOKYOを友だち追加してください。';
   box.append(heading,desc,btn,id,qr,note);list.append(box);
  }
  if(lang!=='ja'&&(c.wechatId||c.wechatQr)){
   const box=document.createElement('div');box.className='channel';
   box.append(Object.assign(document.createElement('strong'),{textContent:w.wechat}));
   if(c.wechatId)box.append('WeChat ID: '+c.wechatId);
   if(c.wechatQr)box.append(Object.assign(document.createElement('img'),{src:c.wechatQr,alt:w.qr,width:160,height:160}));
   list.append(box);
  }
  if(lang!=='ja')link(w.line,c.line);
  if(lang!=='ko')link(w.kakao||'KakaoTalk',c.kakao);
  document.getElementById('contactStatus').hidden=true;
 }
 const update=()=>{
  if(!page&&document.documentElement.lang==='ko')koEnabled=true;
  const l=getLang(document.documentElement.lang);
  document.querySelectorAll('a[data-tng-invite]').forEach(a=>{
   a.href='/contact.html?lang='+l;
   a.textContent=wording[l].cta;
   a.hidden=false;
  });
 };
 update();
 const observer=new MutationObserver(update);
 observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 const app=document.getElementById('app'); if(app)observer.observe(app,{childList:true});
 }).catch(()=>{});
}
init();
})();
