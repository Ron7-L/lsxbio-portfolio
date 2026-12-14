import {carouselSlides} from './carousel.js';
import {esc as e,media,icon,num} from './shared.js';

import {orderedModules,applyType} from './composition.js';

const backgrounds=['lakeside','garden','court','water','wood'];
const slideDelay=5000;
function photoUrl(id,available,fallback) {
  if(backgrounds.includes(id))return '/folio/'+id+'.jpg';
  return available.has(id)?media(id,'cover'):'/folio/'+fallback+'.jpg';
}

function chapterHead(mark,title,caption,translation) {
  return `<header class="chapter-head"><h2><b>${e(mark)}</b><span>${e(title)}</span></h2>
    <span class="colophon"><span class="chapter-label">${e(caption)}</span><small>${e(translation)}</small></span></header>`;
}

export function mountExhibition(view,data,workUrl,onlyModule) {
  const {folio:f,photos,collections}=data;
  const available=new Set(photos.map(p=>p.id));
  const seriesLink=c=>'#/series/'+encodeURIComponent(c.id);
  const wants=id=>(!onlyModule||onlyModule===id)&&!f.removedModules?.includes(id);
  const firstSeries=new Map();
  for(const collection of collections){
    for(const id of collection.photos)if(!firstSeries.has(id))firstSeries.set(id,collection);
  }
  const workLink=p=>workUrl(p.id,firstSeries.get(p.id)?.id);
  const themes=new Map((data.themes||[]).map(theme=>[theme.id,theme]));
  const themeLink=id=>'#/theme/'+encodeURIComponent(id)+(location.hash.includes('preview=folio')?'?preview=folio':'');
  function panel(card,i) {
    const title=themes.get(card.target)?.title||card.title;
    return `<a class="ink-panel seriescard" data-card="${i}" aria-label="${e(title)}" href="${themeLink(card.target)}">
      <img class="plate-image" loading="lazy" alt="" src="${photoUrl(card.image,available,backgrounds[i+1])}">
      <div class="panel-writing"><h3 style="--characters:${Array.from(title).length}">${e(title)}</h3><p>${e(card.caption)}</p></div>
      <span class="panel-open" aria-hidden="true">${icon('out',17)}</span></a>`;
  }
  function study(card,i) {
    const title=themes.get(card.target)?.title||card.title;
    return `<a class="study" data-card="${i}" aria-label="${e(title)}" href="${themeLink(card.target)}">
      <div class="study-photo"><img loading="lazy" alt="" src="${photoUrl(card.image,available,backgrounds[i+1])}">
        <span class="study-symbol"><span class="study-mark">${e(card.mark)}</span><small>${e(card.english)}</small></span>
        <span class="study-name">${e(title)}</span></div>
      <p>${e(card.caption)}</p></a>`;
  }
  const plates=wants('plates')&&f.plates.map((c,i)=>c.visible?panel(c,i):'').join('');
  const studies=wants('details')&&f.details.map((c,i)=>c.visible?study(c,i):'').join('');
  const sections=new Map();
  if(plates)sections.set('plates',chapterHead(f.plateMark,f.plateTitle,f.plateLabel??'摄影系列',f.plateEnglish??'PHOTOGRAPHIC SERIES')+'<div class="ink-panels">'+plates+'</div>');
  if(studies)sections.set('details',chapterHead(f.detailMark,f.detailTitle,f.detailLabel??'影像选页',f.detailEnglish??'SELECTED STUDIES')+'<div class="studies">'+studies+'</div>');
  const byId=new Map(photos.map(p=>[p.id,p]));
  for(const m of f.modules||[]){
    if(!wants(m.id))continue;
    const items=m.photos.map(id=>byId.get(id)).filter(Boolean);
    const pictures=items.map(p=>`<a class="gallery-item" href="${workLink(p)}" aria-label="${e(p.title)}"><img src="${media(p.id,m.layout==='wide'?'cover':'thumb')}" alt="${e(p.alt)}" loading="lazy"><h3>${e(p.title)}</h3>${p.notes?'<p>'+e(p.notes)+'</p>':''}</a>`).join('');
    sections.set(m.id,`<div class="gallery-section"><h2 class="gallery-title">${e(m.title)}</h2>${m.intro?'<p class="gallery-intro">'+e(m.intro)+'</p>':''}<div class="gallery-photos ${m.layout==='wide'?'wide':''}">${pictures}</div></div>`);
  }
  const names={plates:'摄影系列',details:'影像选页',...Object.fromEntries((f.modules||[]).map(m=>[m.id,m.title]))};
  const playlist=carouselSlides(f,photos,collections);
  const slides=playlist.map(item=>item.photo);
  const slideSources=new Map(playlist.map(item=>[item.photo.id,item.series]));
  const slideLink=p=>workUrl(p.id,slideSources.get(p.id)?.id);
  const first=slides[0];
  const hero=wants('hero')?`<section class="opening" data-module="hero" aria-label="开篇影像" ${slides.length>1?'aria-roledescription="轮播"':''} style="--focus:${Number(f.focus)}%">
      <div class="opening-frames">${first?`<img class="opening-img hero-img" fetchpriority="high" alt="${e(first.alt)}" src="${media(first.id,'cover')}">`:''}</div>
      <div class="opening-copy"><div class="title-slip"><p class="above-title">${e(f.eyebrow)}</p><h1>${e(f.title)}</h1><p class="below-title">${e(f.subtitle)}</p>
        <a class="hero-series" hidden><span></span> ${icon('arrow',13)}</a></div></div>
      <div class="opening-foot">${first?`<a class="enter" href="${slideLink(first)}">观影 ${icon('arrow',15)}</a>`:''}<p>${e(f.inscription)}</p>
      ${slides.length>1?`<div class="folio-pager">
        <button data-slide="-1" aria-label="上一张精选作品">${icon('left',15)}</button>
        <button data-playback aria-label="暂停自动轮播" title="暂停自动轮播"><span>01 / ${num(slides.length)}</span></button>
        <button data-slide="1" aria-label="下一张精选作品">${icon('right',15)}</button>
      </div>`:''}</div>
    </section>`:'';
  view.innerHTML=`<div class="exhibition">${hero}
    ${orderedModules(f).filter(id=>sections.has(id)&&!f.hiddenModules?.includes(id)).map(id=>`<section data-module="${e(id)}" aria-label="${e(names[id])}">${sections.get(id)}</section>`).join('')}
  </div>`;
  for(const section of view.querySelectorAll('[data-module]')){
    const id=section.dataset.module;
    applyType(section,id,f.textStyles?.[id]);
    for(const card of section.querySelectorAll('[data-card]'))applyType(card,id,f[id][Number(card.dataset.card)].textStyles);
  }
  const opening=view.querySelector('.opening');
  if(!opening)return;
  const frames=opening.querySelector('.opening-frames');
  const seriesEntry=opening.querySelector('.hero-series');
  function showSeries(photo) {
    const group=slideSources.get(photo?.id);
    seriesEntry.hidden=!group;
    if(group){
      seriesEntry.href=seriesLink(group);
      seriesEntry.querySelector('span').textContent='浏览全组 · '+group.photos.length+' 幅';
    }else{
      seriesEntry.removeAttribute('href');
      seriesEntry.querySelector('span').textContent='';
    }
  }
  showSeries(first);
  let index=0, displayed=0, revision=0;
  let timer, touch, paused=false;
  const doc=opening.ownerDocument;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  function schedule(){
    clearTimeout(timer);
    if(!paused&&!touch&&!doc.hidden&&opening.isConnected){
      timer=setTimeout(()=>turn(1),slideDelay);
    }
  }
  function resetPlayback(){
    // Ignore an in-flight image if playback was interrupted before it appeared.
    revision++;
    index=displayed;
    schedule();
  }
  async function turn(step) {
    clearTimeout(timer);
    const ticket=++revision;
    index=(index+step+slides.length)%slides.length;
    const next=slides[index],img=new Image();
    img.className='opening-img hero-img';img.alt=next.alt||'';img.src=media(next.id,'cover');
    try{await img.decode()}catch{
      if(ticket===revision)schedule();
      return;
    }
    if(ticket!==revision||!opening.isConnected)return;
    displayed=index;
    const prev=frames.lastElementChild;
    frames.replaceChildren(prev,img);
    opening.querySelector('.enter').href=slideLink(next);
    showSeries(next);
    opening.querySelector('.folio-pager span').textContent=num(index+1)+' / '+num(slides.length);
    if(!motion.matches){
      const a=img.animate([{opacity:0,transform:'scale(1.025)'},{opacity:1,transform:'scale(1)'}],{duration:600,easing:'ease-out'});
      a.finished.then(()=>prev.remove()).catch(()=>{});
    }else prev.remove();
    schedule();
  }
  opening.querySelectorAll('[data-slide]').forEach(b=>b.onclick=()=>turn(Number(b.dataset.slide)));
  if(slides.length>1){
    const playback=opening.querySelector('[data-playback]');
    opening.setAttribute('aria-live','off');
    playback.onclick=()=>{
      paused=!paused;
      playback.toggleAttribute('data-paused',paused);
      playback.title=paused?'继续自动轮播':'暂停自动轮播';
      playback.setAttribute('aria-label',playback.title);
      opening.setAttribute('aria-live',paused?'polite':'off');
      resetPlayback();
    };
    doc.addEventListener('visibilitychange',resetPlayback);
    schedule();
    opening.onkeydown=ev=>{
      if(ev.key!=='ArrowLeft'&&ev.key!=='ArrowRight')return;
      ev.preventDefault();turn(ev.key==='ArrowLeft'?-1:1);
    };
    opening.onpointerdown=ev=>{
      if(ev.pointerType!=='touch'||!ev.isPrimary||ev.target.closest('a,button'))return;
      touch={id:ev.pointerId,x:ev.clientX,y:ev.clientY};
      resetPlayback();
    };
    opening.onpointercancel=ev=>{
      if(touch?.id!==ev.pointerId)return;
      touch=null;
      schedule();
    };
    opening.onpointerup=ev=>{
      if(touch?.id!==ev.pointerId)return;
      const dx=ev.clientX-touch.x,dy=ev.clientY-touch.y;
      touch=null;
      if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.5)turn(dx<0?1:-1);
      else schedule();
    };
  }
  if(matchMedia('(hover:hover) and (pointer:fine)').matches) {
    opening.onpointermove=ev=>{
      if(motion.matches)return;
      const box=opening.getBoundingClientRect();
      frames.style.setProperty('--shift-x',((ev.clientX-box.left)/box.width-.5)*6+'px');
      frames.style.setProperty('--shift-y',((ev.clientY-box.top)/box.height-.5)*4+'px');
    };
    opening.onpointerleave=()=>{frames.style.removeProperty('--shift-x');frames.style.removeProperty('--shift-y')};
  }
  return ()=>{
    revision++;
    clearTimeout(timer);
    doc.removeEventListener('visibilitychange',resetPlayback);
  };
}
