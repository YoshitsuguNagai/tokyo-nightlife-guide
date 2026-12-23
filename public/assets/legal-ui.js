/* Shared legal UI. No translation API: each language is reviewed and edited separately. */
(() => {
  'use strict';
  const LANG = {ja:'日本語',en:'EN',zh:'中文'}; // Extend alongside legal.js.
  const C = {
    ja:{links:'運営・法的情報',back:'ホームへ戻る',updated:'更新日',version:'バージョン',unavailable:'このページは現在公開されていません。',loading:'読み込み中…',name:'お名前',email:'メールアドレス',phone:'電話番号（任意）',type:'お問い合わせ種別',body:'お問い合わせ内容',agree:'プライバシーポリシーを読み、個人情報の取り扱いに同意します。',submit:'送信',note:'パスワード、パスポート番号、クレジットカード番号等の機密情報は入力しないでください。',sent:'お問い合わせを受け付けました。予約が確定したわけではありません。',failed:'送信できませんでした。内容を確認し、再度お試しください。',select:'選択してください',termsAgreement:'利用規約とプライバシーポリシーを読み、同意します。',terms:'利用規約',privacy:'プライバシーポリシー',registrationError:'最新の利用規約・プライバシーポリシーへの同意が必要です。',types:['店舗情報','予約','サービス内容','掲載希望','登録店舗・キャスト','広告・業務提携','個人情報','その他']},
    en:{links:'Company & legal information',back:'Back to home',updated:'Updated',version:'Version',unavailable:'This page is not currently published.',loading:'Loading…',name:'Name',email:'Email address',phone:'Telephone (optional)',type:'Inquiry category',body:'Your inquiry',agree:'I have read the Privacy Policy and agree to the handling of my personal information.',submit:'Send inquiry',note:'Do not enter passwords, passport numbers, credit card numbers or other confidential information.',sent:'Your inquiry has been received. This does not confirm a booking.',failed:'Unable to send. Check your entries and try again.',select:'Please select',termsAgreement:'I have read and agree to the Terms of Service and Privacy Policy.',terms:'Terms of Service',privacy:'Privacy Policy',registrationError:'Please agree to the current Terms of Service and Privacy Policy.',types:['Venue information','Reservation','Services','Venue listing','Registered venue or cast','Advertising or partnership','Personal information','Other']},
    zh:{links:'运营与法律信息',back:'返回首页',updated:'更新日期',version:'版本',unavailable:'此页面目前未公开。',loading:'正在加载…',name:'姓名',email:'电子邮箱',phone:'电话号码（选填）',type:'咨询类别',body:'咨询内容',agree:'我已阅读隐私政策，并同意个人信息的处理。',submit:'发送咨询',note:'请勿输入密码、护照号码、信用卡号码等机密信息。',sent:'您的咨询已收到。这不代表预约已经确认。',failed:'发送失败，请检查内容后重试。',select:'请选择',termsAgreement:'我已阅读并同意服务条款和隐私政策。',terms:'服务条款',privacy:'隐私政策',registrationError:'请同意最新版的服务条款和隐私政策。',types:['店铺信息','预约','服务内容','申请入驻','已注册店铺或工作人员','广告或合作','个人信息','其他']}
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
  async function loadFooter(container,l) {
    if(!container)return;
    container.dataset.lang=l;
    const captured=l;
    try{
      const {pages}=await json('/api/legal/pages');
      if(!container.isConnected||container.dataset.lang!==captured)return;
      container.replaceChildren();if(!pages.length)return;
      container.setAttribute('aria-label',label(l).links);
      for(const p of pages) {const title=p.titles[locale(l)];if(title)container.append(el('a',title,{href:link(p.slug,l)}));}
    }catch{if(container.dataset.lang===captured)container.replaceChildren();}
  }
  async function populateRegister(modal,l) {
    const c=label(l), region=modal.querySelector('[data-legal-registration]'),button=modal.querySelector('[data-legal-register]');
    if(!region||!button)return;
    try{
      const s=await json('/api/legal/registration-agreement');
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
        await json('/api/legal/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.value,email:email.value,phone:phone.value,category:select.value,body:body.value,website:honeypot.value,language:locale(l),privacy_consent:box.checked,privacy_version:privacy.version})});
        form.reset();status.textContent=c.sent;
      }catch{status.textContent=c.failed;}finally{submit.disabled=false;}
    });
  }
  async function page(){
    const main=document.querySelector('[data-legal-page]');if(!main)return;
    const slug=location.pathname.split('/').filter(Boolean).pop(), q=new URLSearchParams(location.search);
    const l=locale(q.get('lang')||localStorage.getItem('tng_lang')||'en');const c=label(l);
    document.documentElement.lang=l==='zh'?'zh-Hans':l;
    try{localStorage.setItem('tng_lang',l);}catch{}
    document.getElementById('legal-back').textContent=c.back;document.getElementById('legal-back').href='/?lang='+l;
    const nav=document.getElementById('legal-languages');
    for(const [lang,title] of Object.entries(LANG))nav.append(el('a',title,{href:link(slug,lang),...(lang===l?{'aria-current':'page'}:{})}));
    const footer=document.getElementById('legal-footer');loadFooter(footer,l);
    try{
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
