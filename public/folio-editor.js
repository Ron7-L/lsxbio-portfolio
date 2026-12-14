import {esc as e,media} from './shared.js';
import {fonts,roleMap,orderedModules,photoRefs,mergeUploadOrder,MAX_GALLERIES,MAX_GALLERY_PHOTOS} from './composition.js';
import {choosePhotos} from './media-picker.js';
import {showChoices,bindCardDrag,moveCard,animateReorder} from './dashboard-controls.js';
import {heroSelection,replaceHeroPhoto,setCarouselOrder} from './carousel.js';
import {studioPreview,studioCarousel,appendToCarousel,heroTextContext} from './studio-preview.js';
import {homeCard,linkedNames,renameEntry} from './section-manager.js';
export {mountFolioEditor};

const house={lakeside:'湖畔暮色',garden:'园林',court:'庭院',water:'山湖',wood:'林间'};
const coreNames={hero:'首页轮播',inner:'内页文字'};
const seriesNames={plates:'plateTitle',details:'detailTitle'};
let lastActive='hero';
function mountFolioEditor(form,value,entries,openTheme,focusTheme,cacheEntry){
 const f=structuredClone(value);
 f.modules??=[];f.textStyles??={};f.moduleOrder=orderedModules(f);f.hiddenModules??=[];
 const el=form.querySelector('.folio-config');
 f.removedModules??=[];
 const availableModules=()=>['hero',...f.moduleOrder].filter(id=>!f.removedModules.includes(id));
 let active=lastActive==='inner'||availableModules().includes(lastActive)?lastActive:availableModules()[0]||'inner';
 let tab=active==='inner'?'type':'content',cardIndex=0,role='title',scope='module',dirty=false,drawTicket=0,armedAsset='';
 const row=id=>entries.find(p=>p.id===id), module=()=>f.modules.find(m=>m.id===active);
 const name=id=>seriesNames[id]?f[seriesNames[id]].trim()||'未命名系列':coreNames[id]||f.modules.find(m=>m.id===id)?.title||'新模块';
 const liveFolio=row('folio')?.live;
 let heroPhoto='',textContext;
 const liveRefs=new Set(liveFolio?photoRefs(liveFolio):[]);
 const image=id=>id?(Object.hasOwn(house,id)?'/folio/'+id+'.jpg':media(id)):null;
 const thumbnail=(id,alt='')=>image(id)?`<img draggable="false" decoding="async" loading="lazy" src="${image(id)}" alt="${e(alt)}">`:'<span class="empty-pic" aria-hidden="true">＋</span>';
 const button=(op,label,extra='')=>`<button type="button" data-op="${op}" ${extra}>${label}</button>`;
 el.innerHTML=`<div class="studio-grid"><div class="studio-canvas"><section class="proof"><header><div class="preview-title"><span class="live-dot"></span><h2>实时预览</h2></div><div class="segmented" aria-label="预览尺寸"><button type="button" data-device="desktop" aria-pressed="true">桌面</button><button type="button" data-device="mobile" aria-pressed="false">手机</button></div></header><div class="proof-mat"><div class="proof-window"><iframe title="模块实时预览"></iframe></div></div><footer><span class="preview-caption"></span><small>点选预览文字即可编辑</small></footer></section>
 <section class="module-list"><header><div><h2>页面模块</h2><small>拖动卡片调整展示顺序</small><small class="module-usage"></small></div><div><button type="button" data-module-id="inner">内页文字</button> ${button('new','＋ 新建照片模块')}</div></header><div class="module-rows"></div></section>
 <section class="asset-tray"><header><div><h2>照片素材</h2><small>将作品拖入轮播位、内容卡片或照片模块</small></div><button type="button" data-op="tray" aria-expanded="false">展开作品库</button></header><div class="asset-body" hidden><input type="search" aria-label="筛选照片素材" placeholder="搜索作品名称"><div class="asset-grid"></div></div></section></div>
 <aside class="inspector"><div class="inspector-heading"><div><small>模块设置</small><h2 class="inspector-name"></h2></div><span class="edit-state" role="status">草稿</span></div><div class="segmented inspector-tabs"><button type="button" data-pane="content">内容</button><button type="button" data-pane="type">文字样式</button></div><div class="inspector-body"></div></aside></div><p class="board-feedback" role="status"></p>`;
 const preview=studioPreview(el.querySelector('.proof'),entries,(selectedRole,index)=>{
   if(isCards()&&selectedRole==='title')return focusSeriesName(active);
   tab='type';scope=index===undefined?'module':'card';if(index!==undefined)cardIndex=Number(index);
   role=selectedRole;inspector();body.scrollTop=0;
   if(active==='hero')updatePreview();
   if(stacked.matches)el.querySelector('.inspector').scrollIntoView({block:'start'});
   el.querySelector('[data-role]')?.closest('.choice-field')?.querySelector('button[aria-pressed=true]')?.focus({preventScroll:true});
 });
 const body=el.querySelector('.inspector-body');
 const deleteButton=document.createElement('button');
 deleteButton.type='button';deleteButton.className='delete-control';deleteButton.dataset.op='delete';
 deleteButton.textContent='删除模块';el.querySelector('.inspector-heading').append(deleteButton);
 const restoreList=document.createElement('div');
 restoreList.className='restore-modules';el.querySelector('.module-rows').after(restoreList);
 const tray=el.querySelector('.asset-body'),feedback=el.querySelector('.board-feedback');
 const tell=message=>{feedback.textContent=message};
 function drawAssets(){
   if(tray.hidden)return;
   const q=tray.querySelector('input').value.trim().toLowerCase();
   const matches=entries.filter(p=>p.kind==='photo'&&!p.draft.demo&&p.draft.title.toLowerCase().includes(q));
   tray.querySelector('.asset-grid').innerHTML=matches.map(p=>'<button type="button" draggable="true" data-drag="asset" data-key="'+e(p.id)+'" aria-pressed="'+(armedAsset===p.id)+'">'+thumbnail(p.id)+'<span>'+e(p.draft.title)+'</span></button>').join('')||'<p class="note">没有匹配的照片</p>';
 }
 tray.querySelector('input').oninput=drawAssets;
 function arm(id){armedAsset=id;el.classList.toggle('asset-armed',Boolean(id));drawAssets();tell(id?'已选择「'+row(id).draft.title+'」。点选目标位置放入，再点照片可取消。':'')}
 const isCards=()=>Object.hasOwn(seriesNames,active);
 let previewVisible=true,previewDirty=false;
 function updatePreview(){
   previewDirty=true;
   if(!previewVisible||drawTicket)return;
   drawTicket=requestAnimationFrame(()=>{
     drawTicket=0;
     if(previewVisible&&previewDirty){
       previewDirty=false;
       const editor=active==='hero'?{
         photoId:heroPhoto,editing:tab==='type',
         onSlide(slide){
           const next=slide?.photo.id||'';
           if(heroPhoto===next)return;
           heroPhoto=next;
           if(active==='hero'&&tab==='type')inspector();
         }
       }:undefined;
       preview.render(f,active,editor);
     }
   });
 }
 const visibility=new IntersectionObserver(([entry])=>{
   previewVisible=entry.isIntersecting;
   if(previewVisible&&previewDirty)updatePreview();
 },{rootMargin:'160px'});
 visibility.observe(el.querySelector('.proof'));
 function change(){
   dirty=true;el.querySelector('.edit-state').textContent='有未保存修改';
   updatePreview();
 }
 function moduleList(){
   const full=f.modules.length>=MAX_GALLERIES;
   el.querySelector('[data-op=new]').disabled=full;
   el.querySelector('.module-usage').textContent='自建模块 '+f.modules.length+' / '+MAX_GALLERIES+(full?'，移除一个模块后可新建':'');
   el.querySelector('.preview-caption').textContent=name(active);
   el.querySelector('[data-module-id="inner"]').setAttribute('aria-pressed',active==='inner');
   restoreList.innerHTML=f.removedModules.map(id=>button('restore','重新添加'+e(name(id)),'data-restore="'+e(id)+'"')).join('');
   el.querySelector('.module-rows').innerHTML=availableModules().map((id,pos)=>{
     const m=f.modules.find(m=>m.id===id),i=f.moduleOrder.indexOf(id);
     const src=id==='hero'?studioCarousel(f,entries).rows.find(r=>r.photo)?.id:m?m.photos[0]:f[id].find(c=>c.visible)?.image;
     const meta=id==='hero'?'固定首屏':m?m.photos.length+' 张照片':'竖排系列 · '+f[id].filter(c=>c.visible).length+' 张';
     const rename=seriesNames[id]?button('rename','<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m4 16 13-13 4 4-13 13-5 1zM14 6l4 4"/></svg>改名','aria-label="改名「'+e(name(id))+'」"'):'';
     return `<article class="module-row" data-row="${e(id)}" data-key="${e(id)}" data-drop="module" ${i>=0?'draggable="true" data-drag="module"':''}><button type="button" class="module-select" data-module-id="${e(id)}" aria-pressed="${active===id}"><span class="module-thumb">${thumbnail(src)}<i class="position">${String(pos+1).padStart(2,'0')}</i></span><strong>${e(name(id))}</strong><small>${f.hiddenModules.includes(id)?'已隐藏 · ':''}${meta}</small></button>${i>=0?'<div class="module-sort">'+rename+button('up','←','aria-label="前移模块" '+(i===0?'disabled':''))+button('down','→','aria-label="后移模块" '+(i===f.moduleOrder.length-1?'disabled':''))+'</div>':''}</article>`;
   }).join('');
 }
 function select(id,pane){
   if(id!==active||pane!=='type')cardIndex=0;
   active=id;lastActive=id;role=id==='hero'?'subtitle':'title';scope='module';tab=pane||(id==='inner'?'type':'content');moduleList();inspector();body.scrollTop=0;updatePreview();
 }
 function field(key,label,val,max,area=false,placeholder=''){
   return `<label>${label}${area?`<textarea data-field="${key}" maxlength="${max}">${e(val)}</textarea>`:`<input data-field="${key}" maxlength="${max}" value="${e(val)}" placeholder="${e(placeholder)}">`}</label>`;
 }
 function photoInfo(id){
   const photo=row(id);
   return {title:photo?.draft.title||house[id]||'',unavailable:photo&&!photo.live&&liveRefs.has(id)};
 }
 function photoSlot(key,id,label){
   const {title,unavailable}=photoInfo(id);
   const notice=unavailable?'<small>已下架，如需展示请先发布作品</small>':'';
   const content=`${thumbnail(id)}<span><small>${e(label)}</small><strong>${e(title||'选择照片')}</strong>${notice}</span>`;
   if(key===null)return `<div class="slot">${content}</div>`;
   return `<button type="button" class="slot" data-drop="slot" data-key="${key}" data-pick="${key}" aria-label="选择${e(label)}">${content}<i aria-hidden="true">›</i></button>`;
 }
 function options(items,chosen){return items.map(([k,v])=>`<option value="${e(k)}" ${k===chosen?'selected':''}>${e(v)}</option>`).join('')}
 function toggle(key,label,on){return `<label class="switch-line"><span>${label}</span><input type="checkbox" role="switch" data-switch="${key}" ${on?'checked':''}></label>`}
 function galleryFields(m){
   return `${field('title','模块标题',m.title,60)}${field('intro','模块说明',m.intro,300,true)}<label>图片布局<select data-layout>${options([['grid','照片网格'],['wide','通栏大图']],m.layout)}</select></label><div class="subhead"><h3>模块照片 <small>${m.photos.length} / ${MAX_GALLERY_PHOTOS}</small></h3>${button('photos','选片 / 上传')}</div>
    <div class="placed-photos" data-drop="gallery" data-key="${e(m.id)}"><button class="asset-place" type="button" data-drop="gallery" data-key="${e(m.id)}">放入所选照片</button>${m.photos.map((id,i)=>`<div draggable="true" data-drag="gallery-photo" data-drop="gallery-photo" data-key="${i}" data-photo-row="${i}">${thumbnail(id)}<span>${e(row(id)?.draft.title||'作品')}</span>${button('photo-up','↑',`aria-label="照片上移" ${i===0?'disabled':''}`)}${button('photo-down','↓',`aria-label="照片下移" ${i===m.photos.length-1?'disabled':''}`)}${button('unplace','×','aria-label="移出照片"')}</div>`).join('')||'<p class="note">从作品库选片，也可以直接上传。</p>'}</div>`;
 }
 let playlist=[];
 function heroFields(){
   const {rows:slots}=studioCarousel(f,entries);
   playlist=slots;
   const slides=slots.filter(s=>s.photo);
   const groupLabel=c=>c.title+' · '+c.photos.length+' 幅';
   // Keep unavailable selections editable without giving them a playback number.
   let position=0;
   const rows=slots.map(({id,photo,series,automatic,selectionIndex},i)=>{
     if(photo)position++;
     const label=photo?(position===1?'首图':'第 '+position+' 张')+' · '+(series?groupLabel(series):'未分组'):'未参与轮播';
     const slot=photoSlot(automatic?null:'hero:'+selectionIndex,id,label);
     const end=automatic?'<small class="cover-source" title="随子版块封面更新">封面</small>':button('hero-remove','×','aria-label="移出轮播选片"');
     return `<div class="hero-slot" draggable="true" data-drag="hero" data-drop="hero" data-key="${i}">${slot}<div class="slot-sort">${button('hero-up','↑','aria-label="轮播前移" '+(i===0?'disabled':''))}${button('hero-down','↓','aria-label="轮播后移" '+(i===slots.length-1?'disabled':''))}${end}</div></div>`;
   }).join('');
   return `<div class="subhead hero-heading"><h3>轮播选片 <small>共 ${slides.length} 张</small></h3>${button('hero-add','＋ 添加照片','data-drop="hero-add"')}</div>
     <div class="slots">${rows}</div>
     ${!slides.length?'<p class="note">添加照片可指定首图和播放顺序。</p>':''}
     <label>上下裁切中心 <output>${f.focus}%</output><input type="range" data-focus min="0" max="100" value="${f.focus}"></label>
     ${button('hero-text','编辑首屏文字与样式 <span aria-hidden="true">→</span>','class="hero-text-link"')}`;
 }
 function seriesNameField(){
   const key=seriesNames[active];
   return `<label class="series-name">系列名称<input data-field="${key}" value="${e(f[key])}" maxlength="20" placeholder="请输入系列名称" required></label>`;
 }
 function focusSeriesName(id){
   select(id,'type');
   const input=body.querySelector('.series-name input');
   if(stacked.matches)el.querySelector('.inspector').scrollIntoView({block:'start'});
   input.focus();input.select();
   return input;
 }
 function validateSeriesNames(){
   const invalid=Object.keys(seriesNames).find(id=>!f[seriesNames[id]].trim());
   if(!invalid)return true;
   const input=focusSeriesName(invalid);
   input.setCustomValidity('请填写系列名称。');input.reportValidity();
   return false;
 }
 const themeTitle=card=>row(card.target)?.draft?.title||row(card.target)?.live?.title||card.title;
 function newThemeOptions(){
   const used=new Set([...f.plates,...f.details,...value.plates,...value.details].map(c=>c.target));
   return entries.filter(p=>p.kind==='theme'&&p.live&&!used.has(p.id));
 }
 function cardFields(){
   const detail=active==='details',prefix=detail?'detail':'plate',cards=f[active],card=cards[cardIndex];
   const unused=newThemeOptions();
   const {title,unavailable}=photoInfo(card.image);
   const pickImage=`<button type="button" data-drop="slot" data-key="card" data-pick="card" title="${title?'当前配图 · '+e(title):'选择配图'}" aria-label="为「${e(themeTitle(card))}」换图">换图</button>`;
   return `<details class="section-copy"><summary>题字与栏目小字</summary>${field(prefix+'Mark','题字',f[prefix+'Mark'],2)}${field(prefix+'Label','栏目小字',f[prefix+'Label']??'摄影系列',32)}${field(prefix+'English','英文小字',f[prefix+'English']??'PHOTOGRAPHIC SERIES',60)}</details>
   <div class="subhead"><h3>编辑卡片</h3><div class="card-actions">${pickImage}${button('card-up','←',`aria-label="卡片向前" ${cardIndex===0?'disabled':''}`)}${button('card-down','→',`aria-label="卡片向后" ${cardIndex===cards.length-1?'disabled':''}`)}</div></div>
   <div class="card-strip">${cards.map((c,i)=>`<button type="button" draggable="true" data-drag="card" data-drop="card" data-key="${i}" data-card-select="${i}" title="${e(themeTitle(c))}" aria-pressed="${i===cardIndex}">${thumbnail(c.image)}<span>${e(themeTitle(c))}</span></button>`).join('')}</div>
   ${unavailable?'<p class="note">配图「'+e(title)+'」已下架，请换图或重新发布作品。</p>':''}
   ${linkedNames(entries,card.target)}
   ${toggle('card','显示这张卡片',card.visible)}${field('card.caption','卡片题注',card.caption,52)}
   ${unused.length?`<details class="section-copy"><summary>为未展示的主题设置入口</summary><p class="note">选择新主题并为它选配图，确认后替换当前卡片。</p><div class="choice-pills">${unused.map(t=>button('new-theme-cover',e(t.live.title),'data-theme="'+e(t.id)+'"')).join('')}</div></details>`:''}`;
 }
 function content(){
   if(active==='hero')return heroFields();
   return toggle('module','在首页显示',!f.hiddenModules.includes(active))+(isCards()?cardFields():galleryFields(module()));
 }
 function typeState(){
   const roles=roleMap[active]||roleMap.gallery;
   const card=scope==='card'&&isCards()?f[active][cardIndex]:null;
   const choices=Object.entries(roles).filter(([k])=>!card||['cardTitle','caption'].includes(k));
   if(!choices.some(([k])=>k===role))role=choices[0][0];
   return {choices,owner:card,style:(card?card.textStyles:f.textStyles[active])?.[role]||{}};
 }
 function heroTextFields(roles){
   textContext=heroTextContext(f,entries,heroPhoto);
   const {groups,section,slide,copy,banner}=textContext;
   heroPhoto=slide?.id||'';
   const part=roleMap.hero[role][0];
   const picker=groups.size?`<label>子版块<select data-caption-section>${options([...groups].map(([id,g])=>[id,g.label]),section||heroPhoto)}</select></label>`:'';
   let content;
   if(role==='series'||(slide&&role==='title')||!copy){
     const value=role==='series'?(section?'浏览全组 · '+banner.count+' 幅':'无系列入口'):banner[role];
     const hint=section?(role==='series'?'作品数随子版块更新。':'标题取自照片所属的子版块。'):slide?'未分组作品只显示作品名。':'选用已分组的照片后显示。';
     content=`<div class="hero-auto-copy"><strong>${e(value||'未显示')}</strong><p class="note">${hint}</p>
       ${section&&role==='title'?button('rename-entry','修改子版块名称','data-entry="'+e(section)+'"'):''}</div>`;
   }else{
     const key=(section?'caption.':'')+role;
     const label=(section?slide.series.title+' · ':'')+part;
     const placeholder=copy[role]===undefined&&banner[role]?'默认显示「'+banner[role]+'」':'';
     content=field(key,label,copy[role],{title:32,eyebrow:40,subtitle:60,inscription:30}[role],false,placeholder);
     if(section)content+='<div class="hero-copy-scope"><small>仅用于本子版块的 '+groups.get(section).count+' 张轮播图</small>'+
       button('default-copy','恢复默认文案','class="quiet default-copy"'+(copy[role]===undefined?' hidden':''))+'</div>';
   }
   return `<div class="hero-copy-editor">${picker}<label>文字位置<select data-role>${roles}</select></label>${content}</div>
     <div class="hero-style-head"><h3>${part}样式</h3><small>应用于全部轮播图</small></div>`;
 }
 function typography(){
   const {choices,style:s}=typeState();
   const numeric=(k,label)=>`<label>${label}<span class="unit-input"><input type="number" min="8" max="160" step="1" placeholder="自动" data-type="${k}" value="${s[k]??''}"><small>px</small></span></label>`;
   const roles=options(choices.map(([k,[name]])=>[k,name]),role);
   const card=isCards()?f[active][cardIndex]:null;
   const top=active==='hero'?heroTextFields(roles):`${card?`<label>应用范围<select data-scope>${options([['module','整个模块'],['card','当前卡片 · '+themeTitle(card)]],scope)}</select></label>`:''}<label>要调整的文字<select data-role>${roles}</select></label>`;
   return `${top}${card&&role==='title'?seriesNameField():''}
   ${card&&role==='cardTitle'?linkedNames(entries,card.target):''}
   ${toggle('text',active==='hero'?'显示'+roleMap.hero[role][0]:'显示这处文字',s.visible!==false)}<label>字体<select data-type="font">${options(Object.entries(fonts).map(([k,[n]])=>[k,n]),s.font||'default')}</select></label>
   <div class="type-sizes">${numeric('desktop','桌面字号')}${numeric('mobile','手机字号')}</div>
   <div class="color-line"><label>文字颜色<input type="color" data-type="color" value="${s.color||'#e4c794'}"></label>${button('auto-color',s.color?'恢复原色':'沿用原色')}</div>${button('reset-type','恢复这处文字的默认设置','class="quiet"')}`;
 }
 function inspector(){
   deleteButton.hidden=active==='inner';
   el.querySelector('.inspector-name').textContent=name(active);
   el.querySelector('.inspector-heading small').textContent=isCards()?'竖排系列':'模块设置';
   el.querySelector('.proof footer small').textContent=active==='hero'?'点选预览文字即可编辑':'点选文字可调整样式';
   el.querySelector('[data-pane=content]').textContent=active==='hero'?'选片与裁切':'内容';
   el.querySelector('[data-pane=type]').textContent=active==='hero'?'文字与样式':'文字样式';
   el.querySelectorAll('[data-pane]').forEach(b=>{b.disabled=active==='inner'&&b.dataset.pane==='content';b.setAttribute('aria-pressed',b.dataset.pane===tab)});
   body.innerHTML=tab==='type'?typography():content();showChoices(body);
 }
 function stylesForRole(){
   const {owner}=typeState();
   const styles=owner?(owner.textStyles??={}):(f.textStyles[active]??={});
   return styles;
 }
 function assignField(key,val){
   if(key.startsWith('caption.')){
     const {section,captions}=textContext;
     f.sectionCaptions??=captions;
     const copy=f.sectionCaptions[section]??={};
     copy[key.slice(8)]=val;
     body.querySelector('[data-field="'+key+'"]').placeholder='';
     body.querySelector('[data-op=default-copy]').hidden=false;
   }else if(key==='card.caption')f[active][cardIndex].caption=val;
   else (module()||f)[key]=val;
 }
 function refresh(){if(tab==='content'&&active==='hero')heroPhoto='';moduleList();inspector();change()}
 body.oninput=ev=>{
   const input=ev.target,k=input.dataset.field,t=input.dataset.type;
   if(k){
     assignField(k,input.value);
     if(k===seriesNames[active]){
       input.setCustomValidity(input.value.trim()?'':'请填写系列名称。');
       const title=name(active),item=el.querySelector('[data-row="'+active+'"]');
       item.querySelector('strong').textContent=title;
       item.querySelector('[data-op=rename]').setAttribute('aria-label','改名「'+title+'」');
       el.querySelector('.inspector-name').textContent=el.querySelector('.preview-caption').textContent=title;
     }else if(k==='title'&&module()){moduleList();el.querySelector('.inspector-name').textContent=name(active)}
     change();
   }
   else if(input.matches('[data-focus]')){f.focus=Number(input.value);body.querySelector('output').textContent=f.focus+'%';change()}
   else if(t){
     if(!input.validity.valid)return;
     const styles=stylesForRole(),rule=styles[role]??={};
     if(input.value==='')delete rule[t];else rule[t]=input.type==='number'?Number(input.value):input.value;
     change();
   }
 };
 body.onchange=ev=>{
   const b=ev.target,key=b.dataset.switch;
   if(b.matches('[data-caption-section]')){heroPhoto=textContext.groups.get(b.value).photoId;inspector();updatePreview();return}
   if(b.matches('[data-role]')){role=b.value;inspector();return}
   if(b.matches('[data-scope]')){scope=b.value;inspector();return}
   if(b.matches('[data-layout]')){module().layout=b.value;refresh();return}
   if(!key)return;
   if(key==='module')f.hiddenModules=b.checked?f.hiddenModules.filter(id=>id!==active):[...new Set([...f.hiddenModules,active])];
   if(key==='card')f[active][cardIndex].visible=b.checked;
   if(key==='text'){const styles=stylesForRole();(styles[role]??={}).visible=b.checked}
   moduleList();change();
 };
 const stacked=matchMedia('(max-width:680px), (pointer:coarse) and (orientation:landscape) and (max-height:500px)');
 el.onclick=async ev=>{
   const b=ev.target.closest('button');if(!b)return;
   if(b.dataset.op==='rename'){focusSeriesName(b.closest('[data-row]').dataset.row);return}
   if(b.dataset.op==='tray'){
     tray.hidden=!tray.hidden;b.setAttribute('aria-expanded',String(!tray.hidden));b.textContent=tray.hidden?'展开作品库':'收起作品库';
     if(tray.hidden)arm('');else{drawAssets();tray.querySelector('input').focus()}return;
   }
   if(b.dataset.drag==='asset'){
     arm(armedAsset===b.dataset.key?'':b.dataset.key);
     if(armedAsset&&stacked.matches){
       if(active==='inner'){if(availableModules().length)select(availableModules()[0])}else{tab='content';inspector();if(active==='hero')updatePreview()}
       el.querySelector('.inspector').scrollIntoView({block:'start'});
     }
     return;
   }
   if(armedAsset&&!b.dataset.op){const target=b.closest('[data-drop]');if(target&&canPlace(target)){place(armedAsset,target);return}}
   if(b.dataset.moduleId){
     select(b.dataset.moduleId);
     if(stacked.matches)el.querySelector('.inspector').scrollIntoView({block:'start'});
     return;
   }
   if(b.dataset.pane||b.dataset.op==='hero-text'){
     tab=b.dataset.pane||'type';inspector();body.scrollTop=0;
     if(active==='hero')updatePreview();
     if(b.dataset.op==='hero-text'&&stacked.matches)el.querySelector('.inspector').scrollIntoView({block:'start'});
     return;
   }
   if(b.dataset.op==='default-copy'){
     f.sectionCaptions??=textContext.captions;
     delete f.sectionCaptions[textContext.section][role];
     inspector();change();return;
   }
   if(b.hasAttribute('data-card-select')){cardIndex=Number(b.dataset.cardSelect);inspector();return}
   const pick=b.dataset.pick,op=b.dataset.op,m=module();
   if(op==='manage-theme'){openTheme(f[active][cardIndex].target,b.dataset.entry);return}
   if(op==='rename-entry'){
     const entry=row(b.dataset.entry);
     if(!entry)return;
     renameEntry(entry,(result,stage)=>{
       cacheEntry(result);
       // A new destination must retain the current live title until the homepage draft is saved.
       if(result.kind==='theme'&&!homeCard(value,result.id)){
         const link=homeCard(f,result.id);
         if(link)link.card.title=result.live.title;
       }
       const top=body.scrollTop;
       inspector();body.scrollTop=top;updatePreview();
       tell(stage==='draft'?'名称已保存为草稿。':'名称已提交到预览。');
     });
     return;
   }
   if(op==='new-theme-cover'){
     const theme=newThemeOptions().find(t=>t.id===b.dataset.theme);
     if(!theme)return;
     const card=f[active][cardIndex],title=theme.live.title;
     const picked=await choosePhotos({entries,libraryOnly:true,title:'为「'+title+'」选择配图'});
     if(!picked?.length||!b.isConnected)return;
     if(!confirm('用「'+title+'」替换首页的「'+themeTitle(card)+'」？当前卡片会换用新配图并清空题注。原主题、子版块和作品仍保留。'))return;
     Object.assign(card,{target:theme.id,title,image:picked[0],caption:''});
     refresh();return;
   }
   if(op==='hero-add'){
     if(armedAsset){place(armedAsset,b);return}
     const ids=playlist.map(r=>r.id);
     const added=await choosePhotos({entries,title:'添加轮播照片',multiple:true,exclude:ids});
     if(added?.length){appendToCarousel(f,entries,added);refresh()}
     return;
   }
   if(pick?.startsWith('hero:')){
     const index=Number(pick.slice(5)),id=heroSelection(f)[index];
     const chosen=await choosePhotos({entries,title:'更换轮播照片',selected:[id]});
     if(chosen!==null){replaceHeroPhoto(f,index,chosen[0]);refresh()}
     return;
   }
   if(op==='hero-remove'){
     replaceHeroPhoto(f,playlist[b.closest('[data-drag=hero]').dataset.key].selectionIndex,'');refresh();return;
   }
   if(pick==='card'){
     const card=f[active][cardIndex];
     const result=await choosePhotos({entries,title:'为「'+themeTitle(card)+'」换图',house,includeSamples:true,selected:[card.image]});
     if(!result?.[0]||result[0]===card.image)return;
     card.image=result[0];refresh();return;
   }
   if(op==='photos'){
     const result=await choosePhotos({entries,title:'选择模块照片',multiple:true,limit:MAX_GALLERY_PHOTOS,selected:m.photos});
     if(result!==null){m.photos=result;refresh()}
     return;
   }
   if(op==='new'){
     if(f.modules.length>=MAX_GALLERIES)return;
     const newModule={id:'m-'+crypto.randomUUID(),title:'新模块',intro:'',photos:[],layout:'grid'};
     f.modules.push(newModule);f.moduleOrder.push(newModule.id);select(newModule.id);change();
     const input=body.querySelector('[data-field=title]');input.focus();input.select();return;
   }
   if(op==='restore'){
     const id=b.dataset.restore;
     f.removedModules=f.removedModules.filter(key=>key!==id);f.moduleOrder=orderedModules(f);
     select(id);change();return;
   }
   if(op==='delete'&&active!=='inner'){
     const title=name(active);
     if(!confirm('从首页草稿删除「'+title+'」？模块里的照片会保留在作品库。'))return;
     if(m){f.modules=f.modules.filter(item=>item.id!==active);delete f.textStyles[active]}
     else{
       if(isCards()&&!f[seriesNames[active]].trim())f[seriesNames[active]]=value[seriesNames[active]];
       f.removedModules.push(active);
     }
     f.moduleOrder=f.moduleOrder.filter(id=>id!==active);f.hiddenModules=f.hiddenModules.filter(id=>id!==active);
     select(availableModules()[0]||'inner');change();tell('已从草稿移除「'+title+'」，请保存修改。');return;
   }
   if(op==='up'||op==='down'){const i=f.moduleOrder.indexOf(b.closest('[data-row]').dataset.row);sort('module',i,i+(op==='up'?-1:1),b);return}
   if(op==='hero-up'||op==='hero-down'){
     const index=Number(b.closest('[data-drag=hero]').dataset.key);sort('hero',index,index+(op==='hero-up'?-1:1),b);return;
   }
   if(op==='card-up'||op==='card-down'){sort('card',cardIndex,cardIndex+(op==='card-up'?-1:1),b);return}
   if(b.closest('[data-photo-row]')){
     const i=Number(b.closest('[data-photo-row]').dataset.photoRow);
     if(op==='unplace'){m.photos.splice(i,1);refresh()}else sort('gallery-photo',i,i+(op==='photo-up'?-1:1),b);
     return;
   }
   if(op==='reset-type'||op==='auto-color'){const styles=stylesForRole();if(op==='reset-type')delete styles[role];else if(styles[role])delete styles[role].color;refresh()}
 };
 function sort(kind,from,to,trigger){
   animateReorder(el,kind,from,to,()=>{
     if(kind==='hero'){
       moveCard(playlist,from,to);setCarouselOrder(f,playlist);
     }else if(kind==='module')moveCard(f.moduleOrder,from,to);
     else if(kind==='gallery-photo')moveCard(module().photos,from,to);
     else{moveCard(f[active],from,to);cardIndex=to}
     refresh();
   },trigger);
   tell('已调整顺序，保存后可预览草稿。');
 }
 function canPlace(target){
   const kind=target.dataset.drop;
   if(kind==='hero')return !playlist[target.dataset.key]?.automatic;
   return ['slot','hero','hero-add','card','gallery','gallery-photo'].includes(kind)||(kind==='module'&&f.modules.some(m=>m.id===target.dataset.key));
 }
 function place(id,target){
   const {drop:kind,key}=target.dataset;
   if(kind==='slot'&&key==='card')f[active][cardIndex].image=id;
   else if(kind==='slot'&&key.startsWith('hero:'))replaceHeroPhoto(f,Number(key.slice(5)),id);
   else if(kind==='hero')replaceHeroPhoto(f,playlist[key].selectionIndex,id);
   else if(kind==='hero-add')appendToCarousel(f,entries,[id]);
   else if(kind==='card'){cardIndex=Number(key);f[active][cardIndex].image=id}
   else{
     const m=kind==='gallery-photo'?module():f.modules.find(m=>m.id===key);
     if(!m)return;
     if(!m.photos.includes(id)){
       if(m.photos.length>=MAX_GALLERY_PHOTOS){tell('该模块已选满 500 张，请先移出部分照片。');return}
       m.photos.splice(kind==='gallery-photo'?Number(key):m.photos.length,0,id);
     }
   }
   arm('');refresh();tell('「'+row(id).draft.title+'」已放入草稿。');
 }
 bindCardDrag(el,(a,b)=>{
   if(a.dataset.drag==='asset')return canPlace(b);
   if(a.dataset.drag==='module')return b.dataset.drag==='module';
   return a.dataset.drag===b.dataset.drop;
 },(a,b)=>{
   const {drag:kind,key}=a.dataset,to=b.dataset.key;
   if(kind==='asset'){place(key,b);return}
   if(kind==='module')sort(kind,f.moduleOrder.indexOf(key),f.moduleOrder.indexOf(to));
   else sort(kind,Number(key),Number(to));
 });
 const linked=focusTheme&&homeCard(f,focusTheme);
 select(linked?.group||active);
 if(linked){
   cardIndex=f[active].indexOf(linked.card);inspector();
   if(stacked.matches)el.querySelector('.inspector').scrollIntoView({block:'start'});
 }
 function appendUploaded(moduleId,photos){
   const target=f.modules.find(item=>item.id===moduleId);
   if(target){target.photos=mergeUploadOrder(target.photos,photos);moduleList();inspector();updatePreview()}
 }
 return {appendUploaded,refreshAssets:drawAssets,validateSeriesNames,read:()=>structuredClone(f),dirty:()=>dirty,destroy:()=>{visibility.disconnect();cancelAnimationFrame(drawTicket);preview.destroy()}};
}
