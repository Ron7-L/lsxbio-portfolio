import {api,esc as e,media,icon} from './shared.js';
import {sectionSequence,sectionPlan} from './section-order.js';
import {sectionDirectory,sectionChoiceContent,sectionLabel} from './library.js';

export function sectionsFor(entries,themeId){
  const order=sectionSequence(entries.find(r=>r.kind==='layout')?.draft);
  const rank=new Map(order.map((id,i)=>[id,i]));
  return entries.filter(r=>r.kind==='collection'&&(r.draft.themeId||'')===themeId)
    .sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity));
}

export function homeCard(folio,themeId){
  for(const group of ['plates','details']){
    if(folio.removedModules?.includes(group))continue;
    const card=folio[group].find(c=>c.target===themeId);
    if(card)return {card,group,visible:card.visible&&!folio.hiddenModules?.includes(group)};
  }
}

export function themeManager({entries,themes,active,selected}){
  const f=entries.find(r=>r.id==='folio').draft;
  const theme=themes.find(t=>t.id===active);
  const children=sectionsFor(entries,active);
  const current=children.find(c=>c.id===selected)||(theme&&selected===theme.id?theme:children[0])||theme;
  const counts=new Map();
  for(const c of entries)if(c.kind==='collection'){
    const id=c.draft.themeId||'';
    counts.set(id,(counts.get(id)||0)+1);
  }
  const tile=(id,title)=>{
    const link=homeCard(f,id),photo=link?.card.image;
    const src=photo&&(entries.some(p=>p.kind==='photo'&&p.id===photo)?media(photo):'/folio/'+encodeURIComponent(photo)+'.jpg');
    const status=!id?'':!link?' · 未设入口':!link.visible?' · 隐藏':'';
    return `<button type="button" data-theme-id="${e(id)}" aria-pressed="${active===id}" title="${e(title)}">
      ${src?`<img alt="" src="${e(src)}" loading="lazy">`:`<span class="no-image">${icon('mount')}</span>`}
      <span><strong>${e(title)}</strong><small>${counts.get(id)||0} 个子版块${status}</small></span></button>`;
  };
  const editLink=theme&&homeCard(f,theme.id)?`<button type="button" id="back-card">编辑首页卡片 ${icon('right',13)}</button>`:'';
  const editTheme=theme?`<button type="button" class="edit-theme" data-section-id="${e(theme.id)}" aria-pressed="${current===theme}"><svg width="14" height="14" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="m4 16 13-13 4 4-13 13-5 1zM14 6l4 4"/></svg>编辑主题</button>`:'';
  const hidden=new Set(sectionPlan(entries.find(r=>r.kind==='layout')?.draft,children).hidden);
  const sortable=children.length>1;
  const grip=sortable?'<span class="section-grip" aria-hidden="true"></span>':'';
  const directory=sectionDirectory(entries);
  const section=child=>{
    const choice=directory.get(child.id);
    const name=child.draft.title;
    const content=choice.detail?sectionChoiceContent({...choice,name},true):
      `<span>${e(name)}</span><small data-count>${child.draft.photos.length} 幅</small>`;
    return `<button type="button" data-section-id="${e(child.id)}" aria-pressed="${current===child}"
      ${sortable?`draggable="true" data-drag="section" data-drop="section" data-key="${e(child.id)}" title="拖动调整顺序 · ${e(sectionLabel(choice,name))}"`:''}>
      ${grip}${content}<small data-hidden ${hidden.has(child.id)?'':'hidden'}>已隐藏</small>${child.live?'':'<small>草稿</small>'}</button>`;
  };
  const arrows=sortable&&current?.kind==='collection'?`<div class="section-arrows" role="group" aria-label="调整子版块顺序">
    <button type="button" data-step="-1" aria-label="前移当前子版块" title="前移当前子版块">${icon('left',16)}</button>
    <button type="button" data-step="1" aria-label="后移当前子版块" title="后移当前子版块">${icon('right',16)}</button>
  </div>`:'';
  const markup=`<div class="theme-manager">
    <header><h2>首页主题</h2><button type="button" id="new-theme">＋ 新增主题</button></header>
    <nav class="theme-tiles" aria-label="主题">${themes.map(t=>tile(t.id,t.draft.title)).join('')}${counts.has('')?tile('','待归类'):''}</nav>
    <header><div><h2>${e(theme?.draft.title||'待归类')}</h2>${editTheme}</div><div>${editLink}${theme?'<button type="button" id="new-collection">＋ 新增子版块</button>':''}</div></header>
    ${children.length?`<div class="section-strip"><nav class="section-tabs" aria-label="子版块">${children.map(section).join('')}</nav>${arrows}</div>
    <div class="arrangement" hidden>
      <span role="status"></span>
      <div><button type="button" data-arrange="undo">撤销</button>
        <button type="button" data-arrange="draft">保存排列草稿</button>
        <button type="button" data-arrange="publish">提交排列到预览</button></div>
    </div>`:''}
    ${theme&&!children.length?'<p class="note">还没有子版块。新增后即可上传照片或从作品库选片。</p>':''}
  </div>`;
  return {current,markup};
}

