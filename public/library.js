import {esc, media, icon} from './shared.js';
import {sectionChoices,sectionDirectory} from './section-order.js';
export {sectionChoices,sectionDirectory};
import {heroSelection} from './carousel.js';

const pageSize = 12;
const filters = {query: '', state: '', collection: '', page: 0, batch:false};
let lastUpload=new Map();
const stateLabels = {draft:'仅草稿',queued:'待发布',changed:'草稿有修改',preview:'已提交预览',update:'主站待更新',
  unconfirmed:'主站待核验',published:'主站已上线',withdraw:'主站待下架'};

function publicationState(entry) {
  if(entry.siteStatus==='unconfirmed')return 'unconfirmed';
  if(!entry.live)return entry.inRelease?'queued':entry.siteStatus==='withdraw'?'withdraw':'draft';
  if (Object.keys({...entry.live,...entry.draft}).some(key=>entry.draft[key]!==entry.live[key]))return 'changed';
  return ['published','update'].includes(entry.siteStatus)?entry.siteStatus:'preview';
}

export function collectionLabels(entries){
  return new Map(sectionChoices(entries).map(c=>[c.id,sectionLabel(c)]));
}

export const sectionLabel=(choice,name=choice.name)=>choice.detail?name+' · '+choice.detail:name;

export function sectionOption(choice){
  const data=choice.detail?' data-name="'+esc(choice.name)+'" data-detail="'+esc(choice.detail)+'" data-thumb="'+esc(choice.thumb)+'"':'';
  return '<option value="'+esc(choice.id)+'"'+data+(choice.selected?' selected':'')+'>'+esc(sectionLabel(choice))+'</option>';
}

export function sectionChoiceContent({name,detail,thumb,number,count},editableCount=false){
  if(!detail)return '<span>'+esc(name)+'</span>';
  const image=thumb?'<img loading="lazy" draggable="false" alt="" src="'+esc(media(thumb))+'">':icon('mount',18);
  const meta=editableCount?esc(number)+' · <span data-count>'+esc(count)+' 幅</span>':esc(detail);
  return '<span class="section-cover" aria-hidden="true">'+image+'</span><span class="section-choice">'+esc(name)+'<small>'+meta+'</small></span>';
}

export function photoStateLabel(entry) {
  const state=publicationState(entry);
  return stateLabels[state]+(entry.inRelease&&state!=='queued'?' · 位置待发布':'');
}

// A homepage placement can coexist with a section. It never reserves the
// photo for that section or implies that it is in the publication queue.
export function homePlacements(folio,entries,slides){
  const positions=new Map();
  if(!folio)return positions;
  const excluded=new Set([...(folio.removedModules||[]),...(folio.hiddenModules||[])]);
  function add(id,key,title,hidden=false){
    if(!id)return;
    if(!positions.has(id))positions.set(id,[]);
    positions.get(id).push(title+(hidden||excluded.has(key)?' · 隐藏':''));
  }
  for(const slide of slides||heroSelection(folio).map(id=>({id}))){
    add(slide.id,'hero',slide.automatic?'首页轮播 · 子版块封面':'首页轮播');
  }
  for(const m of folio.modules||[])for(const id of m.photos)add(id,m.id,'首页 › '+m.title);
  for(const key of ['plates','details'])for(const card of folio[key]||[]){
    const title=entries.find(r=>r.id===card.target)?.draft?.title||card.title;
    add(card.image,key,'首页卡片 › '+title,!card.visible);
  }
  return positions;
}

export function photoNotice(entry){
  if(entry.siteStatus==='unconfirmed')return (entry.live?'主站状态尚未确认。':'已从预览移除，主站可能仍可见。')+'请打开「发布到主站」查看核验进度。';
  if(entry.inRelease)return entry.live?'新位置已加入发布清单。发布时使用已提交到预览的照片资料。':'已加入发布清单。确认发布时会一起提交这张照片的已保存资料。';
  if(!entry.live&&entry.siteStatus==='withdraw')return '已从预览移除。再次发布到主站后，访客才看不到这张照片。';
  return '';
}

// The uploader initially uses the filename for both the title and alt text.
export function photoFieldsValue(fields,original){
  const custom=fields.alt.trim();
  const unchangedEmpty=!original.alt&&fields.title.trim()===original.title;
  return {...fields,alt:custom||(unchangedEmpty?'':fields.title.trim().slice(0,120))};
}

export function rememberUpload(ids,view=false){
  if(!ids.length)return;
  lastUpload=new Map(ids.map((id,index)=>[id,index]));
  if(view)Object.assign(filters,{query:'',state:'',collection:'',page:0,batch:true});
  else filters.batch=false;
}

export function filterLibraryBySection(id){
  Object.assign(filters,{query:'',state:'',collection:id,page:0,batch:false});
}

