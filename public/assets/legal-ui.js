/* Shared legal UI. No translation API: each language is reviewed and edited separately. */
(() => {
  'use strict';
  function loadAnalytics(){
    if(document.getElementById('tng-analytics-js'))return;
    const analytics=document.createElement('script');analytics.id='tng-analytics-js';analytics.src='/assets/analytics.js?v=ko-release-1';document.head.append(analytics);
  }
  const LANG = {ja:'日本語',en:'EN',zh:'中文'}; // Stable legal consent locales; Korean release is separate.
  const C = {
    ja:{links:'運営・法的情報',back:'ホームへ戻る',updated:'更新日',version:'バージョン',unavailable:'このページは現在公開されていません。',loading:'読み込み中…',name:'お名前',email:'メールアドレス',phone:'電話番号（任意）',type:'お問い合わせ種別',body:'お問い合わせ内容',agree:'プライバシーポリシーを読み、個人情報の取り扱いに同意します。',submit:'送信',note:'パスワード、パスポート番号、クレジットカード番号等の機密情報は入力しないでください。',sent:'お問い合わせを受け付けました。予約が確定したわけではありません。',failed:'送信できませんでした。内容を確認し、再度お試しください。',select:'選択してください',termsAgreement:'利用規約とプライバシーポリシーを読み、同意します。',terms:'利用規約',privacy:'プライバシーポリシー',registrationError:'最新の利用規約・プライバシーポリシーへの同意が必要です。',types:['店舗情報','予約','サービス内容','掲載希望','登録店舗・キャスト','広告・業務提携','個人情報','その他']},
    en:{links:'Company & legal information',back:'Back to home',updated:'Updated',version:'Version',unavailable:'This page is not currently published.',loading:'Loading…',name:'Name',email:'Email address',phone:'Telephone (optional)',type:'Inquiry category',body:'Your inquiry',agree:'I have read the Privacy Policy and agree to the handling of my personal information.',submit:'Send inquiry',note:'Do not enter passwords, passport numbers, credit card numbers or other confidential information.',sent:'Your inquiry has been received. This does not confirm a booking.',failed:'Unable to send. Check your entries and try again.',select:'Please select',termsAgreement:'I have read and agree to the Terms of Service and Privacy Policy.',terms:'Terms of Service',privacy:'Privacy Policy',registrationError:'Please agree to the current Terms of Service and Privacy Policy.',types:['Venue information','Reservation','Services','Venue listing','Registered venue or cast','Advertising or partnership','Personal information','Other']},
    zh:{links:'运营与法律信息',back:'返回首页',updated:'更新日期',version:'版本',unavailable:'此页面目前未公开。',loading:'正在加载…',name:'姓名',email:'电子邮箱',phone:'电话号码（选填）',type:'咨询类别',body:'咨询内容',agree:'我已阅读隐私政策，并同意个人信息的处理。',submit:'发送咨询',note:'请勿输入密码、护照号码、信用卡号码等机密信息。',sent:'您的咨询已收到。这不代表预约已经确认。',failed:'发送失败，请检查内容后重试。',select:'请选择',termsAgreement:'我已阅读并同意服务条款和隐私政策。',terms:'服务条款',privacy:'隐私政策',registrationError:'请同意最新版的服务条款和隐私政策。',types:['店铺信息','预约','服务内容','申请入驻','已注册店铺或工作人员','广告或合作','个人信息','其他']},
    ko:{links:'운영 및 법률 정보',back:'홈으로 돌아가기',updated:'업데이트',version:'버전',unavailable:'이 페이지는 현재 공개되지 않았습니다.',loading:'불러오는 중…',name:'이름',email:'이메일 주소',phone:'전화번호(선택사항)',type:'문의 유형',body:'문의 내용',agree:'개인정보 처리방침을 읽고 개인정보 처리에 동의합니다.',submit:'문의 보내기',note:'비밀번호, 여권 번호, 신용카드 번호 등의 기밀 정보를 입력하지 마십시오.',sent:'문의가 접수되었습니다. 예약이 확정된 것은 아닙니다.',failed:'전송하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.',select:'선택해 주세요',termsAgreement:'이용약관 및 개인정보 처리방침을 읽고 동의합니다.',terms:'이용약관',privacy:'개인정보 처리방침',registrationError:'한국어 회원가입은 아직 지원하지 않습니다. 이용약관 및 개인정보 처리방침을 확인할 수 있는 다른 지원 언어로 전환해 주세요.',types:['업체 정보','예약','서비스','업체 등록','등록 업체 또는 캐스트','광고 및 제휴','개인정보','기타'],sourceNotice:'한국어 번역은 검토 중입니다. 아래에는 현재 공개된 일본어 원문을 표시합니다. 한국어 회원가입·문의 동의는 아직 지원하지 않습니다.',sourceLabel:'일본어 원문 (한국어 번역 검토 중)'}
  };
  const TYPES=['venue','reservation','service','listing','partner','business','privacy','other'];
  const locale=l=>Object.hasOwn(C,l)?l:'en';
  const label=l=>C[locale(l)];
  const link=(slug,l)=>'/legal/'+encodeURIComponent(slug)+'?lang='+encodeURIComponent(locale(l));
  const el=(tag,text,attr={})=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;for(const [k,v] of Object.entries(attr))e.setAttribute(k,v);return e};
  async function json(url,options={}) {
    const r=await fetch(url,{cache:'no-store',...options});
    const d=await r.json();if(!r.ok)throw Error(d.error||'request_failed');return d;
  }
  function localDate(v,l) {
    return new Intl.DateTimeFormat(l==='zh'?'zh-CN':l,{year:'numeric',month:'short',day:'numeric',timeZone:'Asia/Tokyo'}).format(new Date(v));
  }
  // Support menu uses the existing page listing and language routing. SVGs match
  // the site's 24px, rounded line-icon style; only known published pages appear.
  const SUPPORT_ITEMS = [
    ['about','ABOUT US','M3 22h18M5 22V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v19M17 9h3v13M9 6h4M9 10h4M9 14h4M10 22v-4h2v4'],
    ['terms','TERMS OF SERVICE','M6 2h8l6 6v14H6zM14 2v6h6M9 12h8M9 16h8'],
    ['privacy','PRIVACY POLICY','M12 2l8 3.5V11c0 5-3.5 8.5-8 11-4.5-2.5-8-6-8-11V5.5zM8.5 12l2.5 2.5 4.5-5'],
    ['legal-notice','LEGAL NOTICE','M12 2v20M5 22h14M3 6h18M6 6l-4 8h8L6 6zM18 6l-4 8h8l-4-8z'],
    ['cancellation','CANCELLATION & REFUND','M16 2v4M8 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 13l6 6m0-6-6 6'],
    ['partner-terms','PARTNER TERMS','M2 12l4-7 5 2M22 12l-4-7-5 2-4.5 4.5 2 2c.8.8 2 .8 2.8 0l1.7-1.7 5.7 5.7M2 12l3.5 3.5M22 12l-2 3.5M5.5 15.5l2-2 2 2-2 2zM7.5 17.5l2-2 2 2-2 2zM9.5 19.5l2-2 2 2-2 2zM13.5 19.5l2 1.5 2-2-3-3m3 3 2-2-3-3'],
    ['contact','CONTACT US','M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM2 6l10 8L22 6']
  ];
  const SUPPORT_JA_LINES = {privacy:['プライバシー','ポリシー'],'legal-notice':['特定商取引法に','基づく表記'],cancellation:['キャンセル・','返金ポリシー'],'partner-terms':['店舗・キャスト向け','利用規約']};
  const SUPPORT_COPY = {ja:'ご利用案内・サポート',en:'',zh:'使用指南与支持',ko:'이용 안내 및 지원'};
  const supportIcon=d=>{
    const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
    for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(k,v);
    const path=document.createElementNS(ns,'path');path.setAttribute('d',d);svg.append(path);return svg;
  };
  async function loadFooter(container,l) {
    if(!container)return;
    container.dataset.lang=l;
    const captured=l;
    try{
      const language=locale(l);
      const {pages}=await json(language==='ko'?'/api/legal/ko/pages':'/api/legal/pages');
      if(!container.isConnected||container.dataset.lang!==captured)return;
      container.replaceChildren();
      const published=new Map(pages.map(p=>[p.slug,p]));
      const items=SUPPORT_ITEMS.filter(([slug])=>language==='ko'?published.get(slug)?.title:published.get(slug)?.titles?.[language]);
      if(!items.length)return;
      const heading=el('h2','INFORMATION & SUPPORT',{class:'tng-support-title',lang:'en'});
      container.setAttribute('aria-label',SUPPORT_COPY[language]||'Information & support');
      const grid=el('div',undefined,{class:'tng-support-grid'});
      for(const [slug,english,icon] of items){
        const title=language==='ko'?published.get(slug).title:published.get(slug).titles[language];
        const card=el('a',undefined,{href:link(slug,l),class:'tng-support-card'+(slug==='contact'?' tng-support-contact':'')});
        const pic=supportIcon(icon);pic.setAttribute('class','tng-support-icon');
        const names=el('span',undefined,{class:'tng-support-names'});
        const main=el('span',undefined,{class:'tng-support-main'});
        const lines=language==='ja'&&SUPPORT_JA_LINES[slug];
        if(lines&&lines.join('')===title)for(const line of lines)main.append(el('span',line,{class:'tng-support-ja-line'}));
        else main.textContent=title;
        names.append(main);
        if(language==='ko'&&!published.get(slug).released)names.append(el('span','일본어 원문',{class:'tng-support-en',lang:'ko'}));
        if(language!=='en'&&language!=='ko'&&title.toUpperCase()!==english)names.append(el('span',english,{class:'tng-support-en',lang:'en'}));
        card.append(pic,names);
        if(slug==='contact'){const arrow=supportIcon('m9 6 6 6-6 6');arrow.setAttribute('class','tng-support-arrow');card.append(arrow);}
        grid.append(card);
      }
      container.append(heading);
      if(SUPPORT_COPY[language])container.append(el('p',SUPPORT_COPY[language],{class:'tng-support-subtitle'}));
      container.append(grid);
    }catch{if(container.dataset.lang===captured)container.replaceChildren();}
  }
  async function populateRegister(modal,l) {
    const c=label(l), region=modal.querySelector('[data-legal-registration]'),button=modal.querySelector('[data-legal-register]');
    if(!region||!button)return;
    try{
      const s=await json('/api/legal/registration-agreement'+(l==='ko'?'?lang=ko':''));
      if(!region.isConnected)return;
      if(!s.required){button.disabled=false;return;}
      if(!s.available){region.textContent=c.registrationError;button.disabled=true;return;}
      const terms=el('a',c.terms,{href:link('terms',l),target:'_blank',rel:'noopener noreferrer'});
      const privacy=el('a',c.privacy,{href:link('privacy',l),target:'_blank',rel:'noopener noreferrer'});
      const box=el('input',undefined,{type:'checkbox',id:'au-legal-agree'});
      const description=el('label',c.termsAgreement,{for:box.id});
      const boxRow=el('div');boxRow.className='tng-legal-consent-row';boxRow.append(box,description);
      const links=el('div');links.className='tng-legal-consent-links';links.append(terms,document.createTextNode(' / '),privacy);
      region.append(links,boxRow);
      region.legalState=s;
      box.addEventListener('change',()=>button.disabled=!box.checked);
    }catch{
      if(region.isConnected){region.textContent=c.registrationError;button.disabled=true;}
    }
  }
  function agreementPayload(modal) {
    const state=modal?.querySelector('[data-legal-registration]')?.legalState;
    if(!state)return {};
    return {legal_consent:modal.querySelector('#au-legal-agree')?.checked===true,terms_version:state.terms,privacy_version:state.privacy};
  }
  function renderBody(container,text){
    container.replaceChildren();
    String(text||'').split(/\n\s*\n/).forEach(block=>{
      if(!block.trim())return;
      const lines=block.trim().split('\n');
      // Markdown-free copy: blocks with title on first line use a semantic heading.
      if(lines.length>1&&lines[0].length<100&&!/[。.!?！？]$/.test(lines[0])&&!/[:：]|^\s*[・•●]|^\s*[-*]\s|https?:\/\//i.test(lines[0])) {
        container.append(el('h2',lines.shift().replace(/^#{1,3}\s+/,'')));
      }
      if(lines.length)container.append(el('p',lines.join('\n')));
    });
  }
  async function renderContact(panel,l,privacy) {
    const c=label(l);panel.hidden=false;
    const form=el('form');form.className='legal-form';
    function field(name,title,input){
      const label=el('label',title,{for:'contact-'+name});input.id='contact-'+name;input.name=name;
      const wrap=el('div');wrap.className='legal-field';wrap.append(label,input);form.append(wrap);return input;
    }
    const name=field('name',c.name,el('input',undefined,{required:'',maxlength:'100',autocomplete:'name'}));
    const email=field('email',c.email,el('input',undefined,{type:'email',required:'',maxlength:'254',autocomplete:'email'}));
    const phone=field('phone',c.phone,el('input',undefined,{type:'tel',maxlength:'50',autocomplete:'tel'}));
    const select=field('category',c.type,el('select',undefined,{required:''}));select.append(el('option',c.select,{value:''}));
    TYPES.forEach((v,i)=>select.append(el('option',c.types[i],{value:v})));
    const body=field('body',c.body,el('textarea',undefined,{required:'',maxlength:'5000',rows:'6'}));
    const honeypot=el('input',undefined,{name:'website',tabindex:'-1',autocomplete:'off'});honeypot.hidden=true;
    const privacyLink=el('a',c.privacy,{href:link('privacy',l),target:'_blank',rel:'noopener noreferrer'});
    const box=el('input',undefined,{type:'checkbox',required:'',id:'privacy-agree'});
    const agree=el('label',c.agree,{for:'privacy-agree'});const row=el('div');row.className='tng-legal-consent-row';row.append(box,agree);
    const note=el('p',c.note);note.className='legal-note';
    const submit=el('button',c.submit,{type:'submit'});submit.className='legal-btn';
    const status=el('p','',{role:'status','aria-live':'polite'});
    form.append(honeypot,privacyLink,row,note,submit,status);panel.replaceChildren(form);
    form.addEventListener('submit',async e=>{
      e.preventDefault();if(!form.reportValidity())return;submit.disabled=true;status.textContent=c.loading;
      try{
        const result=await json('/api/legal/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.value,email:email.value,phone:phone.value,category:select.value,body:body.value,website:honeypot.value,language:locale(l),privacy_consent:box.checked,privacy_version:privacy.version})});
        form.reset();status.textContent=c.sent;
        if(result.ok===true)window.TNGAnalytics?.contactComplete();
      }catch{status.textContent=c.failed;}finally{submit.disabled=false;}
    });
  }
  async function page(){
    const main=document.querySelector('[data-legal-page]');if(!main)return;
    const slug=location.pathname.split('/').filter(Boolean).pop(), q=new URLSearchParams(location.search);
    // Korean is available only through an explicit noindex preview URL. A stored
    // preview preference must not turn a canonical 3-language legal URL into KO.
    const preferred=localStorage.getItem('tng_lang')||'en';
    const chosen=locale(q.get('lang')||(preferred==='ko'?'ja':preferred));
    const settings=await json('/api/settings').catch(()=>({}));
    const koPreview=settings.ko_preview===true||settings.ko_public===true;
    const l=chosen==='ko'&&!koPreview?'ja':chosen;const c=label(l);
    document.documentElement.lang=l==='zh'?'zh-Hans':l;
    try{localStorage.setItem('tng_lang',l);}catch{}
    // The analytics controller itself requires independent feature/notice/consent gates.
    if(l!=='ko'||settings.ko_public===true)loadAnalytics();
    document.getElementById('legal-back').textContent=c.back;document.getElementById('legal-back').href='/?lang='+l;
    const nav=document.getElementById('legal-languages');
    for(const [lang,title] of Object.entries(koPreview?{...LANG,ko:'한국어'}:LANG))nav.append(el('a',title,{href:link(slug,lang),...(lang===l?{'aria-current':'page'}:{})}));
    const footer=document.getElementById('legal-footer');loadFooter(footer,l);
    try{
      if(l==='ko'){
        const p=await json('/api/legal/ko/pages/'+encodeURIComponent(slug));
        document.title=p.title+' | Tokyo Nightlife Guide';
        document.getElementById('legal-title').textContent=p.title;
        const article=document.getElementById('legal-body');
        if(p.released===true&&p.translation){
          document.getElementById('legal-meta').textContent=c.updated+' '+localDate(p.updated_at,l)+' · '+c.version+' '+p.version+' · 한국어 '+c.version+' '+p.translation_version;
          renderBody(article,p.translation.body);
        }else{
          document.getElementById('legal-meta').textContent=c.updated+' '+localDate(p.updated_at,l)+' · '+c.version+' '+p.version+' · '+c.sourceLabel;
          const source=el('div',undefined,{lang:'ja'});renderBody(source,p.source.body);
          article.replaceChildren(el('p',c.sourceNotice,{role:'status',class:'legal-note',lang:'ko'}),el('h2',p.source.title,{lang:'ja'}),source);
        }
        document.getElementById('legal-form-panel').hidden=true;
        return;
      }
      const p=await json('/api/legal/pages/'+encodeURIComponent(slug));
      const v=p.translations[l];if(!v)throw Error('unavailable');
      document.title=v.title+' | Tokyo Nightlife Guide';
      document.getElementById('legal-title').textContent=v.title;
      document.getElementById('legal-meta').textContent=c.updated+' '+localDate(p.updated_at,l)+' · '+c.version+' '+p.version;
      renderBody(document.getElementById('legal-body'),v.body);
      if(slug==='contact')renderContact(document.getElementById('legal-form-panel'),l,await json('/api/legal/pages/privacy'));
    }catch{
      document.getElementById('legal-title').textContent=c.unavailable;
      document.getElementById('legal-meta').textContent='';
      document.getElementById('legal-body').replaceChildren();
    }
  }
  window.TNGLegal={loadFooter,populateRegister,agreementPayload,registrationError:l=>label(l).registrationError,renderBody,link};
  document.addEventListener('DOMContentLoaded',page);
})();