export function sectionFields(draft){
  return `<div class="section-info">
    <label>子版块名称<input name="title" maxlength="100" required value="${e(draft.title)}"></label>
    <label>简介（选填）<textarea name="intro" maxlength="1500" rows="1" placeholder="写一段展示在作品上方的介绍">${e(draft.intro)}</textarea></label>
    <input type="hidden" name="themeId" value="${e(draft.themeId||'')}">
  </div>
  <div class="move-notice" hidden><span role="status"></span><button type="button" id="undo-move">撤销</button></div>
  <div class="section-tools">
    <div class="section-source">
      <div class="segmented" aria-label="子版块作品">
        <button type="button" id="arrange-section" aria-pressed="true">已选作品 <span></span></button>
        <button type="button" id="pick-series" aria-pressed="false">从作品库选片</button>
      </div>
      <button type="button" id="upload-section" aria-label="上传到此子版块">＋ 上传</button>
    </div>
    <div class="section-more">
      <button type="button" id="more-section" aria-label="子版块更多操作" aria-expanded="false" aria-controls="section-options" title="更多操作"><svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>
      <div id="section-options" hidden>
        <button type="button" id="view-library">在作品库查看</button>
        <button type="button" id="section-visibility">隐藏子版块</button>
        <button type="button" id="move-section">移动到其他主题</button>
      </div>
    </div>
  </div>`;
}

export function mountSectionTools(form,themes){
  const find=selector=>form.querySelector(selector);
  const actions=find('.actions'),more=find('.section-more'),trigger=find('#more-section'),options=find('#section-options');
  const move=find('#move-section');
  move.before(find('.draft-link'));
  const withdraw=find('#hide');
  const detail=document.createElement('small');
  detail.textContent='立即撤下预览版本，仅保留草稿';
  withdraw.append(detail);
  options.append(withdraw);
  const remove=document.createElement('button');
  remove.type='button';remove.id='delete-section';
  remove.textContent='删除子版块';
  remove.setAttribute('aria-haspopup','dialog');
  options.append(remove);
  actions.append(more);find('.section-tools').append(actions);
  function toggle(open){
    options.hidden=!open;
    trigger.setAttribute('aria-expanded',String(open));
    if(!open)return;
    const box=trigger.getBoundingClientRect();
    const below=window.innerHeight-box.bottom-14,above=box.top-85;
    const upward=below<options.scrollHeight+2&&above>below;
    options.classList.toggle('opens-up',upward);
    options.style.maxHeight=Math.max(48,upward?above:below)+'px';
  }
  trigger.onclick=()=>{trigger.focus({preventScroll:true});toggle(options.hidden)};
  more.onfocusout=ev=>{if(!more.contains(ev.relatedTarget))toggle(false)};
  more.onkeydown=ev=>{if(ev.key==='Escape'){toggle(false);trigger.focus()}};
  options.addEventListener('pointerdown',ev=>ev.target.closest('button,a')?.focus({preventScroll:true}));
  options.addEventListener('click',()=>toggle(false));

  const input=form.elements.namedItem('themeId'),original=input.value;
  const notice=find('.move-notice');
  function choose(id){
    input.value=id;
    notice.hidden=id===original;
    const destination=themes.find(t=>t.id===id)?.draft.title||'待归类';
    notice.querySelector('span').textContent=notice.hidden?'':'保存后将整个子版块移至「'+destination+'」。';
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  find('#undo-move').onclick=()=>choose(original);
  move.onclick=()=>{
    toggle(false);trigger.focus({preventScroll:true});
    const dialog=document.createElement('dialog');
    dialog.className='name-dialog move-dialog';
    dialog.setAttribute('aria-labelledby','move-heading');
    const destinations=[...themes.map(t=>({id:t.id,title:t.draft.title})),{id:'',title:'待归类'}];
    const current=destinations.find(t=>t.id===input.value)?.title||'待归类';
    dialog.innerHTML=`<form>
      <header><h2 id="move-heading">移动到其他主题</h2><button type="button" aria-label="关闭">${icon('close',16)}</button></header>
      <p class="note">「${e(form.elements.namedItem('title').value)}」当前在「${e(current)}」下。作品和顺序会一起保留。</p>
      <div class="move-targets" role="group" aria-label="新主题">
        ${destinations.filter(t=>t.id!==input.value).map(t=>`<label><input type="radio" name="targetTheme" value="${e(t.id)}" required><span>${e(t.title)}</span></label>`).join('')}
      </div>
      <div class="actions"><button type="button">取消</button><button type="submit" class="solid" disabled>选择此主题</button></div>
    </form>`;
    for(const b of dialog.querySelectorAll('button[type=button]'))b.onclick=()=>dialog.close();
    dialog.onchange=()=>{dialog.querySelector('[type=submit]').disabled=false};
    dialog.querySelector('form').onsubmit=ev=>{
      ev.preventDefault();
      const selected=dialog.querySelector('input:checked');
      if(!selected)return;
      choose(selected.value);dialog.close();
      if(!notice.hidden)notice.scrollIntoView({block:'nearest'});
    };
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);dialog.showModal();
  };
  if(CSS.supports('field-sizing','content'))return;
  const intro=form.elements.namedItem('intro');
  const resize=()=>{
    intro.style.height='auto';
    intro.style.height=(intro.scrollHeight+2)+'px';
  };
  intro.addEventListener('input',resize);resize();
  let width=intro.clientWidth;
  const observer=new ResizeObserver(()=>{
    if(!intro.isConnected)return observer.disconnect();
    if(width!==intro.clientWidth){width=intro.clientWidth;resize()}
  });
  observer.observe(intro);
}