// Reserve photos in other drafts and in other submitted sections, just like the server.
export function sectionLibraryRows(entries,sectionId,selected,additions=new Set()){
  const reserved=new Map(),included=new Set(selected);
  const directory=sectionDirectory(entries);
  for(const row of entries){
    if(row.kind!=='collection'||row.id===sectionId)continue;
    for(const key of ['draft','live']){
      const owner=row[key];
      const choice=directory.get(row.id);
      const label=owner&&sectionLabel(choice,choice.detail?(key==='live'?choice.submittedName:choice.name):owner.title);
      for(const id of owner?.photos||[])if(!reserved.has(id))reserved.set(id,label);
    }
  }
  const buckets=[[],[],[]];
  for(let i=entries.length-1;i>=0;i--){
    const row=entries[i];
    if(row.kind!=='photo'||row.draft.demo!==false)continue;
    const owner=reserved.get(row.id),here=included.has(row.id);
    // Newly picked images stay in place until the editor is saved.
    buckets[owner?2:here&&!additions.has(row.id)?1:0].push({row,owner,here});
  }
  return buckets.flat();
}

export function mountSectionLibrary(host,entries,sectionId,getOrder,toggle){
  let page=0;
  const additions=new Set();
  const search=host.querySelector('input');
  const grid=host.querySelector('.library-grid');
  const pager=host.querySelector('.library-pages');
  function refresh(){
    const query=search.value.trim().toLocaleLowerCase();
    const rows=sectionLibraryRows(entries,sectionId,getOrder(),additions);
    const matches=rows.filter(({row})=>[row.draft.title,row.draft.location].some(s=>s?.toLocaleLowerCase().includes(query)));
    const pages=Math.ceil(matches.length/pageSize);
    page=Math.min(page,Math.max(0,pages-1));
    const available=rows.filter(r=>!r.owner&&!r.here).length;
    host.querySelector('[role=status]').textContent=available?'可加入 '+available+' 幅':'暂无可加入的照片，可直接上传到此子版块。';
    grid.innerHTML=matches.slice(page*pageSize,(page+1)*pageSize).map(({row,owner,here})=>{
      const pending=additions.has(row.id)&&here;
      const label=owner?'已归入「'+owner+'」':pending?'已选 · 取消':here?'已在本版块':'＋ 加入';
      return `<button type="button" class="library-card" data-choose-photo="${esc(row.id)}" aria-pressed="${here}" ${owner||here&&!pending?'disabled':''}>
        <img src="${media(row.id)}" alt="" loading="lazy" decoding="async"><span>${esc(row.draft.title)}</span><small>${esc(label)}</small></button>`;
    }).join('')||'<p class="note">没有匹配的作品。</p>';
    pager.innerHTML=pages<2?'':`<button type="button" data-step="-1" ${page?'':'disabled'}>上一页</button><span>${page+1} / ${pages}</span><button type="button" data-step="1" ${page+1===pages?'disabled':''}>下一页</button>`;
  }
  grid.onclick=ev=>{
    const b=ev.target.closest('[data-choose-photo]');
    if(!b||b.disabled)return;
    const id=b.dataset.choosePhoto;
    const adding=!getOrder().includes(id);
    if(!adding&&!additions.has(id))return;
    if(adding)additions.add(id);else additions.delete(id);
    toggle(id,adding);refresh();
    grid.querySelector('[data-choose-photo="'+id+'"]')?.focus({preventScroll:true});
  };
  pager.onclick=ev=>{const b=ev.target.closest('[data-step]');if(b){page+=Number(b.dataset.step);refresh()}};
  search.oninput=()=>{page=0;refresh()};
  search.onkeydown=ev=>{if(ev.key==='Enter')ev.preventDefault()};
  refresh();
  return refresh;
}

export function photoLibraryMarkup() {
  return `<section class="library" aria-label="作品筛选">
    <div class="library-filters">
      <label>查找作品<input id="library-search" type="search" placeholder="作品标题或地点"></label>
      <label>发布状态<select id="library-state"><option value="">全部状态</option>${Object.entries(stateLabels).map(([value, label]) => '<option value="'+value+'">'+label+'</option>').join('')}</select></label>
      <label>所属子版块<select id="library-series"></select></label>
    </div>
    <div class="library-summary"><span id="library-count" role="status"></span><button type="button" id="last-upload" hidden>本次上传</button><button type="button" id="edit-filtered-section" hidden></button><button type="button" id="clear-filters">清除筛选</button></div>
    <div class="library-outside" hidden><span role="status"></span><button type="button">定位作品</button></div>
    <div class="library-grid" id="library-grid"></div>
    <nav class="library-pages" aria-label="作品库分页" id="library-pages"></nav>
  </section>`;
}

