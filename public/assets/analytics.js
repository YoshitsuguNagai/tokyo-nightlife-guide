/*
 * TNG's optional GA4 measurement. Basic Consent Mode: no Google tag or ping
 * before explicit consent. Activation additionally requires an approved published
 * privacy revision and the GA stream's Enhanced Measurement to be disabled.
 * Only the fixed route/event allowlists below may enter the Google tag.
 */
(() => {
  'use strict';
  const ID='G-MJQ5PPNDVV';
  const ORIGIN='https://tngtokyo.jp';
  const PREF='tng_analytics_choice_v1';
  const DAYS=180;
  const OFF='ga-disable-'+ID;
  const LANGS=['ja','en','zh'];
  const ALL_LANGS=[...LANGS,'ko'];
  const ROUTES=['home','stores','store','casts','cast','events','event','reviews','blogs','blog'];
  const LEGAL=['about','terms','privacy','legal-notice','cancellation','contact','partner-terms'];
  const GUIDE=['tokyo-nightlife-beginners-guide','best-clubs-roppongi','how-to-enjoy-japanese-clubs','roppongi-vip-private-rooms'];
  const COPY={
    ja:{title:'アクセス解析Cookie',body:'同意すると、Google Analyticsを利用して閲覧状況を分析し、サービスを改善します。同意しなくてもご利用いただけます。広告目的の計測は行いません。Cookie設定からいつでも変更できます。',accept:'同意する',decline:'拒否する',privacy:'プライバシーポリシー',settings:'Cookie設定'},
    en:{title:'Analytics cookies',body:'With your consent, we use Google Analytics to understand site use and improve our service. You can use the site without agreeing. We do not use advertising tracking. You can change your choice at any time in Cookie settings.',accept:'Accept',decline:'Decline',privacy:'Privacy Policy',settings:'Cookie settings'},
    zh:{title:'分析 Cookie',body:'经您同意，我们将使用 Google Analytics 了解网站使用情况并改善服务。拒绝后仍可正常使用网站。我们不进行广告追踪。您可随时在 Cookie 设置中更改选择。',accept:'同意',decline:'拒绝',privacy:'隐私政策',settings:'Cookie 设置'},
    ko:{title:'접속 분석 쿠키',body:'동의하시면 Google Analytics를 사용하여 사이트 이용 현황을 분석하고 서비스를 개선합니다. 동의하지 않아도 사이트를 이용할 수 있습니다. 광고 목적의 추적은 하지 않습니다. 쿠키 설정에서 언제든지 선택을 변경할 수 있습니다.',accept:'동의',decline:'거부',privacy:'개인정보 처리방침',settings:'쿠키 설정'}
  };
  // Korean analytics is never activated by preview or Korean release alone.
  // It must have separate approval of the exact published privacy translation.
  const lang=v=>v==='zh-Hans'?'zh':v==='ko'?'ko':LANGS.includes(v)?v:'en';
  const uiLang=()=>lang(document.documentElement.lang);
  const intId=v=>/^[1-9]\d{0,8}$/.test(String(v))?Number(v):null;
  const consentOff={analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'};
  const consentOn={...consentOff,analytics_storage:'granted'};
  let approved=0, koApproved=0, koChoice=false, choice=null, current=null, lastSent=null, previousLocation='', loaded=false, gateReady=false, isSPA=false;
  let banner=null, settings=null, opened=false, privateModal=false;
  let tag=null;
  window[OFF]=true;
  const hostOK=location.origin===ORIGIN;
  function loggedIn(){
    try{return !!(localStorage.getItem('tng_token')||localStorage.getItem('tng_admin_token'));}catch{return true;}
  }
  // An arbitrary URL can be supplied by someone else. Refuse unsuitable
  // documents entirely, rather than hoping Analytics' redaction catches them.
  function publicPath(){
    const path=location.pathname;
    return hostOK&&(path==='/'||path==='/index.html'||path==='/contact.html'||
       LEGAL.some(s=>path==='/legal/'+s)||
       ALL_LANGS.some(l=>GUIDE.some(s=>path==='/guides/'+l+'/'+s+'.html')));
  }
  const localeApproved=l=>LANGS.includes(l)||(l==='ko'&&koApproved>0);
  const localeConsented=l=>localeApproved(l)&&choice==='accept'&&(l!=='ko'||koChoice);
  function safeURL(){
    if(!publicPath()||location.hash||!localeApproved(uiLang()))return false;
    const path=location.pathname;
    if(path.startsWith('/guides/ko/')&&(uiLang()!=='ko'||!localeApproved('ko')))return false;
    const qs=new URLSearchParams(location.search), seen=new Set();
    if(qs.get('lang')==='ko'&&uiLang()!=='ko')return false;
    for(const [k,v] of qs){
      if(seen.has(k))return false;seen.add(k);
      if(k==='lang'&&localeApproved(v))continue;
      if((path==='/'||path==='/index.html')&&k==='page'&&v==='stores'&&!['store','cast','event','blog'].some(x=>qs.has(x)))continue;
      if((path==='/'||path==='/index.html')&&['store','cast','event'].includes(k)&&intId(v))continue;
      if((path==='/'||path==='/index.html')&&k==='blog'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v))continue;
      if(path==='/contact.html'&&((k==='booking'&&v==='1')||(k==='target'&&['store','cast','general'].includes(v))))continue;
      return false;
    }
    return true;
  }
  function eligible(){
    return gateReady&&approved>0&&safeURL()&&!loggedIn()&&!privateModal&&!!current&&current.language===uiLang()&&localeConsented(current.language);
  }
  function pref(){
    koChoice=false;
    try{
      const p=JSON.parse(localStorage.getItem(PREF)||'null');
      if(p&&p.version===approved&&Number.isFinite(p.expires)&&p.expires>Date.now()&&['accept','decline'].includes(p.choice)){
        koChoice=p.choice==='accept'&&koApproved>0&&p.ko_translation_version===koApproved;return p.choice;
      }
    }catch{}
    return null;
  }
  function clearCookies(){
    // GA creates first-party cookies. Clear host-only and configured-domain
    // copies; do not touch account, language, or service cookies.
    try{
      for(const part of document.cookie.split(';')){
        const name=part.split('=')[0].trim();
        if(!/^_ga(?:_[A-Za-z0-9_-]+)?$/.test(name))continue;
        for(const domain of ['', '; Domain=tngtokyo.jp', '; Domain=.tngtokyo.jp'])
          document.cookie=name+'=; Max-Age=0; Path=/; SameSite=Lax; Secure'+domain;
      }
    }catch{}
  }
  function stop(removeCookies=false){
    window[OFF]=true;
    if(removeCookies){
      if(loaded)try{tag('consent','update',consentOff);}catch{}
      clearCookies();
    }
  }
  function params(){
    return {
      page_location:current.url,
      page_title:current.title,
      page_referrer:current.referrer||ORIGIN+'/',
      page_type:current.kind,
      content_language:current.language
    };
  }
  function start(){
    if(!eligible()){stop();return false;}
    if(!loaded){
      // Do not add another Google tag if the deployed document already owns
      // one. Its behavior cannot be guaranteed by this module.
      if(window.gtag||document.querySelector('script[src*="googletagmanager.com"],script[src*="google-analytics.com"]')){
        stop();return false;
      }
      window.dataLayer=window.dataLayer||[];
      tag=function(){window.dataLayer.push(arguments);};
      window.gtag=tag;
      window[OFF]=false;
      tag('consent','default',consentOff);
      tag('consent','update',consentOn);
      tag('set',{
        ...params(),allow_google_signals:false,allow_ad_personalization_signals:false,
        ads_data_redaction:true,url_passthrough:false,ignore_referrer:true
      });
      tag('js',new Date());
      tag('config',ID,{
        ...params(),send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,
        cookie_domain:'tngtokyo.jp',cookie_path:'/',cookie_expires:DAYS*86400,cookie_update:false,
        ignore_referrer:true
      });
      // Keep even HTTP request headers from carrying the source page's URL.
      const ref=document.createElement('meta');ref.name='referrer';ref.content='no-referrer';document.head.append(ref);
      const script=document.createElement('script');
      script.async=true;script.referrerPolicy='no-referrer';
      script.src='https://www.googletagmanager.com/gtag/js?id='+ID;
      script.id='tng-ga4-tag';
      loaded=true;document.head.append(script);
    }else if(window[OFF]){
      window[OFF]=false;
      tag('consent','update',consentOn);
    }
    return true;
  }
  function syncContext(){
    if(!eligible()||!start())return false;
    // Update safe context for automatically collected session/engagement
    // events too. Enhanced Measurement must be off at the stream level.
    tag('set',params());
    return true;
  }
  function emit(name,fields={}){
    if(!eligible()||!start())return;
    // No general event API is exposed; all callers use specific enums/IDs.
    tag('event',name,{...params(),...fields,send_to:ID});
  }
  function sendView(){
    if(!current||!eligible()){stop();return;}
    if(!syncContext()||lastSent===current.key)return;
    lastSent=current.key;
    emit('page_view');
    if(current.kind==='store')emit('store_detail_view',current.storeId?{store_id:current.storeId}:{});
    if(current.kind==='cast')emit('cast_detail_view');
    previousLocation=current.url;
  }
  function setPage({key,kind,url,title,language,storeId}){
    const referrer=current&&current.key===key?current.referrer:previousLocation;
    current={key,kind,url:ORIGIN+url,title:'TNG | '+title,language:lang(language),storeId,referrer};
    if(gateReady){refreshUI();sendView();}
  }
  const titles={home:'Home',stores:'Venue list',store:'Venue detail',casts:'Cast list',cast:'Cast detail',events:'Event list',event:'Event detail',reviews:'Reviews',blogs:'Guides',blog:'Guide article'};
  function begin(page){
    if(!ROUTES.includes(page?.name)){current=null;lastSent=null;stop();if(banner)banner.hidden=true;}
  }
  function view(page,language,valid=true){
    isSPA=true;
    if(!page||!ROUTES.includes(page.name)||!valid){
      current=null;lastSent=null;stop();refreshUI();return;
    }
    const kind=page.name,storeId=kind==='store'?intId(page.arg):null;
    const url=kind==='home'?'/':kind==='store'&&storeId?'/?store='+storeId:'/?view='+kind;
    setPage({key:page,kind,url,title:titles[kind],language,storeId});
  }
  function staticPage(){
    if(!safeURL())return;
    const path=location.pathname;
    if(path==='/contact.html')setPage({key:path,kind:'concierge',url:path,title:'Concierge inquiry',language:uiLang()});
    else if(LEGAL.some(s=>path==='/legal/'+s))setPage({key:path,kind:'legal',url:path,title:'Legal information',language:uiLang()});
    else for(const l of ALL_LANGS)for(const s of GUIDE)if(path==='/guides/'+l+'/'+s+'.html')
      setPage({key:path,kind:'guide',url:path,title:'Guide article',language:l});
  }
  function areaSearch(area,type){
    const id=intId(area);
    if(id&&['stores','casts'].includes(type))emit('area_search',{area_id:id,search_type:type});
  }
  function languageChange(to,from){
    if(to==='ko'||from==='ko'){
      // Do not send an entry or exit event when Korean is not approved and
      // explicitly consented to. The transition will resume only in a locale
      // eligible for measurement, through the normal page-render callback.
      if(localeConsented(to)&&localeConsented(from)&&to!==from)emit('language_switch',{from_language:from,to_language:to});
      stop();return;
    }
    if(LANGS.includes(to)&&LANGS.includes(from)&&to!==from)emit('language_switch',{from_language:from,to_language:to});
  }
  function contactComplete(){
    // Called only after the site's legal contact API says {ok:true}.
    if(current&&current.kind==='legal'&&location.pathname==='/legal/contact')emit('contact_complete');
  }
  function privacyStart(){
    privateModal=true;stop();
    if(banner)banner.hidden=true;
  }
  function provider(host){
    if(['instagram.com','www.instagram.com'].includes(host))return 'instagram';
    if(['tiktok.com','www.tiktok.com','vm.tiktok.com','vt.tiktok.com'].includes(host))return 'tiktok';
    if(['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(host))return 'youtube';
    if(['x.com','www.x.com','twitter.com','www.twitter.com'].includes(host))return 'x';
    if(['facebook.com','www.facebook.com','m.facebook.com','fb.com'].includes(host))return 'facebook';
    if(['line.me','lin.ee'].includes(host))return 'line';
    if(['wa.me','api.whatsapp.com','www.whatsapp.com'].includes(host))return 'whatsapp';
    return null;
  }
  function clicked(e){
    if(!eligible())return;
    const a=e.target instanceof Element?e.target.closest('a[href]'):null;
    if(!a||a.closest('#tng-cookie-banner'))return;
    const l=a.dataset.contactLang||a.getAttribute('hreflang')||null;
    let u;
    try{u=new URL(a.href,ORIGIN);}catch{return;}
    // The legal nav has no hreflang; read its fixed language parameter only.
    if(l||a.closest('#legal-languages')){
      const v=l==='zh-Hans'?'zh':l||u.searchParams.get('lang');
      languageChange(v,uiLang());
    }
    if(u.origin===ORIGIN&&u.pathname==='/contact.html'){
      const target=u.searchParams.get('target');
      const safeTarget=['store','cast'].includes(target)?target:'general';
      emit(u.searchParams.get('booking')==='1'?'booking_click':'consultation_click',{target_type:safeTarget});return;
    }
    if(location.pathname==='/contact.html'&&a.closest('#contactChannels')){
      const p=u.protocol==='mailto:'?'email':provider(u.hostname);
      if(p)emit('contact_channel_click',{provider:p});
      return;
    }
    if(u.protocol==='https:'&&u.origin!==ORIGIN){
      const p=provider(u.hostname);
      if(p)emit('external_sns_click',{provider:p});
    }
  }
  function element(tagName,text,cls){
    const node=document.createElement(tagName);
    if(text!==undefined)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  }
  function makeUI(){
    if(banner)return;
    const css=document.createElement('link');css.id='tng-analytics-css';css.rel='stylesheet';css.href='/assets/analytics.css?v=1';document.head.append(css);
    settings=element('button',undefined,'tng-cookie-settings');settings.type='button';settings.id='tng-cookie-settings';
    settings.addEventListener('click',()=>{opened=true;refreshUI();banner.querySelector('button')?.focus();});
    const foot=document.querySelector('footer')||document.querySelector('main')||document.body;
    foot.append(settings);
    banner=element('aside',undefined,'tng-cookie-banner');banner.id='tng-cookie-banner';banner.hidden=true;
    banner.setAttribute('role','region');banner.setAttribute('aria-labelledby','tng-cookie-title');
    document.body.append(banner);
  }
  function changeChoice(value){
    if(!['accept','decline'].includes(value)||!approved||!localeApproved(uiLang()))return;
    const wasConsented=localeConsented(uiLang());
    if(value==='decline')koChoice=false;
    else if(uiLang()==='ko')koChoice=true;
    choice=value;opened=false;
    try{localStorage.setItem(PREF,JSON.stringify({choice,version:approved,expires:Date.now()+DAYS*86400000,...(koChoice?{ko_translation_version:koApproved}:{})}));}catch{}
    if(value==='accept'&&!wasConsented)lastSent=null;
    if(value==='decline'){stop(true);lastSent=null;previousLocation='';}
    refreshUI();sendView();
    settings?.focus({preventScroll:true});
  }
  function refreshUI(){
    if(!gateReady||approved<=0||!publicPath()||!localeApproved(uiLang())){
      if(banner)banner.hidden=true;
      if(settings)settings.hidden=true;
      return;
    }
    makeUI();
    const t=COPY[uiLang()];
    settings.textContent=t.settings;
    settings.hidden=false;
    const needsChoice=!choice||(uiLang()==='ko'&&choice==='accept'&&!koChoice);
    const visible=opened||(needsChoice&&safeURL()&&!!current&&current.language===uiLang()&&!loggedIn()&&!privateModal);
    banner.hidden=!visible;
    if(!visible)return;
    const heading=element('h2',t.title);heading.id='tng-cookie-title';
    const text=element('p',t.body);
    const links=element('p',undefined,'tng-cookie-links');
    const policy=element('a',t.privacy);policy.href='/legal/privacy?lang='+uiLang();links.append(policy);
    const buttons=element('div',undefined,'tng-cookie-actions');
    for(const [value,label] of [['decline',t.decline],['accept',t.accept]]){
      const b=element('button',label);b.type='button';b.addEventListener('click',()=>changeChoice(value));buttons.append(b);
    }
    banner.replaceChildren(heading,text,links,buttons);
  }
  async function verifyKorean(conf,revision){
    if(conf?.ko_analytics_enabled!==true||conf.approved_privacy_version!==revision||
       !Number.isSafeInteger(conf.approved_ko_privacy_translation_version)||conf.approved_ko_privacy_translation_version<=0)return 0;
    try{
      const [site,koLegal]=await Promise.all([
        fetch('/api/settings',{cache:'no-store'}).then(r=>r.ok?r.json():null),
        fetch('/api/legal/ko/pages',{cache:'no-store'}).then(r=>r.ok?r.json():null)
      ]);
      const ko=koLegal?.pages?.find(p=>p.slug==='privacy');
      if(site?.ko_public===true&&ko?.released===true&&ko.preview===false&&ko.source_language==='ko'&&ko.base_version===revision&&
         ko.translation_version===conf.approved_ko_privacy_translation_version&&typeof ko.title==='string'&&ko.title.trim())
        return ko.translation_version;
    }catch{}
    return 0;
  }
  async function setup(){
    if(!publicPath())return;
    try{
      const [conf,policy]=await Promise.all([
        fetch('/assets/analytics-config.json',{cache:'no-store'}).then(r=>r.ok?r.json():null),
        fetch('/api/legal/pages',{cache:'no-store'}).then(r=>r.ok?r.json():null)
      ]);
      const revision=policy?.pages?.find(p=>p.slug==='privacy'&&LANGS.every(l=>typeof p.titles?.[l]==='string'&&p.titles[l].trim()))?.version;
      if(!Number.isSafeInteger(revision)||revision<=0||conf?.approved_privacy_version!==revision){
        stop(true);return;
      }
      approved=revision;
      // Independent operator gate: all three conditions must match current
      // released Korean policy. An old EN/JA/ZH consent never opts into KO.
      koApproved=await verifyKorean(conf,revision);
      choice=pref();gateReady=true;privateModal=!!document.querySelector('.modal');
      if(choice!=='accept')clearCookies();
      if(!isSPA&&!document.querySelector('#app'))staticPage();
      refreshUI();sendView();
      document.addEventListener('click',clicked,true);
      const modalObserver=new MutationObserver(()=>{
        const has=!!document.querySelector('.modal');
        if(privateModal!==has){
          privateModal=has;
          if(has){stop();if(banner)banner.hidden=true;}else{refreshUI();sendView();}
        }
      });
      // Track only direct modal insertion/removal, never its fields or contents.
      modalObserver.observe(document.body,{childList:true});
      new MutationObserver(()=>{if(!isSPA&&!document.querySelector('#app'))staticPage();refreshUI();sendView();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
      window.addEventListener('hashchange',()=>{if(!safeURL())stop();refreshUI();sendView();});
      window.addEventListener('pageshow',async e=>{if(e.persisted){
        if(koApproved>0){
          // Recheck an independently released Korean privacy version after
          // browser back/forward restoration. Stay disabled during the check.
          stop();koApproved=0;koChoice=false;
          try{
            const latest=await fetch('/assets/analytics-config.json',{cache:'no-store'}).then(r=>r.ok?r.json():null);
            koApproved=await verifyKorean(latest,approved);
          }catch{}
        }
        choice=pref();if(choice!=='accept')stop(true);refreshUI();sendView();
      }});
      window.addEventListener('storage',e=>{
        if(e.key===PREF||e.key===null){const hadConsent=localeConsented(uiLang());choice=pref();if(choice!=='accept'){stop(true);lastSent=null;previousLocation='';}else if(!hadConsent&&localeConsented(uiLang()))lastSent=null;}
        if(e.key==='tng_token'||e.key==='tng_admin_token'||e.key===null){if(loggedIn())stop();}
        refreshUI();sendView();
      });
    }catch{stop(true);}
  }
  window.TNGAnalytics={begin,view,areaSearch,languageChange,contactComplete,privacyStart};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup,{once:true});else setup();
})();
