import {heroSelection} from './carousel.js';
export const MAX_GALLERIES=60;
export const MAX_GALLERY_PHOTOS=500;
export {roleMap,fonts,orderedModules,photoRefs,newPhotoRefs,applyType};
const panelFields={mark:['分节题字','.chapter-head h2 b'],title:['系列名称','.chapter-head h2 span'],label:['栏目小字','.chapter-label'],english:['英文小字','.colophon small']};
const verticalRoles={...panelFields,cardTitle:['卡片标题','.panel-writing h3'],caption:['卡片题注','.panel-writing p']};
const roleMap={
 hero:{eyebrow:['眉题','.above-title'],title:['主标题','h1'],subtitle:['副标题','.below-title'],inscription:['底部题记','.opening-foot p'],series:['系列入口','.hero-series']},
 plates:verticalRoles,
 details:verticalRoles,
 gallery:{title:['模块标题','.gallery-title'],intro:['模块说明','.gallery-intro'],photoTitle:['作品标题','.gallery-item h3'],notes:['作品图注','.gallery-item p']},
 inner:{title:['页面大标题','.sectiontitle h1,.detail-heading h1'],english:['英文小标题','.sectiontitle span'],intro:['简介与拍摄手记','.lead'],photoTitle:['作品卡片标题','.workcard h3'],notes:['卡片图注','.photo-caption'],location:['拍摄地点','.detail-heading .place'],date:['拍摄年月','.taken']}
};
const fonts={default:['沿用原样',''],song:['宋体','"Songti SC",SimSun,serif'],sans:['黑体','"Microsoft YaHei","PingFang SC",sans-serif'],brush:['毛笔','Inscription,MaShan,KaiTi,serif'],kai:['楷体','KaiTi,STKaiti,serif']};
function orderedModules(folio){
 const ids=['plates','details',...(folio.modules||[]).map(m=>m.id)];
 return [...new Set([...(folio.moduleOrder||[]),...ids])].filter(id=>ids.includes(id)&&!folio.removedModules?.includes(id));
}
function photoRefs(f){
 const hidden=new Set([...(f.hiddenModules||[]),...(f.removedModules||[])]);
 return [...new Set([
   ...(hidden.has('hero')?[]:heroSelection(f)),
   ...['plates','details'].flatMap(k=>hidden.has(k)?[]:f[k].filter(c=>c.visible).map(c=>c.image)),
   ...(f.modules||[]).filter(m=>!hidden.has(m.id)).flatMap(m=>m.photos)
 ].filter(Boolean))];
}
function newPhotoRefs(draft,live){
 const previous=new Set(live?photoRefs(live):[]);
 return photoRefs(draft).filter(id=>!previous.has(id));
}
function applyType(host,group,styles={}){
 for(const [role,[,selector]] of Object.entries(roleMap[group]||roleMap.gallery)){
   const s=styles[role];if(!s)continue;
   for(const el of host.querySelectorAll(selector)){
     if(typeof s.visible==='boolean')el.toggleAttribute('data-type-off',!s.visible);
     if(fonts[s.font]?.[1])el.style.fontFamily=fonts[s.font][1];
     if(s.color)el.style.color=s.color;
     if(s.desktop){el.classList.add('type-desktop');el.style.setProperty('--type-desktop',s.desktop+'px')}
     if(s.mobile){el.classList.add('type-mobile');el.style.setProperty('--type-mobile',s.mobile+'px')}
   }
 }
}

// Preserve the existing card order. On retry, insert recovered photos before
// the next photo from the same selection that was already placed.
export function mergeUploadOrder(existing,batch){
  const present=new Set(existing),before=new Map();
  let pending=[];
  for(const id of batch){
    if(present.has(id)){if(pending.length){before.set(id,pending);pending=[]}}
    else pending.push(id);
  }
  return existing.flatMap(id=>[...(before.get(id)||[]),id]).concat(pending);
}

// Only queued additions enter a release. Preserve the submitted section copy,
// cover and existing order, including photos removed in an unrelated draft.
export function queuedAdditions(section,selected){
  const live=new Set(section.live.photos);
  return section.draft.photos.filter(id=>!live.has(id)&&selected(id));
}

export function projectEntries(get,groups){
  const pending=new Map();
  for(const group of groups){
    const r=get(group.id),ids=group.photos.map(p=>p.id);
    const selected=new Set([...r.live.photos,...ids]);
    const photos=mergeUploadOrder(r.live.photos,r.draft.photos.filter(id=>selected.has(id)));
    const live={...r.live,photos};
    live.cover||=photos[0];
    pending.set(r.id,live);
    for(const id of ids){
      const photo=get(id);
      if(!photo.live)pending.set(id,photo.draft);
    }
  }
  return pending;
}