export function requestSectionName(themeTitle){
  const dialog=document.createElement('dialog');
  dialog.className='name-dialog';
  dialog.setAttribute('aria-labelledby','create-section-title');
  dialog.innerHTML=`<form>
    <header><h2 id="create-section-title">新增子版块</h2></header>
    <p class="note">创建在「${e(themeTitle)}」下，先保存为草稿。</p>
    <label>子版块名称<input name="title" required maxlength="100" autocomplete="off" autofocus></label>
    <div class="actions"><button type="button">取消</button><button type="submit" class="solid" disabled>创建子版块</button></div>
  </form>`;
  document.body.append(dialog);
  const input=dialog.querySelector('input'),submit=dialog.querySelector('[type=submit]');
  input.oninput=()=>{submit.disabled=!input.value.trim()};
  dialog.querySelector('[type=button]').onclick=()=>dialog.close();
  dialog.querySelector('form').onsubmit=ev=>{
    ev.preventDefault();
    if(input.value.trim())dialog.close('create');
  };
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='create'?input.value.trim():'')};
    dialog.showModal();
  });
}

export function confirmSectionRemoval(section,choice){
  const dialog=document.createElement('dialog');
  dialog.className='name-dialog photo-confirm';
  dialog.setAttribute('aria-labelledby','remove-section-title');
  dialog.setAttribute('aria-describedby','remove-section-info');
  const count=new Set([...section.draft.photos,...(section.live?.photos||[])]).size;
  const liveName=section.live&&section.live.title!==section.draft.title?'预览名称为「'+e(section.live.title)+'」。':'';
  dialog.innerHTML=`<header><h2 id="remove-section-title">删除子版块？</h2><small>第 1 步，共 2 步</small></header>
    <div class="photo-target">${sectionChoiceContent(choice)}</div>
    <div id="remove-section-info"><p>${liveName}删除后无法恢复这个子版块的名称、简介、轮播配文和选片顺序。</p>
    <p>${count?'作品库会保留关联的 '+count+' 幅作品。作品留言也会保留。':'所属主题和作品库不受影响。'}${section.live?'主站将在下次发布后更新。':''}</p></div>
    <footer><button type="button" autofocus>取消</button><button type="button" class="delete-control">继续删除</button></footer>`;
  document.body.append(dialog);
  const [cancel,confirm]=dialog.querySelectorAll('button');
  cancel.onclick=()=>dialog.close();
  confirm.onclick=()=>{
    dialog.querySelector('h2').textContent='确认删除子版块？';
    dialog.querySelector('small').textContent='第 2 步，共 2 步';
    const detail=dialog.querySelector('#remove-section-info');
    detail.innerHTML='<label><input type="checkbox">我已核对名称，确认只删除子版块，保留照片</label>';
    const check=detail.querySelector('input');
    confirm.disabled=true;
    confirm.textContent='确认删除子版块';
    check.onchange=()=>{confirm.disabled=!check.checked};
    confirm.onclick=()=>{if(check.checked)dialog.close('delete')};
    check.focus();
  };
  return new Promise(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='delete')};
    dialog.showModal();
  });
}

