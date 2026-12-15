import {carouselSlides,replaceHeroPhoto} from './carousel.js';
import {studioCarousel,appendToCarousel} from './studio-preview.js';
import {showChoices,bindCardDrag,moveCard,animateReorder,installCardLight} from './dashboard-controls.js';
import {newPhotoRefs,mergeUploadOrder,MAX_GALLERY_PHOTOS} from './composition.js';
import {openUpload,uploadRoute,readUploadSnapshot,destinationsFor} from './upload-dialog.js';
import {openPublication} from './publication-dialog.js';
import {mountEmailLogin} from './email-login.js';
import {homeCard,themeManager,sectionFields,mountSectionTools,requestSectionName,confirmSectionRemoval} from './section-manager.js';
import {mountArrangement} from './section-controls.js';
import {mountFolioEditor} from './folio-editor.js';
import {api,esc as e,media,icon} from './shared.js';
import {confirmPhotoAction,mountPhotoLibrary,rememberUpload,photoLibraryMarkup,filterLibraryBySection,mountSectionLibrary,photoFieldsValue,photoNotice,sectionDirectory,sectionOption,sectionLabel,homePlacements} from './library.js';
const $=q=>document.querySelector(q),root=$('#dashboard');
const remoteAdmin=location.hostname==='admin.lsxbio.com';
const previewHome=remoteAdmin?'/preview':'/';
let creatingSeries=false,pendingSeries,activeTheme,focusTheme;
let model,tab='folio',selection={},editOrder=[],studio,formDirty=false;
const navIcons={photos:'M3 5h18v14H3z M3 15l5-5 4 4 3-3 6 6',collections:'M3 7h7l2 2h9v11H3z M4 4h8l2 2h6',folio:'M3 4h18v16H3z M14 4v16 M5 15l3-3 3 3',site:'M3 7h18 M3 17h18 M8 4v6 M16 14v6',discussion:'M3 4h18v13H8l-5 4z'};
const navIcon=k=>'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="'+navIcons[k]+'"/></svg>';
let syncPlacement=()=>{},refreshAfterUpload=()=>{};
let arrangement;
const hasEdits=(withinTheme=false)=>formDirty||Boolean(studio?.dirty())||(!withinTheme&&Boolean(arrangement?.dirty()));
function canLeave(withinTheme=false){return !hasEdits(withinTheme)||confirm('离开会放弃未保存的修改。继续？')}
window.addEventListener('beforeunload',ev=>{if(hasEdits()){ev.preventDefault();ev.returnValue=''}});
const tabs={folio:'首页编排',collections:'主题与子版块',photos:'作品库',site:'网站资料',discussion:'留言审核'};
const hints={folio:'调整首页入口顺序、配图与文字样式。',photos:'上传照片，整理作品信息与展示位置。',collections:'主题名称同步到首页卡片。选择子版块后，可直接从作品库选片。',site:'管理网站署名、简介与联系方式。',discussion:'管理作品留言与审核状态。'};
const brand=()=>'<a class="brand" href="/" aria-label="LSXBIO 首页"><span>'+icon('mount',25)+'</span>LSXBIO</a>';
const all=k=>model.entries.filter(r=>r.kind===k),get=id=>model.entries.find(r=>r.id===id);
const text=(name,label,value,limit,required=false)=>'<label>'+label+'<input name="'+name+'" maxlength="'+limit+'" value="'+e(value)+'" '+(required?'required':'')+'></label>';
const area=(n,l,v,limit)=>'<label>'+l+'<textarea name="'+n+'" maxlength="'+limit+'">'+e(v)+'</textarea></label>';
let statusTimer;
function say(msg,brief=false){
 clearTimeout(statusTimer);
 const status=$('#status');if(!status)return;
 status.textContent=msg;
 if(brief&&msg)statusTimer=setTimeout(()=>{status.textContent=''},3000);
}
const listen=(sel,evt,fn)=>{const el=$(sel);if(el)el.addEventListener(evt,async ev=>{try{await fn(ev)}catch(er){say(er.message)}})};
async function reload(msg=''){
 try{
   model=await api('/api/admin?messages=none');
   render();say(msg);
   if(model.publishing)refreshPublication();
 }catch(er){if(er.status===401)login();else root.textContent=er.message}
}
let publicationRefresh=0;
async function refreshPublication(){
 const ticket=++publicationRefresh;
 try{
   // The dialog can be dismissed while Cloudflare is still working.
   while((await api('/api/admin/publication?status=only')).busy){
     if(ticket!==publicationRefresh||!$('#header-publish'))return;
     await new Promise(resolve=>setTimeout(resolve,1500));
   }
   const owner=model;
   const fresh=await api('/api/admin?messages=none');
   if(ticket!==publicationRefresh||model!==owner||!$('#header-publish'))return;
   // A release can submit selections. Merge new revisions even if the
   // publisher was opened on the homepage, without recreating a dirty form.
   const byId=new Map(fresh.entries.map(row=>[row.id,row]));
   let submitted=false;
   for(const [i,old] of model.entries.entries()){
     const row=byId.get(old.id);
     if(!row||row.rev<old.rev)continue;
     if(row.rev>old.rev&&['photo','collection'].includes(row.kind)){
       model.entries[i]=row;submitted=true;
     }else if(row.kind==='photo'){
       old.siteStatus=row.siteStatus;old.inRelease=row.inRelease;
     }
   }
   if(submitted&&!hasEdits()&&!document.querySelector('dialog[open],#edit[aria-busy=true]')&&['photos','collections'].includes(tab)){
     render();return;
   }
   if(tab==='photos')refreshAfterUpload();
 }catch{if($('#header-publish'))say('发布状态暂未同步，请刷新页面核对。')}
}
function login(){
 navResize.disconnect();
 publicationRefresh++;
 studio?.destroy();studio=null;
 if(remoteAdmin){mountEmailLogin(root,brand(),reload);return}
 root.innerHTML='<div class="login-brand">'+brand()+'</div><section class="login-wrap"><div class="login-art" aria-hidden="true"></div><section class="login"><h1>登录摄影工作室</h1><p>打开项目内的 <code>.local/admin-password.txt</code>，输入首次启动时生成的本机口令。</p><form id="login"><label>管理口令<input name="password" type="password" required autocomplete="current-password"></label><button class="solid">登录</button></form><p id="status" role="status"></p></section></section>';
 const art=root.querySelector('.login-art');api('/api/catalog').then(c=>{const photo=carouselSlides(c.folio,c.photos,c.collections)[0]?.photo;if(!photo||!art.isConnected)return;const img=new Image();img.alt='';img.src=media(photo.id,'cover');art.append(img);const title=document.createElement('span');title.textContent=photo.title;art.append(title)}).catch(()=>{});
 listen('#login','submit',async ev=>{ev.preventDefault();await api('/api/login','POST',{password:ev.target.elements.password.value});await reload()});
}
function studioToolbar(){
 return `<header class="topbar">
   <div class="crumb"><span class="studio-mark">${icon('mount',19)}</span><strong>LSX</strong><span class="crumb-page">${icon('right',12)}${e(tabs[tab])}</span></div>
   <div class="header-tools">
     <button type="button" id="header-upload" class="header-upload solid" aria-haspopup="dialog"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m-4.5 4.5L12 3l4.5 4.5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/></svg>上传照片</button>
     <button type="button" id="header-publish" aria-haspopup="dialog"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m21 3-6.4 18-4-7.6L3 9.4 21 3Zm0 0L10.6 13.4"/></svg>发布到主站</button>
     <a class="visit-site" href="${previewHome}" target="_blank" rel="noopener" title="查看已提交的内容。待发布选片可在「发布到主站」中预览。">站点预览 ${icon('out',14)}</a>
   </div>
 </header>`;
}
function render(keepOrder=false){
 const pending=keepOrder===true?arrangement?.pending():undefined;
 arrangement=undefined;
 studio?.destroy();studio=null;formDirty=false;syncPlacement=()=>{};refreshAfterUpload=()=>{};
 const nav=(keys)=>keys.map(k=>'<button type="button" data-tab="'+k+'" aria-current="'+(k===tab?'page':'false')+'">'+navIcon(k)+'<span>'+tabs[k]+'</span></button>').join('');
 const liveHome=get('folio')?.live;
 const hero=liveHome&&get(studioCarousel(liveHome,model.entries,{includeQueued:false}).rows.find(r=>r.photo)?.id);
 if(hero)document.body.style.setProperty('--workspace-image','url("'+media(hero.id)+'")');
 root.innerHTML='<div class="shell"><aside class="sidebar">'+brand()+'<nav class="side" aria-label="工作室导航"><div class="nav-label">内容管理</div>'+nav(['folio','collections','photos'])+'<div class="nav-label">设置</div>'+nav(['site','discussion'])+'</nav><div class="side-foot">'+(hero?'<a href="/" class="current-cover"><img alt="" src="'+media(hero.id)+'"><span><small>当前首页首图</small><strong>'+e(hero.live?.title||hero.draft.title)+'</strong></span></a>':'')+'<button type="button" id="logout">退出登录</button></div></aside><section class="panel" data-panel="'+tab+'">'+studioToolbar()+'<div class="page-heading"><div><h1>'+tabs[tab]+'</h1><p>'+hints[tab]+'</p></div><div class="page-actions"></div></div><p id="status" role="status"></p><div id="region"></div></section></div>';
 root.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{if(b.dataset.tab===tab||!canLeave())return;tab=b.dataset.tab;history.replaceState(null,'','#'+tab);render()});listen('#logout','click',async()=>{if(!canLeave())return;await api('/api/logout','POST');login()});
 $('#header-upload').onclick=()=>launchUpload();
 $('#header-publish').onclick=()=>openPublication({dirty:hasEdits(),entries:model.entries,previewHome,onSettled:refreshPublication});
 if(remoteAdmin){
   for(const link of root.querySelectorAll('.current-cover,.brand'))link.href=previewHome;
 }
 if(tab==='discussion')discussion();else editor(false,pending);
 showChoices(root);
 navResize.disconnect();
 navResize.observe(root.querySelector('.side'));
 revealActiveTab();
}

