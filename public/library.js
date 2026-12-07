import {esc, media} from './shared.js';

const pageSize = 12;
const filters = {query: '', state: '', collection: '', page: 0};
const stateLabels = {draft: '未公开', changed: '有未发布修改', published: '已发布'};

function publicationState(entry) {
  if (!entry.live) return 'draft';
  return Object.keys(entry.draft).some(key => entry.draft[key] !== entry.live[key])
    ? 'changed' : 'published';
}

export function collectionLabels(entries){
  const titles=new Map();
  for(const {draft} of entries)titles.set(draft.title,(titles.get(draft.title)||0)+1);
  return new Map(entries.map(({id,draft},index)=>[id,titles.get(draft.title)>1
    ? draft.title+' · '+draft.photos.length+' 幅 · 系列 '+String(index+1).padStart(2,'0') : draft.title]));
}

export function photoStateLabel(entry) {
  return stateLabels[publicationState(entry)];
}

export function revealPhoto(photos,id){
  const index=photos.findIndex(photo=>photo.id===id);
  Object.assign(filters,{query:'',state:'',collection:'',page:Math.max(0,Math.floor(index/pageSize))});
}

export function photoLibraryMarkup() {
  return `<section class="library" aria-label="作品筛选">
    <div class="library-filters">
      <label>查找作品<input id="library-search" type="search" placeholder="作品标题或地点"></label>
      <label>发布状态<select id="library-state"><option value="">全部状态</option>${Object.entries(stateLabels).map(([value, label]) => '<option value="'+value+'">'+label+'</option>').join('')}</select></label>
      <label>所属子版块<select id="library-series"></select></label>
    </div>
    <div class="library-summary"><span id="library-count" role="status"></span><button type="button" id="clear-filters">清除筛选</button></div>
    <div class="library-grid" id="library-grid"></div>
    <nav class="library-pages" aria-label="作品库分页" id="library-pages"></nav>
  </section>`;
}

export function mountPhotoLibrary(host, photos, collections, activeId, onSelect, sectionPath) {
  const search = host.querySelector('#library-search');
  const state = host.querySelector('#library-state');
  const series = host.querySelector('#library-series');
  const grid = host.querySelector('#library-grid');
  const pager = host.querySelector('#library-pages');
  const collectionPhotos = new Map(collections.map(c => [c.id, new Set(c.draft.photos)]));
  const assigned = new Set(collections.flatMap(c => c.draft.photos));
  const labels=collectionLabels(collections);
  series.innerHTML = '<option value="">全部子版块</option><option value="none">未编入子版块</option>' +
    collections.map(c => '<option value="'+esc(c.id)+'">'+esc(sectionPath?sectionPath(c):labels.get(c.id))+'</option>').join('');
  search.value = filters.query;
  state.value = filters.state;
  series.value = filters.collection;

  function draw() {
    const term = filters.query.trim().toLocaleLowerCase();
    const matches = photos.filter(entry => {
      const p = entry.draft;
      if (filters.state && publicationState(entry) !== filters.state) return false;
      if (filters.collection === 'none' && assigned.has(entry.id)) return false;
      if (collectionPhotos.has(filters.collection) && !collectionPhotos.get(filters.collection).has(entry.id)) return false;
      return !term || [p.title,p.location].some(value => (value || '').toLocaleLowerCase().includes(term));
    });
    const pages = Math.ceil(matches.length / pageSize);
    filters.page = Math.max(0,Math.min(filters.page,pages-1));
    const slice = matches.slice(filters.page*pageSize,(filters.page+1)*pageSize);
    const editor=host.querySelector('#edit');
    if(editor)editor.hidden=!matches.some(entry=>entry.id===activeId);
    host.querySelector('#library-count').textContent = matches.length+' 幅作品';
    grid.innerHTML = slice.map(entry => {
      const p=entry.draft;
      return `<button type="button" class="library-card" data-photo="${esc(entry.id)}" data-publication="${publicationState(entry)}" aria-pressed="${entry.id===activeId}">
        <img src="${media(entry.id)}" alt="" decoding="async" loading="lazy">
        <span>${esc(p.title)}</span><small>${photoStateLabel(entry)}</small></button>`;
    }).join('') || '<p class="note">没有匹配的作品。</p>';
    pager.innerHTML = pages < 2 ? '' : '<button type="button" data-step="-1" '+(!filters.page?'disabled':'')+'>上一页</button><span>'+(filters.page+1)+' / '+pages+'</span><button type="button" data-step="1" '+(filters.page+1===pages?'disabled':'')+'>下一页</button>';
  }
  function filter() {
    Object.assign(filters,{query:search.value,state:state.value,collection:series.value,page:0});
    draw();
  }
  search.oninput = state.onchange = series.onchange = filter;
  host.querySelector('#clear-filters').onclick = () => {search.value=state.value=series.value='';state.dispatchEvent(new Event('change'));series.dispatchEvent(new Event('change'))};
  grid.onclick = ev => {
    const button=ev.target.closest('[data-photo]');
    if(!button||onSelect(button.dataset.photo)===false)return;
    grid.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
    activeId=button.dataset.photo;button.setAttribute('aria-pressed','true');
  };
  pager.onclick = ev => {const button=ev.target.closest('[data-step]');if(button){filters.page+=Number(button.dataset.step);draw()}};
  draw();
}

export function photoReferences(photoId, collections, label=c=>c.draft.title) {
  const names = collections.filter(c => c.draft.photos.includes(photoId)).map(label);
  return names.length ? names.join('、') : '尚未编入子版块';
}
