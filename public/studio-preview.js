import {mountExhibition} from './exhibition.js';
import {esc as e,media} from './shared.js';
import {applyType,roleMap,newPhotoRefs,projectEntries,queuedAdditions} from './composition.js';
import {carouselRows,setCarouselOrder,bannerFor,sectionCaptions} from './carousel.js';
export {studioPreview};

export function studioCatalog(folio,entries,active='hero',{includeQueued=true}={}){
  const rows=new Map(entries.map(row=>[row.id,row]));
  const layout=entries.find(r=>r.kind==='layout')?.live,order=layout?.collections||[];
  const groups=[];
  if(includeQueued)for(const id of order){
    const section=rows.get(id);
    if(!section?.live||!section.draft?.photos)continue;
    const photos=queuedAdditions(section,key=>rows.get(key)?.inRelease).map(id=>({id}));
    if(photos.length)groups.push({id,photos});
  }
  const pending=projectEntries(id=>rows.get(id),groups);
  if(pending.size)entries=entries.map(r=>pending.has(r.id)?{...r,live:pending.get(r.id)}:r);
  const photoRows=entries.filter(r=>r.kind==='photo');
  const publishedFolio=entries.find(r=>r.id==='folio')?.live;
  // A hidden module remains editable in the inspector.
  const inspectedFolio={...folio,hiddenModules:(folio.hiddenModules||[]).filter(id=>id!==active)};
  const adding=new Set(newPhotoRefs(inspectedFolio,publishedFolio));
  const photos=photoRows.filter(r=>r.live||adding.has(r.id)).map(r=>({id:r.id,...(r.live||r.draft)}));
  const ranks=new Map(layout?.coverOrder?.map((id,i)=>[id,i]));
  const visible=new Set(photos.map(p=>p.id));
  // Show the linked names in the editor while keeping the actual preview's photo membership.
  const collections=order.map(id=>entries.find(r=>r.id===id)).filter(r=>r?.live).map(r=>({...r.live,id:r.id,
    ...(ranks.has(r.id)?{coverRank:ranks.get(r.id)}:{}),
    title:r.draft?.themeId===r.live.themeId?r.draft?.title||r.live.title:r.live.title,
    photos:r.live.photos.filter(id=>visible.has(id))})).filter(c=>c.photos.length);
  return {folio:inspectedFolio,photos,collections,themes:entries.filter(r=>r.kind==='theme').map(r=>({id:r.id,...r.live,title:r.draft?.title||r.live?.title}))};
}

export function studioCarousel(folio,entries,options){
  const {photos,collections}=studioCatalog(folio,entries,'hero',options);
  return {rows:carouselRows(folio,photos,collections),collections};
}

// Use the actual photo even when several slides share the same section copy.
export function heroTextContext(folio,entries,photoId){
  const {rows,collections}=studioCarousel(folio,entries);
  const slides=rows.filter(r=>r.photo);
  const slide=slides.find(s=>s.id===photoId)||slides[0];
  const groups=new Map();
  for(const {series,id,photo} of slides){
    const key=series?.id||id;
    if(!groups.has(key))groups.set(key,{photoId:id,label:series?.title||'未分组 · '+photo.title,count:0});
    groups.get(key).count++;
  }
  const captions=sectionCaptions(folio,collections);
  const section=slide?.series?.id;
  const copy=section?captions[section]||{}:slide?null:folio;
  return {groups,slide,section,captions,copy,collections,banner:bannerFor(slide,folio,captions)};
}

export function appendToCarousel(folio,entries,ids){
  const {rows}=studioCarousel(folio,entries);
  const existing=new Set(rows.map(r=>r.id));
  const added=[...new Set(ids)].filter(id=>!existing.has(id));
  if(added.length)setCarouselOrder(folio,[...rows,...added.map(id=>({id}))]);
}

