import {esc,icon} from './shared.js';

export function mountSeriesFilter(host,collections,active,onChange){
  const all={id:'all',title:'全部'};
  const items=[all,...collections];
  const current=collections.find(row=>row.id===active);
  const button=row=>`<button type="button" data-filter="${esc(row.id)}" aria-pressed="${active===row.id}">${esc(row.title)}</button>`;
  host.innerHTML=`<div class="series-tabs" role="group" aria-label="按系列筛选">${items.map(button).join('')}</div>
    <div class="series-compact"><button type="button" data-all aria-pressed="${!current}">全部</button>
    <button type="button" data-open-series aria-haspopup="dialog"><span>${esc(current?.title||'选择系列')}</span>${icon('right',16)}</button></div>`;
  const trigger=host.querySelector('[data-open-series]');
  function choose(id,selector){
    onChange(id);
    document.querySelector('.series-filter '+selector)?.focus({preventScroll:true});
  }
  host.querySelector('.series-tabs').onclick=event=>{
    const choice=event.target.closest('[data-filter]');
    if(choice)choose(choice.dataset.filter,'[data-filter][aria-pressed="true"]');
  };
  host.querySelector('[data-all]').onclick=()=>choose('all','[data-all]');
  trigger.onclick=()=>{
    const sheet=document.createElement('dialog');
    sheet.className='series-sheet';sheet.setAttribute('aria-labelledby','series-sheet-title');
    sheet.innerHTML=`<div class="series-sheet-body"><header><h2 id="series-sheet-title">选择系列</h2><button type="button" data-close aria-label="关闭系列选择">关闭</button></header>
      <input type="search" aria-label="搜索系列" placeholder="搜索系列" autocomplete="off">
      <small role="status"></small><div class="series-results" role="group" aria-label="摄影系列"></div></div>`;
    host.append(sheet);
    const search=sheet.querySelector('input'),results=sheet.querySelector('.series-results');
    function showResults(){
      const query=search.value.trim().toLocaleLowerCase();
      const rows=collections.filter(row=>row.title.toLocaleLowerCase().includes(query));
      sheet.querySelector('[role="status"]').textContent=rows.length?'共 '+rows.length+' 个系列':'没有匹配的系列';
      results.innerHTML=rows.map(row=>`<button type="button" data-series-id="${esc(row.id)}" aria-pressed="${row.id===active}"><span>${esc(row.title)}</span><small>${row.photos.length} 幅</small></button>`).join('');
      results.scrollTop=0;
    }
    search.oninput=showResults;showResults();
    sheet.querySelector('[data-close]').onclick=()=>sheet.close();
    sheet.onclick=event=>{if(event.target===sheet)sheet.close()};
    results.onclick=event=>{
      const choice=event.target.closest('[data-series-id]');
      if(choice){sheet.close();choose(choice.dataset.seriesId,'[data-open-series]')}
    };
    sheet.addEventListener('close',()=>{sheet.remove();if(trigger.isConnected)trigger.focus({preventScroll:true})},{once:true});
    sheet.showModal();
    sheet.querySelector('[data-close]').focus({preventScroll:true});
  };
}
