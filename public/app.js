import {themePage,sectionPage,catalogLink,photoPage} from './theme-pages.js';
import {mountSeriesFilter} from './series-filter.js';
import {applyType} from './composition.js';
import {mountExhibition} from './exhibition.js';
import {mountGuestbook} from './guestbook.js';
import {api,esc as e,media,num,icon} from './shared.js';
const $=s=>document.querySelector(s),view=$('#view'),light=$('#light');
let previewId='',data,filter='all',generation=0;
const queryVersion=new URLSearchParams(location.search);
const releasePreview=queryVersion.get('release-preview')==='1';
const releaseUrl='/api/admin/publication/preview?'+new URLSearchParams({
 selectionVersion:queryVersion.get('selectionVersion')||'',catalogVersion:queryVersion.get('catalogVersion')||''
});
const photo=id=>data.photos.find(p=>p.id===id);
const pathTo=(type,id)=>'#/'+type+'/'+encodeURIComponent(id);
const loc=p=>p.location?'<span class="place">'+icon('pin',14)+e(p.location)+'</span>':'';
const pageHead=(name,english)=>'<div class="sectiontitle"><h1>'+e(name)+'</h1><span>'+e(english)+'</span></div>';
function workUrl(id, collectionId) {
 const params=new URLSearchParams();
 if(collectionId)params.set('series',collectionId);
 if(previewId)params.set('preview',previewId);
 return pathTo('photo',id)+(params.size?'?'+params:'');
}
function photoCard(p, collectionId=''){
 const caption=collectionId && !p.demo && p.notes ? '<p class="photo-caption">'+e(p.notes)+'</p>' : '';
 return '<a class="workcard" href="'+workUrl(p.id,collectionId)+'"><div class="cardimage"><img loading="lazy" alt="'+e(p.alt)+'" src="'+media(p.id)+'"></div><h3>'+e(p.title)+'</h3><span>'+e(p.location||p.credit)+'</span>'+caption+'</a>';
}
function works(){
 const c=data.collections.find(x=>x.id===filter);
 view.innerHTML='<section class="inner">'+pageHead('全部作品','Photographs')+'<div class="filters series-filter"></div><div class="workgrid">'+(c?c.photos.map(photo):data.photos).map(p=>photoCard(p,c?.id)).join('')+'</div></section>';
 applyType(view,'inner',data.folio?.textStyles?.inner);
 mountSeriesFilter(view.querySelector('.series-filter'),data.collections,filter,id=>{filter=id;works()});
}
function series(id,page){
 const c=data.collections.find(x=>x.id===id); if(!c)return missing();
 const a=data.ads;const slot=a?.enabled&&(!a.collection||a.collection===id)?'<aside class="local-ad"><small>广告位 · 本地预览</small></aside>':'';
 view.innerHTML=sectionPage(c,data,page,pageHead,photoCard,previewId,slot);
}
function about(){
 const s=data.site;view.innerHTML='<section class="inner about">'+pageHead('关于','About')+'<h2>'+e(s.name)+'</h2><p class="lead">'+e(s.about)+'</p>'+(s.contact?'<p>作品授权联系　'+e(s.contact)+'</p>':'')+'<p class="credit">内置湖畔底图为生成的示意图。其他底图和样片的署名见来源页及作品详情。<a href="/folio/credits.json" target="_blank" rel="noopener">底图来源</a></p>'+'</section>';
}
function missing(){view.innerHTML='<section class="inner"><h1>作品暂未公开</h1><a href="#/">返回作品集</a></section>'}
function detail(id,collectionId){
 const p=photo(id);if(!p)return missing();
 const group=data.collections.find(c=>c.id===collectionId&&c.photos.includes(id)) || data.collections.find(c=>c.photos.includes(id));
 const groupUrl=group?catalogLink('series',group.id,photoPage(group.photos.indexOf(id)),previewId):'#/works';
 const index=group?group.photos.indexOf(id):-1;
 view.innerHTML='<article class="inner detail"><a class="back" href="'+groupUrl+'">← '+e(group?.title||'全部作品')+'</a><div class="detail-heading"><div><h1>'+e(p.title)+'</h1>'+loc(p)+(p.taken?'<time class="taken" datetime="'+e(p.taken)+'">'+e(p.taken.replace('-',' 年 '))+' 月</time>':'')+'</div><button class="outline" id="showHD">'+icon('expand',17)+' 查看高清</button></div><div class="detail-img"><img src="'+media(id,'cover')+'" alt="'+e(p.alt)+'"></div><div class="caption"><span>'+e(p.demo?'样片摄影 / '+p.credit:data.site.copyright)+' · '+p.width+' × '+p.height+'</span>'+(p.source?'<a href="'+e(p.source)+'" rel="noopener" target="_blank">样片来源 ↗</a>':'')+'</div>'+(p.notes?'<p class="lead">'+e(p.notes)+'</p>':'')+'</article>';
 $('#showHD').onclick=()=>{light.querySelector('span').textContent=p.title+'　'+p.width+' × '+p.height;light.querySelector('.lightimage').classList.add('fit');$('#zoom').textContent='原尺寸';$('#zoom').setAttribute('aria-pressed','false');light.querySelector('.lightimage').innerHTML='<img src="'+media(id,'full')+'" alt="'+e(p.alt)+'">';light.showModal()};
 if(group){
   const nav=document.createElement('nav');nav.className='work-paging';nav.setAttribute('aria-label','系列内作品');
   const neighbor=(offset,label)=>{
     const target=group.photos[index+offset];
     return target?'<a href="'+workUrl(target,group.id)+'">'+label+'</a>':'<span aria-disabled="true">'+label+'</span>';
   };
   nav.innerHTML=neighbor(-1,'← 上一幅')+'<small>'+e(group.title)+'　'+(index+1)+' / '+group.photos.length+'</small>'+neighbor(1,'下一幅 →');
   view.querySelector('.caption').after(nav);
 }
}
let unmountExhibition,unmountGuestbook;
async function route(){
 unmountGuestbook?.();
 unmountGuestbook=undefined;
 unmountExhibition?.();
 unmountExhibition=undefined;
 const g=++generation;
 const [path,query='']=location.hash.slice(1).split('?');
 const [name,id]=path.replace(/^\//,'').split('/');
 const params=new URLSearchParams(query);
 previewId=releasePreview?'':['photo','series','theme'].includes(name)?params.get('preview')||'':!name&&params.get('preview')==='folio'?'folio':'';
 document.body.classList.toggle('is-home',!name);
 if(light.open)light.close();
 try{const fresh=await api(releasePreview?releaseUrl:previewId?'/api/admin/preview?id='+encodeURIComponent(previewId):'/api/catalog');if(g!==generation)return;data=fresh;
 $('#brand').textContent=data.site.name;$('.footer-brand').textContent=data.site.name;$('#copyright').textContent='© '+new Date().getFullYear()+' '+data.site.copyright;
 document.querySelectorAll('[data-nav]').forEach(n=>n.classList.toggle('active',n.dataset.nav===(name==='about'?'about':name?'works':'home')));
 document.title=(name==='photo'?photo(id)?.title:name==='theme'?data.themes.find(t=>t.id===id)?.title:name==='series'?data.collections.find(c=>c.id===id)?.title:name==='about'?'关于':'自然风光摄影')+' · '+data.site.name;
 if(name==='photo')detail(id,params.get('series'));else if(name==='works')works();else if(name==='series')series(id,params.get('page'));else if(name==='theme'){const theme=data.themes.find(t=>t.id===id);if(theme)view.innerHTML=themePage(theme,data,pageHead,previewId);else missing()}else if(name==='about')about();else if(!name)unmountExhibition=mountExhibition(view,data,workUrl);else missing();
 if(g===generation){
   if(name&&name!=='works')applyType(view,'inner',data.folio?.textStyles?.inner);
   if(previewId||releasePreview){const banner=document.createElement('aside');banner.className='preview-label';banner.textContent=releasePreview?'发布效果预览 · 含待发布选片':'站主预览 · 已保存的草稿';view.prepend(banner)}
   window.scrollTo(0,0);
   if(!previewId&&!releasePreview&&(!name||(name==='photo'&&photo(id)))){
     unmountGuestbook=mountGuestbook({photo:name?photo(id):null,photos:data.photos,workUrl});
   }
 }
 }catch(err){if(g===generation)view.innerHTML='<section class="inner"><p>'+e(err.message)+'</p>'+(releasePreview?'<a href="/admin">返回后台，重新打开发布清单</a>':'<a href="/">重新加载</a>')+'</section>'}
}
function toggleZoom(){
 const fit=light.querySelector('.lightimage').classList.toggle('fit');
 $('#zoom').textContent=fit?'原尺寸':'适应屏幕';$('#zoom').setAttribute('aria-pressed',String(!fit));
}
$('#zoom').onclick=toggleZoom;light.querySelector('.lightimage').onclick=ev=>{if(ev.target.tagName==='IMG')toggleZoom()};
$('#light-close').onclick=()=>light.close();light.onclose=()=>light.querySelector('.lightimage').replaceChildren();
window.addEventListener('hashchange',route);route();