export function mountPhotoLibrary(host, photos, collections, activeId, onSelect, directory, onSection, afterEdit=false, isDirty=()=>false) {
  const search = host.querySelector('#library-search');
  const state = host.querySelector('#library-state');
  const series = host.querySelector('#library-series');
  const editSection = host.querySelector('#edit-filtered-section');
  const grid = host.querySelector('#library-grid');
  const pager = host.querySelector('#library-pages');
  const batch=host.querySelector('#last-upload');
  const outside=host.querySelector('.library-outside');
  batch.hidden=!photos.some(row=>lastUpload.has(row.id));
  if(batch.hidden)filters.batch=false;
  const collectionPhotos = new Map(collections.map(c => [c.id, new Set(c.draft.photos)]));
  const assigned = new Set(collections.flatMap(c => c.draft.photos));
  if(filters.collection!=='none'&&!collectionPhotos.has(filters.collection))filters.collection='';
  series.innerHTML = '<option value="">全部子版块</option><option value="none">未编入子版块</option>' +
    [...directory.values()].map(sectionOption).join('');
  search.value = filters.query;
  state.value = filters.state;
  series.value = filters.collection;

  function draw() {
    const term = filters.query.trim().toLocaleLowerCase();
    batch.setAttribute('aria-pressed',String(filters.batch));
    const matches = photos.filter(entry => {
      const p = entry.draft;
      if(filters.batch&&!lastUpload.has(entry.id))return false;
      if(filters.state==='queued'&&!entry.inRelease)return false;
      if(filters.state&&filters.state!=='queued'&&publicationState(entry)!==filters.state)return false;
      if (filters.collection === 'none' && assigned.has(entry.id)) return false;
      if (collectionPhotos.has(filters.collection) && !collectionPhotos.get(filters.collection).has(entry.id)) return false;
      return !term || [p.title,p.location].some(value => (value || '').toLocaleLowerCase().includes(term));
    });
    if(filters.batch)matches.sort((a,b)=>lastUpload.get(a.id)-lastUpload.get(b.id));
    const pages = Math.ceil(matches.length / pageSize);
    filters.page = Math.max(0,Math.min(filters.page,pages-1));
    const slice = matches.slice(filters.page*pageSize,(filters.page+1)*pageSize);
    const editor=host.querySelector('#edit');
    // Keep unsaved fields in the DOM, but never expose actions for a hidden card.
    if(editor){
      editor.hidden=!slice.some(entry=>entry.id===activeId);
      const current=photos.find(entry=>entry.id===activeId);
      const dirty=isDirty();
      outside.hidden=!editor.hidden||!current||(!afterEdit&&!dirty);
      if(!outside.hidden){
        outside.querySelector('span').textContent='「'+current.draft.title+'」'+(dirty?'还有未保存的修改。':'现在是「'+photoStateLabel(current)+'」，不在当前结果中。');
        outside.querySelector('button').textContent=dirty?'返回编辑':'定位作品';
      }
      const notice=editor.querySelector('.photo-notice');
      if(notice&&current){
        notice.textContent=photoNotice(current);
        notice.hidden=!notice.textContent;
      }
    }
    host.querySelector('#library-count').textContent = matches.length+' 幅作品';
    const section=collections.find(c=>c.id===filters.collection);
    editSection.hidden=!section||!onSection;
    if(!editSection.hidden){
      editSection.textContent='管理「'+sectionLabel(directory.get(section.id),section.draft.title)+'」';
      editSection.onclick=()=>onSection(section);
    }
    grid.innerHTML = slice.map(entry => {
      const p=entry.draft;
      return `<div class="library-item"><button type="button" class="library-card" data-photo="${esc(entry.id)}" data-publication="${publicationState(entry)}" aria-pressed="${entry.id===activeId}">
        <img src="${media(entry.id)}" alt="" decoding="async" loading="lazy">
        <span>${esc(p.title)}</span><small>${photoStateLabel(entry)}</small></button>
        <button type="button" class="library-delete" data-delete-photo="${esc(entry.id)}" title="删除图片" aria-label="删除图片「${esc(p.title)}」" aria-haspopup="dialog">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7"/></svg>
        </button></div>`;
    }).join('') || '<p class="note">没有匹配的作品。</p>';
    pager.innerHTML = pages < 2 ? '' : '<button type="button" data-step="-1" '+(!filters.page?'disabled':'')+'>上一页</button><span>'+(filters.page+1)+' / '+pages+'</span><button type="button" data-step="1" '+(filters.page+1===pages?'disabled':'')+'>下一页</button>';
  }
  function filter() {
    Object.assign(filters,{query:search.value,state:state.value,collection:series.value,page:0});
    draw();
  }
  search.oninput = state.onchange = series.onchange = filter;
  function reset(batchOnly){
    filters.batch=batchOnly;
    search.value=state.value=series.value='';
    state.dispatchEvent(new Event('change'));series.dispatchEvent(new Event('change'));
  }
  batch.onclick=()=>reset(!filters.batch);
  outside.querySelector('button').onclick=()=>{
    reset(false);
    filters.page=Math.floor(photos.findIndex(entry=>entry.id===activeId)/pageSize);
    draw();
    const editor=host.querySelector('#edit');
    editor?.scrollIntoView({block:'start'});
    if(isDirty())editor?.querySelector('[name=title]')?.focus({preventScroll:true});
  };
  host.querySelector('#clear-filters').onclick=()=>reset(false);
  grid.onclick = ev => {
    const button=ev.target.closest('[data-photo]');
    if(!button||onSelect(button.dataset.photo)===false)return;
    grid.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
    activeId=button.dataset.photo;button.setAttribute('aria-pressed','true');
    outside.hidden=true;
    const editor=host.querySelector('#edit');
    if(editor)editor.hidden=false;
  };
  pager.onclick = ev => {const button=ev.target.closest('[data-step]');if(button){filters.page+=Number(button.dataset.step);draw()}};
  draw();
}

