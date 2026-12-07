import {esc as e,media} from './shared.js';

const pageSize=12;
export const photoPage=index=>Math.floor(Math.max(0,index)/pageSize)+1;
export function catalogLink(kind,id,page=1,preview=''){
  const params=new URLSearchParams();
  if(page>1)params.set('page',page);
  if(preview)params.set('preview',preview);
  return '#/'+kind+'/'+encodeURIComponent(id)+(params.size?'?'+params:'');
}

export function themePage(theme,data,head,preview){
  const sections=data.collections.filter(c=>c.themeId===theme.id);
  const photos=new Map(data.photos.map(p=>[p.id,p]));
  const blocks=sections.map(section=>{
    const href=catalogLink('series',section.id,1,preview);
    const thumbnails=section.photos.slice(0,8).map(id=>{
      const p=photos.get(id);
      return '<a href="'+href+'" aria-label="'+e('查看'+section.title+'作品列表')+'"><img src="'+media(id)+'" alt="'+e(p.alt||p.title)+'" loading="lazy" decoding="async"></a>';
    }).join('');
    return '<section class="theme-section"><header><h2><a href="'+href+'">'+e(section.title)+'</a></h2><a class="section-more" href="'+href+'">查看全部 '+section.photos.length+' 幅 →</a></header>'+
      (section.intro?'<p>'+e(section.intro)+'</p>':'')+(thumbnails?'<div class="theme-previews">'+thumbnails+'</div>':'<p class="muted">暂未选入作品。</p>')+'</section>';
  });
  return '<article class="inner theme-page"><a class="back" href="#/'+(preview==='folio'?'?preview=folio':'')+'">← 首页</a>'+head(theme.title,'Theme')+
    (theme.intro?'<p class="lead">'+e(theme.intro)+'</p>':'')+(blocks.join('')||'<p class="muted">此主题暂时没有公开的子版块。</p>')+'</article>';
}

export function sectionPage(section,data,requested,head,card,preview,slot){
  const parent=data.themes.find(t=>t.id===section.themeId);
  const pages=Math.max(1,Math.ceil(section.photos.length/pageSize));
  const page=Math.max(1,Math.min(pages,Math.trunc(Number(requested))||1));
  const photos=new Map(data.photos.map(p=>[p.id,p]));
  const items=section.photos.slice((page-1)*pageSize,page*pageSize);
  const link=n=>catalogLink('series',section.id,n,preview);
  const pager=pages>1?'<nav class="section-pager" aria-label="作品列表分页">'+
    (page>1?'<a rel="prev" href="'+link(page-1)+'">← 上一页</a>':'<span></span>')+
    '<span aria-current="page">第 '+page+' / '+pages+' 页</span>'+
    (page<pages?'<a rel="next" href="'+link(page+1)+'">下一页 →</a>':'<span></span>')+'</nav>':'';
  return '<section class="inner section-page"><a class="back" href="'+(parent?catalogLink('theme',parent.id,1,preview):'#/works')+'">← '+e(parent?.title||'全部作品')+'</a>'+
    head(section.title,'Collection')+(section.intro?'<p class="lead">'+e(section.intro)+'</p>':'')+'<p class="muted">共 '+section.photos.length+' 幅作品</p>'+
    '<div class="workgrid">'+(items.map(id=>card(photos.get(id),section.id)).join('')||'<p>暂未选入作品。</p>')+'</div>'+pager+slot+'</section>';
}