function revealActiveTab(){
 const nav=root.querySelector('.side'),active=nav?.querySelector('[aria-current=page]');
 if(!active||nav.scrollWidth<=nav.clientWidth)return;
 const bounds=nav.getBoundingClientRect(),box=active.getBoundingClientRect();
 if(box.right>bounds.right)nav.scrollLeft+=box.right-bounds.right+6;
 else if(box.left<bounds.left)nav.scrollLeft-=bounds.left-box.left+6;
}
// Loading the message list can add a scrollbar without resizing the window.
const navResize=new ResizeObserver(revealActiveTab);

function matchesPlacement(base,result,destination,photos){
 if(base.id!==result.entry.id)return false;
 if(base.rev===result.previousRev)return true;
 // A retry can observe the earlier append after its response was lost.
 const draft=structuredClone(base.draft);
 const target=destination.startsWith('module:')?draft.modules?.find(m=>m.id===destination.slice(7)):draft;
 if(!target)return false;
 target.photos=mergeUploadOrder(target.photos,photos);
 if(base.kind==='collection'&&!draft.cover)draft.cover=target.photos[0]||'';
 return JSON.stringify(draft)===JSON.stringify(result.entry.draft)&&JSON.stringify(base.live)===JSON.stringify(result.entry.live);
}
function cacheEntry(entry){
 const index=model.entries.findIndex(item=>item.id===entry.id);
 if(index<0)model.entries.push(entry);else if(model.entries[index].rev<=entry.rev)model.entries[index]=entry;
}
function syncQueue(ids){
 if(!ids)return;
 const queued=new Set(ids);
 for(const row of all('photo'))row.inRelease=queued.has(row.id);
}
function themeOrder(){
 const f=get('folio').draft;
 return [...new Set([...f.plates,...f.details].map(c=>c.target).concat(all('theme').map(t=>t.id)))].map(get).filter(Boolean);
}
function sectionOptions(photoId=''){
 const occupied=photoId&&all('collection').some(c=>c.draft.photos.includes(photoId)||c.live?.photos.includes(photoId));
 if(occupied)return '';
 return '<optgroup label="主题下的子版块">'+[...sectionDirectory(model.entries).values()].map(sectionOption).join('')+'</optgroup>';
}
function uploadDestinations(){
 return destinationsFor(model.entries);
}
function launchUpload(initialDestination=''){
 if(document.querySelector('.upload-dialog'))return;
 openUpload({
   initialDestination,destinations:uploadDestinations(),
   onPhoto:cacheEntry,canView:()=>canLeave(),canReview:()=>!hasEdits(),
   readSection:(id,order)=>readUploadSnapshot(id,order,model.entries),
   async place(destination,photos,batch,order){
     if(studio&&destination.startsWith('module:')){
       const target=studio.read().modules.find(m=>m.id===destination.slice(7));
       if(target&&mergeUploadOrder(target.photos,photos).length>MAX_GALLERY_PHOTOS)throw Error('该模块最多放 500 张照片。已上传的照片保存在作品库。');
     }
     const result=await api('/api/admin/upload-placement','POST',{destination,photos,batch,order},AbortSignal.timeout(30000));
     syncPlacement(result,destination,result.order||photos);cacheEntry(result.entry);syncQueue(result.queuedPhotos);
     return result;
   },
   onDone(ids,inspect,review,hadDeletions){
     rememberUpload(ids,inspect);
     if(inspect&&ids.length){
       tab='photos';selection.photos=ids[0];
       history.replaceState(null,'','#photos');render();
       $('#last-upload').focus({preventScroll:true});
       $('.library-summary').scrollIntoView({block:'start'});
     }else{
       if(ids.length||hadDeletions){
         if(!hasEdits())render();else refreshAfterUpload();
       }
       $('#header-upload')?.focus({preventScroll:true});
       if(review)$('#header-publish')?.click();
     }
   }
 });
}
function galleryDestinations(){
 const modules=get('folio')?.draft.modules||[];
 return modules.length?'<optgroup label="首页照片模块">'+modules.map(m=>'<option value="module:'+e(m.id)+'">'+e(m.title)+'</option>').join('')+'</optgroup>':'';
}
async function savePlacement(folio,slot,ids){
 const value=structuredClone(folio.draft),[type,key]=slot.split(':');
 if(type==='module'){
   const module=value.modules?.find(m=>m.id===key);if(!module)throw Error('找不到所选模块。');
   module.photos=[...new Set([...module.photos,...ids])];
   if(module.photos.length>MAX_GALLERY_PHOTOS)throw Error('该模块最多放 500 张照片，请先移出部分照片。');
 }else if(type==='plates'||type==='details'){
   value[type][Number(key)].image=ids[0];
 }else if(type==='hero'){
   if(key==='append')appendToCarousel(value,model.entries,ids);
   else replaceHeroPhoto(value,Number(key),ids[0]);
 }else throw Error('请选择放置位置。');
 const result=await api('/api/admin/entries/folio','POST',{action:'draft',rev:folio.rev,value});
 result.entries.forEach(cacheEntry);
}
function placementFields(photo){
 const f=get('folio')?.draft;if(!f)return '';
 const hero=photo.draft.demo||f.removedModules?.includes('hero')?'':'<optgroup label="首页轮播"><option value="hero:append">追加到轮播末尾</option>'+studioCarousel(f,model.entries).rows.filter(r=>r.photo).map((r,i)=>r.automatic?'':'<option value="hero:'+r.selectionIndex+'">更换'+(i===0?'首图':'第 '+(i+1)+' 张')+'</option>').join('')+'</optgroup>';
 const sections=photo.draft.demo?'':sectionOptions(photo.id);
 const cards=['plates','details'].filter(group=>!f.removedModules?.includes(group)).map(group=>'<optgroup label="竖排系列 · '+e(group==='plates'?f.plateTitle:f.detailTitle)+'">'+f[group].map((c,i)=>'<option value="'+group+':'+i+'">'+e(get(c.target)?.draft.title||c.title)+'</option>').join('')+'</optgroup>').join('');
 return '<div class="photo-placement"><select id="photo-place" aria-label="选择展示位置"><option value="">添加展示位置</option>'+sections+galleryDestinations()+hero+cards+'</select><button type="button" id="place-button" disabled>确认放入</button></div>';
}
function openSection(themeId,entryId){
  if(!canLeave())return;
  activeTheme=themeId||'';selection.collections=entryId;
  tab='collections';history.replaceState(null,'','#collections');render();
  $('.theme-manager header:nth-of-type(2)')?.scrollIntoView({block:'start'});
}
function libraryLinks(id){
  const collections=all('collection');
  const directory=sectionDirectory(model.entries);
  const assigned=collections.filter(c=>c.draft.photos.includes(id)).map(c=>directory.get(c.id));
  const links=assigned.map(c=>`<button type="button" data-open-section="${e(c.id)}">${e(sectionLabel(c))} ${icon('right',13)}</button>`);
  const f=get('folio')?.draft;
  if(f){
    const placements=homePlacements(f,model.entries,studioCarousel(f,model.entries).rows);
    for(const label of placements.get(id)||[])links.push('<span>'+e(label)+'</span>');
  }
  return links.join('')||'仅存作品库，尚未安排展示位置。';
}
function photoFields(row){
 const d=row.draft;
 const description=d.alt&&d.alt!==d.title?d.alt:'';
 return `<div class="photo-workspace">
   <div class="photo-fields">
     ${text('title','作品标题',d.title,120,true)}
     <div class="photo-meta">${text('location','公开地点',d.location,160)}
       <label>拍摄年月<input name="taken" type="month" value="${e(d.taken)}"></label>
     </div>
     ${area('notes','拍摄手记',d.notes,5000)}
     <details class="photo-alt"><summary>无障碍图片描述 <small></small></summary>
       <textarea name="alt" maxlength="300" rows="2" aria-label="无障碍图片描述" placeholder="供读屏软件使用，留空时沿用作品标题">${e(description)}</textarea>
     </details>
     <section class="photo-locations"><h3>展示位置 <small>按当前草稿显示</small></h3>
       <div class="owner-links">${libraryLinks(row.id)}</div>
       <div class="placement-controls">${placementFields(row)}</div>
       <p class="note" id="place-status" role="status"></p>
     </section>
   </div>
   <aside class="photo-proof" aria-label="作品预览">
     <header><h3><span class="live-dot"></span>实时预览</h3><small>${d.width} × ${d.height}</small></header>
     <div class="preview-photo"><img id="photo-preview" decoding="async" src="${media(row.id,'cover')}" alt=""></div>
     <div class="photo-copy"><h2></h2><p data-meta></p><p data-notes></p></div>
     ${d.demo?'<small>示例照片 / '+e(d.credit)+'</small>':''}
   </aside>
 </div>`;
}
function updatePhotoPreview(form,fields){
 const proof=form.querySelector('.photo-proof');
 proof.querySelector('h2').textContent=fields.title.trim()||'未命名作品';
 proof.querySelector('[data-meta]').textContent=[fields.location.trim(),fields.taken&&fields.taken.replace('-',' 年 ')+' 月'].filter(Boolean).join('  ·  ');
 proof.querySelector('[data-notes]').textContent=fields.notes.trim();
 proof.querySelector('img').alt=fields.alt||fields.title;
 form.querySelector('.photo-alt small').textContent=form.elements.namedItem('alt').value.trim()?'已自定义':'默认沿用标题';
}
function editor(keepLibrary=false,pending){
 const reg=$('#region');let pre='', r;
 if(tab==='photos'){
   r=get(selection.photos)||all('photo')[0];selection.photos=r?.id;pre=photoLibraryMarkup();
 }else if(tab==='collections'){
   const themes=themeOrder();
   if(activeTheme===undefined||(!activeTheme&&!all('collection').some(c=>!c.draft.themeId)))activeTheme=themes[0]?.id||'';
   const manager=themeManager({entries:model.entries,themes,active:activeTheme,selected:selection.collections});
   r=manager.current;pre=manager.markup;selection.collections=r?.id;
 }else r=get(tab);
 const d=r?.draft;let fields='';
 if(d&&tab==='folio')fields='<div class="folio-config"></div>';
 // Homepage slots are positional. Keep their displayed revision until the
 // controls themselves are redrawn, even when an upload refreshes the cache.
 let placementBase;
 if(r?.kind==='photo'){placementBase=get('folio');fields=photoFields(r)}
 if(r?.kind==='theme')fields=text('title',homeCard(get('folio').draft,r.id)?'主题名称（同步首页卡片）':'主题名称',d.title,32,true)+area('intro','主题简介',d.intro,1500);
 if(r?.kind==='collection'){
   fields=sectionFields(d)+`
   <section class="section-library" aria-label="作品库选片" hidden>
     <div><input type="search" aria-label="筛选已上传作品" placeholder="搜索作品标题或地点"><span class="note" role="status"></span></div>
     <div class="library-grid"></div><nav class="library-pages" aria-label="选片分页"></nav>
   </section>
   <div id="ordered"></div><input type="hidden" name="cover" id="cover">`;
 }
 if(d&&tab==='site')fields=text('name','网站名称',d.name,60,true)+area('about','摄影师简介',d.about,3000)+text('copyright','版权署名',d.copyright,100,true)+text('contact','授权联系方式',d.contact,160)+text('signature','新上传照片的水印署名',d.signature,60,true);
 const markup=r?'<form id="edit">'+fields+'<div class="actions"><button data-action="draft" type="submit">保存草稿</button><button data-action="publish" type="submit" class="solid">提交到预览</button>'+(['photo','collection'].includes(r.kind)?'<button type="button" id="hide" '+(r.live?'':'hidden')+'>下架「'+e(r.live?.title||d.title)+'」</button>':'')+'</div></form>':'<p>暂无内容。</p>';
 if(keepLibrary){reg.querySelector('#edit').outerHTML=markup;showChoices(reg.querySelector('#edit'))}
 else reg.innerHTML=pre+markup;
 if(tab==='collections'){
   arrangement=mountArrangement(reg,model.entries,activeTheme,pending,(row,stage,queuedPhotos)=>{
     cacheEntry(row);syncQueue(queuedPhotos);
     say(stage==='publish'?'顺序与显示已提交到站点预览。':'排列草稿已保存。',true);
   });
   for(const nav of reg.querySelectorAll('.theme-manager nav')){
     const selected=nav.querySelector('[aria-pressed=true]');
     if(!selected)continue;
     const box=selected.getBoundingClientRect(),bounds=nav.getBoundingClientRect();
     if(box.bottom>bounds.bottom)nav.scrollTop+=box.bottom-bounds.bottom+4;
     if(box.right>bounds.right)nav.scrollLeft+=box.right-bounds.right+4;
   }
 }
 if(r?.kind==='photo'){
   const heading=document.createElement('div');
   heading.className='photo-editor-heading';
   heading.innerHTML='<h2>作品资料</h2><button type="button" id="delete-photo" class="delete-control" aria-haspopup="dialog">删除图片</button>';
   $('#edit').prepend(heading);
   const note=document.createElement('p');
   note.className='photo-notice';note.textContent=photoNotice(r);note.hidden=!note.textContent;
   heading.after(note);
 }
 if(tab==='folio'&&r){
   studio=mountFolioEditor($('#edit'),d,model.entries,openSection,focusTheme,cacheEntry);
   focusTheme=undefined;
 }
 const refreshLibrary=(afterEdit=true)=>mountPhotoLibrary(reg,all('photo'),all('collection'),r?.id,id=>{
   if(selection.photos!==id){
     if(!canLeave())return false;
     selection.photos=id;formDirty=false;say('');editor(true);
   }
   $('#edit')?.scrollIntoView({block:'start'});
   return true;
 },sectionDirectory(model.entries),c=>openSection(c.draft.themeId,c.id),afterEdit,()=>formDirty);
 if(tab==='photos'){
   if(!keepLibrary)refreshLibrary(false);
   refreshAfterUpload=refreshLibrary;
   const owners=$('.owner-links');
   if(owners)owners.onclick=ev=>{
     const child=get(ev.target.closest('[data-open-section]')?.dataset.openSection);
     if(child)openSection(child.draft.themeId,child.id);
   };
 }
 if(studio){
   syncPlacement=(result,destination,photos)=>{
     if(!matchesPlacement(r,result,destination,photos))return;
     const {entry}=result;
     studio.appendUploaded(destination.slice(7),photos);r=entry;
   };
 }
 if(r&&['photo','collection','folio','theme'].includes(r.kind)){
   const link=document.createElement('a');
   link.className='draft-link';link.target='_blank';link.rel='noopener';
   link.href=previewHome+(r.kind==='folio'?'#/?preview=folio':'#/'+(r.kind==='photo'?'photo':r.kind==='theme'?'theme':'series')+'/'+encodeURIComponent(r.id)+'?preview='+encodeURIComponent(r.id));
   link.textContent='预览已保存草稿 ↗';$('#edit .actions').append(link);
 }
 if(tab==='folio'&&r){
   const bar=$('#edit .actions');bar.className='actions heading-actions';
   bar.querySelectorAll('[type=submit]').forEach(b=>b.setAttribute('form','edit'));
   bar.querySelector('[data-action=publish]').textContent='提交首页到预览';
   document.querySelector('.page-actions').append(bar);
 }
 if(r?.kind==='photo')$('.placement-controls').onchange=ev=>{
   if(ev.target.id!=='photo-place')return;
   $('#place-button').disabled=!ev.target.value;
   $('#place-status').textContent='';
 };
 if(r?.kind==='photo')$('.placement-controls').onclick=async ev=>{
   const button=ev.target.closest('#place-button');if(!button||saving||button.disabled)return;
   const slot=$('#photo-place').value;
   if(!slot)return;
   button.disabled=true;
   const feedback=$('#place-status'),placement=$('.placement-controls');
   placement.inert=true;
   feedback.textContent='正在更新展示位置…';
   try{
     if(get(slot)?.kind==='collection'){
       const result=await api('/api/admin/upload-placement','POST',{destination:slot,photos:[r.id]});
       cacheEntry(result.entry);syncQueue(result.queuedPhotos);
       if(!placement.isConnected)return;
       const target=uploadDestinations().find(o=>o.id===slot);
       const renamed=target.submittedName&&target.submittedName!==target.name;
       feedback.textContent=result.pendingPreview&&!renamed?'':uploadRoute(target,result.pendingPreview).hint;
       refreshLibrary();
     }else{
       await savePlacement(placementBase,slot,[r.id]);
       if(!placement.isConnected)return;
       feedback.textContent='已加入首页草稿，请在「首页编排」提交到预览。';
     }
     $('.owner-links').innerHTML=libraryLinks(r.id);
     placementBase=get('folio');
     placement.innerHTML=placementFields(r);showChoices(placement);
   }
   catch(error){feedback.textContent=error.message}
   finally{placement.inert=false;button.disabled=false}
 };
 for(const button of reg.querySelectorAll('[data-theme-id],[data-section-id]'))button.onclick=()=>{
   if(button.getAttribute('aria-pressed')==='true'){
     if(button.hasAttribute('data-section-id'))$('#edit input[name=title]')?.focus();
     return;
   }
   const withinTheme=button.hasAttribute('data-section-id');
   if(!canLeave(withinTheme))return;
   if(withinTheme)selection.collections=button.dataset.sectionId;
   else{activeTheme=button.dataset.themeId;selection.collections=undefined}
   render(withinTheme);
   if(button.classList.contains('edit-theme'))$('#edit input[name=title]')?.select();
 };
 listen('#back-card','click',()=>{
   if(!canLeave())return;
   focusTheme=activeTheme;tab='folio';history.replaceState(null,'','#folio');window.scrollTo(0,0);render();
 });
 listen('#view-library','click',()=>{
   if(hasEdits()){
     say('请先保存草稿，再查看该子版块的作品。',true);
     $('#status').scrollIntoView({block:'center'});return;
   }
   filterLibraryBySection(r.id);
   selection.photos=all('photo').find(p=>r.draft.photos.includes(p.id))?.id;
   tab='photos';history.replaceState(null,'','#photos');render();
   $('#library-search').focus({preventScroll:true});window.scrollTo(0,0);
 });
 listen('#new-theme','click',async ev=>{
   if(!canLeave())return;
   const title=prompt('新主题的名称（最多 32 字）')?.trim();if(!title)return;
   const button=ev.currentTarget;button.disabled=true;
   try{
     const {id}=await api('/api/admin/themes','POST',{title,intro:'',creationId:crypto.randomUUID()});
     activeTheme=selection.collections=id;await reload('已创建主题。可在「首页编排」选中卡片，展开「为未展示的主题设置入口」。');
   }finally{button.disabled=false}
 });
 listen('#upload-section','click',()=>launchUpload(r.id));
 listen('#new-collection','click',async ev=>{
   if(creatingSeries||ev.detail>1||!canLeave())return;
   const button=ev.currentTarget;
   creatingSeries=true;button.disabled=true;
   try{
     const themeId=activeTheme;
     const title=await requestSectionName(get(themeId).draft.title);
     if(!title||!button.isConnected)return;
     if(pendingSeries?.title!==title||pendingSeries.themeId!==themeId)
       pendingSeries={title,themeId,creationId:crypto.randomUUID()};
     const {id}=await api('/api/admin/collections','POST',{...pendingSeries,intro:'',photos:[],cover:''});
     pendingSeries=undefined;
     selection.collections=id;
     await reload('已创建子版块草稿。');
   }finally{creatingSeries=false;button.disabled=false}
 });
 if(!r)return;
 if(!studio)$('#edit').addEventListener('input',ev=>{if(ev.target.name)formDirty=true});
 if(r.kind==='collection'){
   editOrder=[...d.photos];
   let cover=d.cover;
   const board=$('#ordered');
   const picker=$('.section-library');
   let refreshPicker;
   mountSectionTools($('#edit'),themeOrder());
   listen('#delete-section','click',async ev=>{
     const trigger=ev.currentTarget;
     if(saving||trigger.disabled)return;
     if(arrangement?.dirty()){arrangement.remind();return}
     if(formDirty){
       say('请先保存子版块的修改，再核对删除内容。');
       $('#status').scrollIntoView({block:'nearest'});return;
     }
     const choice=sectionDirectory(model.entries).get(r.id);
     if(!choice){say('这个子版块已被删除，请刷新页面。');return}
     if(!await confirmSectionRemoval(r,choice)||!trigger.isConnected)return;
     root.inert=true;
     try{
       await api('/api/admin/collections/'+encodeURIComponent(r.id),'DELETE',{rev:r.rev});
       selection.collections=undefined;
       await reload('已删除子版块「'+sectionLabel(choice)+'」，作品库中的照片已保留。');
     }catch(err){say(err.message)}
     finally{root.inert=false}
     $('#status')?.scrollIntoView({block:'nearest'});
   });
   const arrange=$('#arrange-section'),pick=$('#pick-series');
   function showPicker(open){
     board.hidden=open;picker.hidden=!open;
     arrange.setAttribute('aria-pressed',String(!open));pick.setAttribute('aria-pressed',String(open));
     if(open){
       if(refreshPicker)refreshPicker();
       else refreshPicker=mountSectionLibrary(picker,model.entries,r.id,()=>editOrder,(id,adding)=>{
         if(adding)editOrder.push(id);
         else editOrder=editOrder.filter(key=>key!==id);
         order();updateSectionDirty();
       });
     }else order();
   }
   pick.onclick=()=>showPicker(true);arrange.onclick=()=>showPicker(false);
   refreshAfterUpload=()=>refreshPicker?.();
   function move(from,to,trigger){
     animateReorder(board,'order',from,to,()=>{
       formDirty=true;moveCard(editOrder,from,to);order();
     },trigger);
   }
   bindCardDrag(board,(a,b)=>a.dataset.drag===b.dataset.drop,(a,b)=>move(editOrder.indexOf(a.dataset.key),editOrder.indexOf(b.dataset.key)));
   function order(){
     if(!editOrder.includes(cover))cover=editOrder[0]||'';
     $('#cover').value=cover;
     $('#arrange-section span').textContent=editOrder.length;
     const count=$('.section-tabs [aria-pressed=true] [data-count]');
     if(count)count.textContent=editOrder.length+' 幅';
     if(board.hidden)return;
     const cards=editOrder.map((id,i)=>{
       const item=get(id);
       return '<article class="order-card" tabindex="0" draggable="true" data-drag="order" data-drop="order" data-key="'+e(id)+'"><div class="order-art"><img loading="lazy" decoding="async" draggable="false" alt="" src="'+media(id)+'"><span class="position">'+String(i+1).padStart(2,'0')+'</span></div><strong>'+e(item?.draft.title||'')+'</strong><div class="order-options"><button type="button" data-task="cover" aria-pressed="'+(cover===id)+'">'+(cover===id?'已设封面':'设为封面')+'</button><button type="button" data-task="up" aria-label="前移" '+(!i?'disabled':'')+'>←</button><button type="button" data-task="down" aria-label="后移" '+(i===editOrder.length-1?'disabled':'')+'>→</button><button type="button" data-task="detach" aria-label="将「'+e(item?.draft.title||'')+'」移出本版块" aria-haspopup="dialog" title="移出本版块，保留原片">移出</button></div></article>';
     });
     board.innerHTML='<div class="order-grid">'+cards.join('')+'</div>'+(cards.length?'':'<p class="note">还没有作品。可从作品库选片，或直接上传照片。</p>');
     board.onclick=async ev=>{
       const b=ev.target.closest('button');if(!b)return;
       const id=b.closest('[data-key]')?.dataset.key,i=editOrder.indexOf(id);
       if(i<0)return;
       if(b.dataset.task==='up'||b.dataset.task==='down'){move(i,i+(b.dataset.task==='up'?-1:1),b);return}
       if(b.dataset.task==='detach'){
         const photo=get(id);
         if(saving||photo?.kind!=='photo')return;
         const next=editOrder.find(key=>key!==id);
         const confirmed=await confirmPhotoAction(photo,{
           kind:'detach',section:sectionLabel(sectionDirectory(model.entries).get(r.id)||{},form.elements.namedItem('title').value.trim()||r.draft.title),
           nextCover:cover!==id?'':next?'封面将改为「'+get(next).draft.title+'」。':'移出后，本版块将没有作品和封面。'
         });
         if(!confirmed||!board.isConnected||editOrder[i]!==id||saving)return;
         editOrder.splice(i,1);
       }else if(b.dataset.task==='cover')cover=id;
       order();updateSectionDirty();
       const cards=board.querySelectorAll('.order-card');
       (cards[Math.min(i,cards.length-1)]||pick).focus({preventScroll:true});
     };
   }order();
   syncPlacement=(result,destination,photos)=>{
     if(!matchesPlacement(r,result,destination,photos))return;
     const {entry}=result;
     editOrder=mergeUploadOrder(editOrder,photos);order();r=entry;
   };
 }
 const form=$('#edit');
 const readValue=()=>{
   if(studio)return studio.read();
   const value=Object.fromEntries(new FormData(form));
   if(r.kind==='photo')return photoFieldsValue(value,r.draft);
   if(r.kind==='collection')value.photos=[...editOrder];
   return value;
 };
 function updateSectionDirty(){
   const current=readValue();
   formDirty=current.title!==r.draft.title||current.intro!==r.draft.intro||current.themeId!==(r.draft.themeId||'')||
     current.cover!==r.draft.cover||JSON.stringify(current.photos)!==JSON.stringify(r.draft.photos);
 }
 if(r.kind==='collection')form.addEventListener('input',updateSectionDirty);
 let saving=false;
 const publishButton=form.querySelector('[data-action=publish]');
 function matchesPhoto(version,fields){
   return Boolean(version)&&Object.entries(fields).every(([key,value])=>value.trim()===(version[key]??''));
 }
 function updatePhotoAction(){
   if(r.kind!=='photo')return;
   const fields=readValue(),published=matchesPhoto(r.live,fields);
   updatePhotoPreview(form,fields);
   formDirty=!matchesPhoto(r.draft,fields);
   publishButton.disabled=saving||published;
   publishButton.dataset.published=String(published);
   publishButton.textContent=published?'已提交到预览':r.live?'提交修改到预览':'提交到预览';
 }
 if(r.kind==='photo'){
   form.addEventListener('input',updatePhotoAction);
   form.addEventListener('change',updatePhotoAction);
   updatePhotoAction();
 }
 const save=async action=>{
  if(saving||form.hidden)return;
  if(arrangement?.dirty()){arrangement.remind();return}
  if(studio&&!studio.validateSeriesNames())return;
  const v=readValue();
  if(r.kind==='photo'&&action==='publish'&&matchesPhoto(r.live,v))return;
  let publishPhotos=[];
  if((tab==='folio'||r.kind==='collection')&&action==='publish'){
    const pending=(r.kind==='collection'?v.photos:newPhotoRefs(v,r.live)).map(get).filter(p=>p?.kind==='photo'&&!p.live);
    if(pending.length&&!confirm('本次同时提交当前页面和 '+pending.length+' 张未公开照片：'+pending.map(p=>p.draft.title).join('、')+'。继续发布？'))return;
    publishPhotos=pending.map(p=>({id:p.id,rev:p.rev}));
  }
  saving=true;
  const manager=form.parentElement.querySelector('.theme-manager');
  if(manager)manager.inert=true;
  const actions=[...document.querySelectorAll('[data-action],#hide,#delete-photo,#delete-section,#section-visibility')];
  actions.forEach(b=>b.disabled=true);
  form.setAttribute('aria-busy','true');
  try{
    const result=await api('/api/admin/entries/'+r.id,'POST',{action,rev:r.rev,value:v,publishPhotos});
    for(const entry of result.entries){
      const index=model.entries.findIndex(item=>item.id===entry.id);
      if(index>=0&&model.entries[index].rev<=entry.rev)model.entries[index]=entry;
    }
    syncQueue(result.queuedPhotos);
    if(!form.isConnected)return;
    r=result.entries.find(entry=>entry.id===r.id);
    const message={draft:'草稿已保存。',publish:'已提交到站点预览。',hide:'已从站点预览移除。'}[action];
    if(r.kind==='photo'){
      const hide=form.querySelector('#hide');
      hide.hidden=!r.live;hide.textContent='下架「'+(r.live?.title||r.draft.title)+'」';
      updatePhotoAction();
      refreshLibrary();
      if(action==='publish')say('');else say(message,true);
      return;
    }
    if(JSON.stringify(v)===JSON.stringify(readValue())){
      if(r.kind==='collection')activeTheme=r.draft.themeId||'';
      render();
      say(message,true);
    }else{
      formDirty=true;
      const hide=form.querySelector('#hide');
      if(hide){
        hide.hidden=!r.live;
        hide.textContent='下架「'+(r.live?.title||r.draft.title)+'」';
      }
      say(message+'刚刚继续编辑的内容尚未保存。');
    }
  }finally{
    saving=false;
    if(manager)manager.inert=false;
    form.removeAttribute('aria-busy');
    actions.forEach(b=>b.disabled=false);
    if(form.isConnected)updatePhotoAction();
  }
 };
 if(tab==='photos'&&r.kind==='photo')reg.onclick=async ev=>{
   const button=ev.target.closest('#delete-photo,[data-delete-photo]');
   if(!button||saving||tab!=='photos')return;
   const photo=get(button.dataset.deletePhoto||r.id);
   if(photo?.kind!=='photo')return;
   if(formDirty&&photo.id!==r.id){
     if(form.hidden){
       const back=reg.querySelector('.library-outside button');
       back?.scrollIntoView({block:'center'});back?.focus({preventScroll:true});
     }else{
       say('「'+r.draft.title+'」还有未保存的修改，请先保存草稿。');
       $('#status').scrollIntoView({block:'center'});
     }
     return;
   }
   const confirmed=await confirmPhotoAction(photo,{kind:'delete',entries:model.entries});
   if(!confirmed||!form.isConnected||tab!=='photos'||saving)return;
   saving=true;root.inert=true;
   try{
     await api('/api/admin/entries/'+encodeURIComponent(photo.id),'DELETE',{rev:photo.rev});
     await reload('已删除「'+photo.draft.title+'」。发布到主站后，访客将看到更新。');
   }catch(error){say(error.message)}
   finally{saving=false;root.inert=false}
   $('#status')?.scrollIntoView({block:'nearest'});
 };
 listen('#edit','submit',async ev=>{ev.preventDefault();await save(ev.submitter?.dataset.action||'draft')});listen('#hide','click',()=>save('hide'));
}
let messageFilter='all',messagePage=1;
function discussion(){
 const states={all:'全部',pending:'待审核',reported:'已举报',approved:'已通过',rejected:'已撤下'};
 $('#region').innerHTML='<label><input id="global-discussion" type="checkbox" '+(model.discussion?'checked':'')+'>全站接受新留言</label><details><summary>设置单张作品是否接受留言</summary>'+all('photo').map(p=>'<label><input data-disc="'+p.id+'" type="checkbox" '+(model.closed.includes(p.id)?'':'checked')+'>'+e(p.draft.title)+'</label>').join('')+'</details><h2>留言记录</h2><div id="message-filters" class="choice-pills" role="group" aria-label="筛选留言"></div><div id="message-list" aria-live="polite"></div><nav id="message-pages" class="library-pages" aria-label="留言分页"></nav>';
 const filters=$('#message-filters'),list=$('#message-list'),pager=$('#message-pages');
 filters.innerHTML=Object.entries(states).map(([key,label])=>'<button type="button" data-filter-state="'+key+'">'+label+'</button>').join('');
 let request=0;
 async function loadMessages(){
   const ticket=++request;
   for(const button of filters.children){
     button.setAttribute('aria-pressed',String(button.dataset.filterState===messageFilter));
   }
   list.setAttribute('aria-busy','true');
   list.inert=true;
   pager.replaceChildren();
   try{
     const data=await api('/api/admin/messages?status='+messageFilter+'&page='+messagePage);
     if(ticket!==request||!list.isConnected)return;
     messagePage=data.page;
     list.innerHTML=data.messages.map(m=>{
       const action=(state,label)=>m.status===state?'':'<button data-msg="'+e(m.id)+'" data-state="'+state+'">'+label+'</button>';
       return '<div class="msg" data-status="'+e(m.status)+'"><small>'+e(m.photo==='site'?'首页留言':get(m.photo)?.draft.title||'作品留言')+' · '+states[m.status]+'</small><p>'+e(m.name)+'　'+e(m.body)+'</p>'+action('approved','通过')+' '+action('rejected','撤下')+'</div>';
     }).join('')||'<p class="note">暂无'+(messageFilter==='all'?'':states[messageFilter])+'留言。</p>';
     if(data.pages>1)pager.innerHTML='<button type="button" data-page="'+(data.page-1)+'" '+(data.page===1?'disabled':'')+'>上一页</button><span>'+data.page+' / '+data.pages+' · '+data.total+' 条</span><button type="button" data-page="'+(data.page+1)+'" '+(data.page===data.pages?'disabled':'')+'>下一页</button>';
   }catch(err){
     if(ticket!==request||!list.isConnected)return;
     list.innerHTML='<p class="note">'+e(err.message)+'</p><button type="button" data-retry>重新加载留言</button>';
   }finally{
     if(ticket===request){list.removeAttribute('aria-busy');list.inert=false}
   }
 }
 filters.onclick=ev=>{
   const button=ev.target.closest('[data-filter-state]');if(!button)return;
   messageFilter=button.dataset.filterState;messagePage=1;loadMessages();
 };
 pager.onclick=ev=>{
   const button=ev.target.closest('[data-page]');if(!button)return;
   messagePage=Number(button.dataset.page);loadMessages();
 };
 list.onclick=async ev=>{
   if(ev.target.closest('[data-retry]'))return loadMessages();
   const button=ev.target.closest('[data-msg]');if(!button)return;
   const controls=button.closest('.msg').querySelectorAll('button');
   controls.forEach(b=>b.disabled=true);
   try{
     await api('/api/admin/moderate','POST',{id:button.dataset.msg,status:button.dataset.state,expectedStatus:button.closest('.msg').dataset.status});
     if(list.isConnected){await loadMessages();if(list.isConnected)say('')}
   }catch(err){
     if(err.status===409&&list.isConnected)await loadMessages();
     if(list.isConnected){
       say(err.message);
       $('#status').scrollIntoView({block:'nearest'});
     }
   }
   finally{controls.forEach(b=>b.disabled=false)}
 };
 async function setDiscussion(input){
   const id=input.dataset.disc,enabled=input.checked,owner=model;
   input.disabled=true;
   try{
     await api('/api/admin/discussion','POST',{id,enabled});
     if(id){
       const closed=new Set(owner.closed);
       if(enabled)closed.delete(id);else closed.add(id);
       owner.closed=[...closed];
     }else owner.discussion=enabled;
     if(owner===model&&tab==='discussion'){
       const current=id?document.querySelector('[data-disc="'+CSS.escape(id)+'"]'):$('#global-discussion');
       if(current)current.checked=enabled;
     }
   }catch(err){
     input.checked=!enabled;
     if(input.isConnected){say(err.message);$('#status').scrollIntoView({block:'nearest'})}
   }finally{input.disabled=false}
 }
 for(const input of document.querySelectorAll('#global-discussion,[data-disc]'))input.onchange=()=>setDiscussion(input);
 loadMessages();
}
if(location.hash==='#layout')history.replaceState(null,'','#collections');
if(Object.hasOwn(tabs,location.hash.slice(1)))tab=location.hash.slice(1);
installCardLight();
reload();