function studioPreview(host,entries,onText){
 const iframe=host.querySelector('iframe'),frame=host.querySelector('.proof-window'),mat=host.querySelector('.proof-mat');
 const doc=iframe.contentDocument;
 for(const href of ['/styles.css','/exhibition.css']){
   const css=doc.createElement('link');css.rel='stylesheet';css.href=href;doc.head.append(css);
 }
 doc.documentElement.lang='zh-CN';doc.body.style.cssText='padding:0;background:#090a08';
 doc.body.innerHTML='<main id="preview-art"></main>';
 const art=doc.querySelector('main');
 const hint=doc.createElement('style');
 hint.textContent='[data-edit-type]{cursor:text;pointer-events:auto}[data-edit-type]:hover{outline:2px dashed #c5dcb6;outline-offset:3px}';doc.head.append(hint);
 doc.addEventListener('click',ev=>{
   if(ev.target.closest('a'))ev.preventDefault();
   const target=ev.target.closest('[data-edit-type]');
   if(target)onText(target.dataset.editType,target.closest('[data-card]')?.dataset.card);
 });
 let mobile=false,resizeTicket=0,unmountExhibition;
 function resize(){
   const width=mobile?390:1120;
   iframe.style.width=width+'px';
   const available=Math.min(mat.clientWidth,mobile?310:Infinity);
   const height=getComputedStyle(mat).getPropertyValue('--fit-preview').trim()==='1'?mat.clientHeight:Infinity;
   if(!available||!height)return;
   const content=Math.max(240,Math.min(art.scrollHeight||480,mobile?650:620));
   const scale=Math.min(available/width,height/content);
   frame.style.width=Math.ceil(width*scale)+'px';
   iframe.style.height=content+'px';iframe.style.transform='scale('+scale+')';
   frame.style.height=Math.ceil(content*scale)+'px';
 }
 function scheduleResize(){
   if(!resizeTicket)resizeTicket=requestAnimationFrame(()=>{resizeTicket=0;resize()});
 }
 const observer=new ResizeObserver(scheduleResize);observer.observe(mat);observer.observe(art);
 host.querySelectorAll('[data-device]').forEach(b=>b.onclick=()=>{
   mobile=b.dataset.device==='mobile';
   host.querySelectorAll('[data-device]').forEach(x=>x.setAttribute('aria-pressed',x===b));
   scheduleResize();
 });
 function render(folio,active,editor){
   unmountExhibition?.();
   unmountExhibition=undefined;
   const {folio:inspectedFolio,photos,collections,themes}=studioCatalog(folio,entries,active);
   if(active==='inner'){
     const first=carouselRows(folio,photos,collections).find(r=>r.photo);
     const c=first?.series||collections[0];
     const p=first?.photo||photos[0];
     art.innerHTML=`<section class="inner"><div class="sectiontitle"><h1>${e(c?.title||'作品集')}</h1><span>Collection</span></div><p class="lead">${e(c?.intro||'')}</p>${p?`<article class="workcard"><img style="width:100%;max-height:280px;object-fit:cover" alt="" src="${media(p.id,'cover')}"><h3>${e(p.title)}</h3><p class="photo-caption">${e(p.notes)}</p></article><div class="detail-heading"><div><span class="place">${e(p.location||'拍摄地点')}</span><time class="taken">${e(p.taken||'拍摄年月')}</time></div></div>`:''}</section>`;
     applyType(art,'inner',folio.textStyles.inner);
   }else{
     unmountExhibition=mountExhibition(art,{folio:inspectedFolio,photos,collections,themes},id=>'#/photo/'+id,active,editor);
     if(!art.querySelector('[data-module]'))art.innerHTML='<p style="padding:32px;color:#ddd">此模块中的卡片均已隐藏</p>';
   }
   for(const [role,[,selector]] of Object.entries(roleMap[active]||roleMap.gallery)){
     art.querySelectorAll(selector).forEach(el=>el.dataset.editType=role);
   }
   scheduleResize();
 }
 return {render,destroy:()=>{unmountExhibition?.();observer.disconnect();cancelAnimationFrame(resizeTicket)}};
}