export function photoReferences(photoId, collections, label=c=>c.draft.title) {
  const names = collections.filter(c => c.draft.photos.includes(photoId)).map(label);
  return names.length ? names.join('、') : '尚未编入子版块';
}

// Deletion also clears references from submitted versions and hidden homepage modules.
export function deletionImpact(id,entries){
  const notes=new Set();
  const directory=sectionDirectory(entries);
  for(const row of entries){
    if(row.kind!=='collection'&&row.kind!=='folio')continue;
    for(const value of [row.draft,row.live]){
      if(!value)continue;
      if(row.kind==='collection'){
        const label=sectionLabel(directory.get(row.id),value.title);
        if(value.photos.includes(id))notes.add('从子版块「'+label+'」移出');
        if(value.cover===id)notes.add('「'+label+'」将改用剩余首张作品作封面，无作品时留空');
        continue;
      }
      if(heroSelection(value).includes(id))notes.add('从首页轮播选片中移出');
      for(const card of [...value.plates,...value.details]){
        if(card.image===id)notes.add('隐藏首页卡片「'+card.title+'」');
      }
      for(const module of value.modules||[]){
        if(module.photos.includes(id))notes.add('从首页模块「'+module.title+'」移出');
      }
    }
  }
  return [...notes];
}

export function confirmPhotoAction(photo,action){
  const deleting=action.kind==='delete';
  const dialog=document.createElement('dialog');
  dialog.className='name-dialog photo-confirm';
  dialog.setAttribute('aria-labelledby','photo-action-title');
  dialog.setAttribute('aria-describedby','photo-action-detail');
  const effects=deleting?deletionImpact(photo.id,action.entries):[];
  const explanation=deleting
    ?'工作室保存的原片、浏览图和相关留言都会永久删除。主站在下次发布后更新。'
    :'只调整「'+action.section+'」的选片，作品库保留原片。'+(action.nextCover||'');
  dialog.innerHTML=`<header><h2 id="photo-action-title">${deleting?'从作品库删除？':'移出当前子版块？'}</h2>
      ${deleting?'<small>第 1 步，共 2 步</small>':''}</header>
    <div class="photo-target"><img alt="" src="${media(photo.id)}"><strong>${esc(photo.draft.title)}</strong></div>
    <div id="photo-action-detail">
      <p>${esc(explanation)}</p>
      ${effects.length?'<ul>'+effects.map(note=>'<li>'+esc(note)+'</li>').join('')+'</ul>':''}
    </div>
    <footer><button type="button" data-cancel autofocus>取消</button>
      <button type="button" data-next class="${deleting?'delete-control':'solid'}">${deleting?'继续删除':'确认移出'}</button></footer>`;
  document.body.append(dialog);
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='confirmed')};
    dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
    const next=dialog.querySelector('[data-next]');
    next.onclick=()=>{
      if(!deleting){dialog.close('confirmed');return}
      dialog.querySelector('h2').textContent='永久删除原片？';
      dialog.querySelector('small').textContent='第 2 步，共 2 步';
      const detail=dialog.querySelector('#photo-action-detail');
      detail.innerHTML='<p>删除后，工作室无法恢复这张照片和相关留言。</p><label><input type="checkbox">我已核对照片，确认删除原片</label>';
      const check=detail.querySelector('input');
      next.textContent='永久删除原片';
      next.disabled=true;
      check.onchange=()=>{next.disabled=!check.checked};
      next.onclick=()=>{if(check.checked)dialog.close('confirmed')};
      check.focus();
    };
    dialog.showModal();
  });
}