export function linkedNames(entries,themeId){
  const theme=entries.find(r=>r.id===themeId&&r.kind==='theme');
  if(!theme)return '';
  const children=sectionsFor(entries,theme.id);
  function item(r,label){
    const draft=r.draft.title!==r.live?.title;
    const name=e(r.draft.title);
    return `<div class="linked-row">
      <button type="button" data-op="manage-theme" data-entry="${e(r.id)}" aria-label="管理${label}「${name}」">
        <small>${label}${r.kind==='collection'?' · '+r.draft.photos.length+' 幅':''}${draft?' · 草稿':''}</small>
        <strong>${name}</strong>${icon('right',13)}</button>
      <button type="button" data-op="rename-entry" data-entry="${e(r.id)}" aria-label="修改${label}「${name}」名称">改名</button>
    </div>`;
  }
  return `<div class="linked-names">${item(theme,'首页主题')}<div class="linked-children">
    ${children.map(r=>item(r,'子版块')).join('')||`<button type="button" data-op="manage-theme" data-entry="${e(theme.id)}">管理子版块 ${icon('right',12)}</button>`}
  </div></div>`;
}

// Save just the selected name. The open homepage editor keeps its unsaved work.
export function renameEntry(entry,onSaved){
  const {id,kind,draft,live,rev}=entry;
  const theme=kind==='theme',label=theme?'主题':'子版块';
  const canSubmit=live&&(theme||draft.themeId===live.themeId);
  const dialog=document.createElement('dialog');
  dialog.className='name-dialog';
  dialog.setAttribute('aria-labelledby','rename-heading');
  dialog.innerHTML=`<form><header><h2 id="rename-heading">修改${label}名称</h2><button type="button" aria-label="取消改名">${icon('close',16)}</button></header>
    <p class="note">${theme?'首页卡片与主题页共用此名称。子版块名称保持不变。':'子版块列表、作品库和关联轮播图共用此名称。'}</p>
    <label>${label}名称<input name="title" required maxlength="${theme?32:100}" value="${e(draft.title)}"></label>
    <p class="note">${canSubmit?'预览中显示「'+e(live.title)+'」。这里只提交名称。':'请在「主题与子版块」核对内容后提交到预览。'}</p>
    <p role="alert"></p><div class="actions"><button value="draft" type="submit">保存名称草稿</button>${canSubmit?'<button value="publish" class="solid" type="submit">提交名称到预览</button>':''}</div>
  </form>`;
  const form=dialog.querySelector('form'),input=form.elements.namedItem('title');
  const buttons=[...form.querySelectorAll('button')];
  let busy=false;
  const update=()=>{
    const title=input.value.trim();
    buttons[0].disabled=busy;
    buttons[1].disabled=busy||!title||title===draft.title;
    if(canSubmit)buttons[2].disabled=busy||!title||(title===draft.title&&title===live.title);
    input.readOnly=busy;
  };
  input.oninput=update;
  buttons[0].onclick=()=>dialog.close();
  dialog.oncancel=ev=>{if(busy)ev.preventDefault()};
  dialog.onclose=()=>dialog.remove();
  form.onsubmit=async ev=>{
    ev.preventDefault();
    const stage=ev.submitter?.value||'draft';
    if(busy||!input.value.trim()||ev.submitter?.disabled)return;
    busy=true;update();
    try{
      const result=await api('/api/admin/entries/'+encodeURIComponent(id),'POST',{action:'rename',stage,title:input.value.trim(),rev});
      dialog.close();onSaved(result.entries[0],stage);
    }catch(error){
      form.querySelector('[role=alert]').textContent=error.message;busy=false;update();
    }
  };
  document.body.append(dialog);update();dialog.showModal();input.select();
}
