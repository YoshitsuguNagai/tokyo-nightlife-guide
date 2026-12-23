/* Legal drafts/versions and inquiry inbox. All authorization is also enforced by the API. */
(() => {
  'use strict';
  const langs={ja:'日本語',en:'English',zh:'简体中文'};
  const actionNames={seed:'初期下書き',draft:'下書き保存',publish:'公開',hide:'非公開'};
  const tags={venue:'店舗情報',reservation:'予約',service:'サービス内容',listing:'掲載希望',partner:'登録店舗・キャスト',business:'広告・業務提携',privacy:'個人情報',other:'その他'};
  const e=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;for(const[k,v]of Object.entries(attrs))n.setAttribute(k,v);return n};
  const fmt=stamp=>stamp?new Date(stamp).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}):'—';
  const block=(title)=>e('section',undefined,{class:'legal-admin-box','aria-label':title});
  const button=(text,fn,ghost=false)=>{const b=e('button',text,{type:'button',class:'btn'+(ghost?' ghost':'')});b.addEventListener('click',fn);return b;};
  async function request(url,method='GET',body){
    const result=await API(url,{method,...(body?{body:JSON.stringify(body)}:{})});
    if(result?.error)throw Error(result.error);
    return result;
  }
  async function renderLegalAdmin(main){
    if(ME_ROLE!=='admin')return;
    main.replaceChildren(e('h2','法的ページ管理'));
    const msg=e('p','すべてのページは初期状態で非公開です。公開前には日本語・各翻訳の確認が必要です。非公開ページは一般ユーザーに表示されません。');main.append(msg,e('p','新規登録の規約同意欄は利用規約とプライバシーポリシーの両方が公開されている間のみ有効です。非公開の間は従来の登録を維持し、同意記録は作成しません。'));
    const status=e('p','',{role:'status',class:'legal-admin-status'});
    const pages=await request('/api/legal/admin/pages').catch(()=>null);
    if(!pages||!main.isConnected){if(main.isConnected)main.append(e('p','読み込みに失敗しました'));return;}
    const select=e('select',undefined,{'aria-label':'ページを選択'});for(const p of pages.pages)select.append(e('option',p.translations.ja?.title||p.slug,{value:p.slug}));
    const pageSection=block('編集・プレビュー');const bar=e('div',undefined,{class:'legal-admin-controls'});bar.append(select);
    const refresh=button('再読み込み',()=>load(select.value));bar.append(refresh);main.append(bar,status,pageSection);
    const inbox=block('お問い合わせ受信箱');inbox.append(e('h3','お問い合わせ受信箱'),e('p','お問い合わせ内容は管理者限定でこちらに保存されます。メールへの自動転送はありません。必要に応じ返信してください。'));
    const inboxContent=e('div');inbox.append(button('受信内容を表示',()=>renderInbox(inboxContent)),inboxContent);main.append(inbox);
    let current=null;let instruction=null;let fields={};let dirty=false;let serial=0;let busy=false;
    const importBox=block('確認用原稿の取り込み');
    importBox.append(e('h3','確認用原稿の取り込み'),e('p','別途受け取った非公開のJSON原稿を7ページ分だけ取り込みます。現在の下書きは変更履歴に保存され、既存の公開ページには影響しません。'));
    const file=e('input',undefined,{type:'file',accept:'.json,application/json','aria-label':'法的ページ原稿 JSON'});
    importBox.append(file,button('下書きに取り込む',async()=>{
      if(busy||!file.files[0]){status.textContent='原稿ファイルを選択してください。';return;}
      if(file.files[0].size>1000000){status.textContent='ファイルが大きすぎます。';return;}
      if(dirty){status.textContent='まず編集中の下書きを保存するか破棄してください。';return;}
      if(!confirm('7ページの下書きを更新しますか？どのページも公開されません。'))return;
      busy=true;
      try{
        const raw=JSON.parse(await file.files[0].text());
        const all=await request('/api/legal/admin/pages');
        const payload={pages:Object.fromEntries(all.pages.map(p=>[p.slug,{base_version:p.draft_version,translations:raw[p.slug]}]))};
        await request('/api/legal/admin/import','POST',payload);dirty=false;file.value='';
      }catch(x){status.textContent='取り込めませんでした：'+x.message;return;}
      finally{busy=false;}
      await load(select.value);status.textContent='7ページの下書きを保存しました。公開していません。';
    },true));main.append(importBox);
    function getContent(){return Object.fromEntries(pages.languages.map(l=>[l,{title:fields[l].title.value,body:fields[l].body.value}]))}
    function setContent(v){for(const l of pages.languages){fields[l].title.value=v[l]?.title||'';fields[l].body.value=v[l]?.body||'';}dirty=true;}
    async function load(slug){
      if(busy)return;
      if(dirty&&!confirm('保存されていない変更があります。破棄しますか？')){select.value=current.slug;return;}
      const ticket=++serial;status.textContent='読み込み中…';
      try{
        const all=await request('/api/legal/admin/pages');
        if(ticket!==serial||!main.isConnected)return;
        const p=all.pages.find(p=>p.slug===slug);
        if(!p)throw Error('unknown_page');
        current=p;dirty=false;fields={};pageSection.replaceChildren();
        pageSection.append(e('h3',p.translations.ja?.title||p.slug),e('p',(p.visible?'公開中':'非公開')+' · 最終更新 '+fmt(p.updated_at)+' · 下書き/管理版 '+p.draft_version+' · 公開版 '+(p.published_version??'なし')));
        if(p.visible)pageSection.append(e('a','公開ページを確認',{href:TNGLegal.link(slug,'ja'),target:'_blank',rel:'noopener noreferrer'}));
        for(const l of pages.languages){
          const group=block(langs[l]||l);group.append(e('h4',langs[l]||l));
          const title=e('input',undefined,{maxlength:'200','aria-label':(langs[l]||l)+' タイトル'});
          const body=e('textarea',undefined,{rows:'12',maxlength:'60000','aria-label':(langs[l]||l)+' 本文'});
          title.value=p.translations[l]?.title||'';body.value=p.translations[l]?.body||'';
          title.addEventListener('input',()=>dirty=true);body.addEventListener('input',()=>dirty=true);
          group.append(e('label','ページタイトル'),title,e('label','本文'),body);fields[l]={title,body};pageSection.append(group);
        }
        const preview=e('div',undefined,{class:'legal-admin-preview'});const previewLang=e('select',undefined,{'aria-label':'プレビュー言語'});
        pages.languages.forEach(l=>previewLang.append(e('option',langs[l]||l,{value:l})));
        const view=button('公開前プレビュー（未保存内容）',()=>{
          const values=getContent()[previewLang.value];
          preview.replaceChildren(e('h3',values.title),e('div','下書きプレビュー（非公開）',{class:'legal-admin-note'}));
          const article=e('article');TNGLegal.renderBody(article,values.body);preview.append(article);
        },true);
        const controls=e('div',undefined,{class:'legal-admin-controls'});controls.append(previewLang,view);
        pageSection.append(controls,preview);
        const save=button('下書き保存',async()=>{
          if(busy)return;busy=true;
          try{
            const saved=await request('/api/legal/admin/pages/'+slug+'/draft','PUT',{base_version:current.draft_version,translations:getContent()});
            current=saved;dirty=false;status.textContent='下書きを保存しました。';
          }catch(x){status.textContent='保存できませんでした：'+x.message;return;}finally{busy=false;}
          await load(slug);
        });
        instruction=e('p',slug==='legal-notice'?'住所・電話番号の公開方法、事業者情報、販売価格、決済・提供時期、返金条件等を確定し、法令要件を確認するまで公開しないでください。':slug==='cancellation'?'決済・返金条件が未確定の間は公開せず、確定後にすべての翻訳を確認してください。':slug==='privacy'?'個人情報取扱事業者の必要な開示事項、取得項目、委託先・国外移転、安全管理措置を実態に照らして確定してから公開してください。':'管理者がすべての翻訳・未確定事項を確認し、運営者の承認を得たうえで公開してください。');
        instruction.className='legal-admin-note';
        const check=e('input',undefined,{type:'checkbox',id:'legal-reviewed'});
        const checkedRow=e('label',undefined,{class:'legal-admin-review'});checkedRow.append(check,document.createTextNode(' 運営者の承認を得て、全言語・内容・公開可否を確認しました'));
        const requiresFinal=['legal-notice','cancellation','privacy'].includes(slug);
        const finalCheck=e('input',undefined,{type:'checkbox'});
        const finalRow=e('label',undefined,{class:'legal-admin-review'});finalRow.append(finalCheck,document.createTextNode(slug==='privacy'?' 個人情報の開示事項・委託先・国外移転・安全管理措置を実態と照合し確認しました':' 法令要件・事業者情報・決済方式・キャンセル料・返金条件の確定を確認しました'));
        const publish=button('確認済みの下書きを公開',async()=>{
          if(busy)return;
          if(dirty){status.textContent='最初に下書きを保存してください。';return;}
          if(!check.checked||(requiresFinal&&!finalCheck.checked)){status.textContent='確認欄を選択してください。';return;}
          if(!confirm('この版を公開しますか？一般のお客様が閲覧できるようになります。'))return;
          busy=true;try{current=await request('/api/legal/admin/pages/'+slug+'/visibility','POST',{action:'publish',base_version:current.draft_version,reviewed:true,finalized:requiresFinal&&finalCheck.checked});dirty=false;}
          catch(x){status.textContent='公開できません：'+x.message;return;}finally{busy=false;}
          await load(slug);status.textContent='公開しました。';
        });
        const hide=button('非公開にする',async()=>{
          if(busy)return;
          if(dirty){status.textContent='最初に下書きを保存してください。';return;}
          if(!confirm('公開中のページを非公開にしますか？'))return;
          busy=true;try{current=await request('/api/legal/admin/pages/'+slug+'/visibility','POST',{action:'hide',base_version:current.draft_version});dirty=false;}
          catch(x){status.textContent='非公開にできません：'+x.message;return;}finally{busy=false;}
          await load(slug);status.textContent='非公開にしました。';
        },true);
        const buttons=e('div',undefined,{class:'legal-admin-controls'});buttons.append(save,publish,hide);pageSection.append(instruction,checkedRow);if(requiresFinal)pageSection.append(finalRow);pageSection.append(buttons);
        const history=block('変更履歴');const hlist=e('div');history.append(e('h3','変更履歴'),hlist);pageSection.append(history);
        const versions=await request('/api/legal/admin/pages/'+slug+'/history').catch(()=>null);
        if(ticket!==serial||!history.isConnected)return;
        if(!versions){hlist.textContent='履歴を読み込めませんでした';return;}
        for(const r of versions){
          const row=e('div',undefined,{class:'legal-admin-controls legal-admin-history'});row.append(e('span','版 '+r.version+' · '+(actionNames[r.action]||r.action)+' · '+fmt(r.created_at)));
          row.append(button('内容を見る',async()=>{
            try{
              const snapshot=await request('/api/legal/admin/pages/'+slug+'/history/'+r.version);
              const l=previewLang.value;const v=snapshot.translations[l];preview.replaceChildren(e('h3',v.title),e('div','版 '+r.version+' · '+(langs[l]||l)+'（履歴）'));
              const article=e('article');TNGLegal.renderBody(article,v.body);preview.append(article);preview.scrollIntoView({block:'nearest'});
            }catch(x){status.textContent='履歴を読み込めませんでした：'+x.message;}
          },true));
          row.append(button('下書きとして復元',async()=>{
            if(!confirm('この版を編集欄に読み込みますか？保存するまで変更されません。'))return;
            try{const snap=await request('/api/legal/admin/pages/'+slug+'/history/'+r.version);setContent(snap.translations);status.textContent='履歴を編集欄に読み込みました。必要なら下書き保存してください。';}catch(x){status.textContent=x.message;}
          },true));hlist.append(row);
        }
        status.textContent='';
      }catch(x){status.textContent='読み込み失敗：'+x.message}
    }
    select.addEventListener('change',()=>load(select.value));
    await load(select.value);
  }
  async function renderInbox(host){
    host.replaceChildren(e('p','読み込み中…'));
    try{
      const contact=await request('/api/legal/admin/contacts');
      host.replaceChildren();if(!contact.length){host.textContent='未登録';return;}
      for(const row of contact){
        const card=block('問い合わせ '+row.id);card.append(e('h4','#'+row.id+' · '+(tags[row.category]||row.category)+' · '+(row.status==='new'?'未対応':'対応済み')),e('p',fmt(row.accepted_at)+' ｜ '+(langs[row.language]||row.language)+' ｜ プライバシー同意版 '+row.privacy_version));
        card.append(e('p','氏名：'+row.name),e('p','メール：'+row.email),e('p','電話：'+(row.phone||'—')));
        const body=e('p',row.body,{class:'legal-admin-contact-body'});card.append(body);
        const status=button(row.status==='new'?'対応済みにする':'未対応に戻す',async()=>{
          try{await request('/api/legal/admin/contacts/'+row.id+'/status','PUT',{status:row.status==='new'?'handled':'new'});await renderInbox(host);}catch(x){alert(x.message)}
        },true);card.append(status);host.append(card);
      }
    }catch(x){host.textContent='読み込み失敗：'+x.message;}
  }
  async function renderPartnerAgreement(main){
    if(!['store','cast'].includes(ME_ROLE))return;
    main.replaceChildren(e('h2','店舗・キャスト向け利用規約'));
    try{
      const r=await request('/api/legal/partner-agreement');
      if(!r.version){main.append(e('p','現在準備中です。公開後、この画面から確認・同意できます。'));return;}
      const p=await fetch('/api/legal/pages/partner-terms',{cache:'no-store'}).then(x=>x.json());
      if(p.version!==r.version){main.append(e('p','規約が更新されました。ページを再読み込みしてください。'));return;}
      const select=e('select',undefined,{'aria-label':'言語'});for(const l of Object.keys(p.translations))select.append(e('option',langs[l]||l,{value:l}));
      const article=block('規約本文');const readButton=()=>{article.replaceChildren(e('h3',p.translations[select.value].title));const a=e('article');TNGLegal.renderBody(a,p.translations[select.value].body);article.append(a)};
      select.addEventListener('change',()=>{readButton();const cb=main.querySelector('#partner-accept');if(cb)cb.checked=false;});readButton();
      main.append(e('p','バージョン '+r.version+' · 更新日 '+fmt(p.updated_at)),select,article);
      if(r.accepted_at){main.append(e('p','最新版に同意済み：'+fmt(r.accepted_at)));return;}
      const box=e('input',undefined,{type:'checkbox',id:'partner-accept'});
      const label=e('label',undefined,{class:'legal-admin-review'});label.append(box,document.createTextNode(' 規約を読み、内容に同意します'));
      const status=e('p','',{role:'status'});
      main.append(label,button('同意を記録する',async()=>{
        if(!box.checked){status.textContent='同意欄を選択してください。';return;}
        try{await request('/api/legal/partner-agreement','POST',{accepted:true,version:r.version,language:select.value});await renderPartnerAgreement(main);}catch(x){status.textContent='同意できません。最新版をご確認ください。';}
      }),status);
    }catch(x){main.append(e('p','読み込み失敗：'+x.message));}
  }
  async function partnerReminder(main){
    if(!['store','cast'].includes(ME_ROLE))return;
    try{
      const r=await request('/api/legal/partner-agreement');
      if(r.version&&!r.accepted_at&&main.isConnected){
        const banner=e('div',undefined,{class:'notice'});banner.append(document.createTextNode('店舗・キャスト向け利用規約が公開・更新されました。 '),button('規約を確認',()=>go('partner-agreement'),true));main.prepend(banner);
      }
    }catch{}
  }
  window.renderLegalAdmin=renderLegalAdmin;window.renderPartnerAgreement=renderPartnerAgreement;window.partnerReminder=partnerReminder;
})();
