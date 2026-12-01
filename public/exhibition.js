import {esc as e,media,icon,num} from './shared.js';

const backgrounds=['lakeside','garden','court','water','wood'];
function photoUrl(id,available,fallback) {
  if(backgrounds.includes(id))return '/folio/'+id+'.jpg';
  return available.has(id)?media(id,'cover'):'/folio/'+fallback+'.jpg';
}

function chapterHead(mark,title,caption,translation) {
  return `<header class="chapter-head"><h2><b>${e(mark)}</b><span>${e(title)}</span></h2>
    <span class="colophon">${caption}<small>${translation}</small></span></header>`;
}

export function mountExhibition(view,data,workUrl) {
  const {folio:f,photos,collections}=data;
  const available=new Set(photos.map(p=>p.id));
  const seriesLink=c=>'#/series/'+encodeURIComponent(c.id);
  const workLink=p=>workUrl(p.id,collections.find(c=>c.photos.includes(p.id))?.id);
  function destination(target,fallback) {
    const c=collections.find(c=>c.id===target);
    if(c)return seriesLink(c);
    const p=photos.find(p=>p.id===target);
    return p?workLink(p):target?'#/works':fallback;
  }
  function panel(card,i) {
    const fallback=collections[i]?seriesLink(collections[i]):'#/works';
    return `<a class="ink-panel seriescard" href="${destination(card.target,fallback)}">
      <img class="plate-image" loading="lazy" alt="" src="${photoUrl(card.image,available,backgrounds[i+1])}">
      <div class="panel-writing"><h3 style="--characters:${Array.from(card.title).length}">${e(card.title)}</h3><p>${e(card.caption)}</p></div>
      <span class="panel-open" aria-hidden="true">${icon('out',17)}</span></a>`;
  }
  function study(card,i) {
    const fallback=photos[i]?workLink(photos[i]):'#/works';
    return `<a class="study" href="${destination(card.target,fallback)}">
      <div class="study-photo"><img loading="lazy" alt="" src="${photoUrl(card.image,available,backgrounds[i+1])}">
        <span class="study-symbol">${e(card.mark)}<small>${e(card.english)}</small></span>
        <span class="study-name">${e(card.title)}</span></div>
      <p>${e(card.caption)}</p></a>`;
  }
  const plates=f.plates.map((c,i)=>c.visible?panel(c,i):'').join('');
  const studies=f.details.map((c,i)=>c.visible?study(c,i):'').join('');
  const gallery=collections.map(c=>photos.find(p=>p.id===(c.photos.includes(c.cover)?c.cover:c.photos[0]))).filter(Boolean);
  const heroSeries=collections.find(c=>c.photos.includes(f.heroImage));
  const first=photoUrl(f.heroImage,available,'lakeside');
  const slides=[{src:first,href:available.has(f.heroImage)?workUrl(f.heroImage):'#/works',alt:photos.find(p=>p.id===f.heroImage)?.alt || ''}];
  const second=f.secondHeroImage;
  if(second && second!==f.heroImage && (backgrounds.includes(second)||available.has(second))){
    const photo=photos.find(p=>p.id===second);
    slides.push({src:photoUrl(second,available,'lakeside'),href:photo?workLink(photo):'#/works',alt:photo?.alt || ''});
  }
  for(const photo of gallery){
    if(photo.id!==f.heroImage && photo.id!==second)slides.push({src:media(photo.id,'cover'),href:workLink(photo),alt:photo.alt});
  }
  view.innerHTML=`<div class="exhibition">
    <section class="opening" aria-label="开篇影像" aria-roledescription="轮播" style="--focus:${Number(f.focus)}%">
      <div class="opening-frames"><img class="opening-img hero-img" fetchpriority="high" alt="${e(slides[0].alt)}" src="${first}"></div>
      <div class="opening-copy"><div class="title-slip"><p class="above-title">${e(f.eyebrow)}</p><h1>${e(f.title)}</h1><p class="below-title">${e(f.subtitle)}</p>
        ${heroSeries ? `<a class="hero-series" href="${seriesLink(heroSeries)}">浏览全组 · ${heroSeries.photos.length} 幅 ${icon('arrow',13)}</a>` : ''}</div></div>
      <div class="opening-foot"><a class="enter" href="${slides[0].href}">观影 ${icon('arrow',15)}</a><p>${e(f.inscription)}</p>
      <div class="folio-pager"><button data-slide="-1" aria-label="上一张精选作品">${icon('left',15)}</button><span aria-live="polite">01 / ${num(slides.length)}</span><button data-slide="1" aria-label="下一张精选作品">${icon('right',15)}</button></div></div>
    </section>
    ${plates?'<section aria-label="摄影系列">'+chapterHead(f.plateMark,f.plateTitle,'摄影系列','PHOTOGRAPHIC SERIES')+'<div class="ink-panels">'+plates+'</div></section>':''}
    ${studies?'<section aria-label="影像选页">'+chapterHead(f.detailMark,f.detailTitle,'影像选页','SELECTED STUDIES')+'<div class="studies">'+studies+'</div></section>':''}
  </div>`;
  const opening=view.querySelector('.opening');
  const frames=opening.querySelector('.opening-frames');
  let index=0, revision=0;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  async function turn(step) {
    const ticket=++revision;
    index=(index+step+slides.length)%slides.length;
    const next=slides[index],img=new Image();
    img.className='opening-img hero-img';img.alt=next.alt||'';img.src=next.src;
    try{await img.decode()}catch{return}
    if(ticket!==revision||!opening.isConnected)return;
    const prev=frames.lastElementChild;
    frames.replaceChildren(prev,img);
    opening.querySelector('.enter').href=next.href;
    opening.querySelector('.folio-pager span').textContent=num(index+1)+' / '+num(slides.length);
    if(!motion.matches){
      const a=img.animate([{opacity:0,transform:'scale(1.025)'},{opacity:1,transform:'scale(1)'}],{duration:600,easing:'ease-out'});
      a.finished.then(()=>prev.remove()).catch(()=>{});
    }else prev.remove();
  }
  opening.querySelector('.folio-pager').hidden=slides.length<2;
  opening.querySelectorAll('[data-slide]').forEach(b=>b.onclick=()=>turn(Number(b.dataset.slide)));
  if(slides.length>1){
    opening.onkeydown=ev=>{
      if(ev.key!=='ArrowLeft'&&ev.key!=='ArrowRight')return;
      ev.preventDefault();turn(ev.key==='ArrowLeft'?-1:1);
    };
    let touch;
    opening.onpointerdown=ev=>{
      if(ev.pointerType!=='touch'||!ev.isPrimary||ev.target.closest('a,button'))return;
      touch={id:ev.pointerId,x:ev.clientX,y:ev.clientY};
    };
    opening.onpointercancel=()=>{touch=null};
    opening.onpointerup=ev=>{
      if(touch?.id!==ev.pointerId)return;
      const dx=ev.clientX-touch.x,dy=ev.clientY-touch.y;
      touch=null;
      if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.5)turn(dx<0?1:-1);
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
}
