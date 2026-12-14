import {api,esc as e,media,icon} from './shared.js';

export function sectionsFor(entries,themeId){
  const order=entries.find(r=>r.kind==='layout')?.draft.collections||[];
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
  const section=(id,label,count)=>`<button type="button" data-section-id="${e(id)}" aria-pressed="${current?.id===id}">${e(label)}${count==null?'':`<small data-count>${count} 幅</small>`}</button>`;
  const markup=`<div class="theme-manager">
    <header><h2>首页主题</h2><button type="button" id="new-theme">＋ 新增主题</button></header>
    <nav class="theme-tiles" aria-label="主题">${themes.map(t=>tile(t.id,t.draft.title)).join('')}${counts.has('')?tile('','待归类'):''}</nav>
    <header><h2>${e(theme?.draft.title||'待归类')}</h2><div>${editLink}${theme?'<button type="button" id="new-collection">＋ 新增子版块</button>':''}</div></header>
    <nav class="section-tabs" aria-label="子版块">
      ${theme?section(theme.id,'主题名称与简介'):''}${children.map(c=>section(c.id,c.draft.title,c.draft.photos.length)).join('')}
    </nav>
    ${theme&&!children.length?'<p class="note">还没有子版块。新增后即可上传照片或从作品库选片。</p>':''}
  </div>`;
  return {current,markup};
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
