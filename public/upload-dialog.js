import {esc,icon} from './shared.js';
import {uploadPhoto} from './media-picker.js';

const libraryHint='上传后可在「作品库 › 未公开」查看，不会自动发布到主站。';

export function uploadRoute(target,pendingPreview=target?.pendingPreview){
  if(!target)return {path:'作品库 › 未公开',hint:libraryHint};
  if(target.kind==='module')return {
    path:'首页编排 › '+target.name,
    hint:target.hidden?'此模块已隐藏。在「首页编排」中恢复展示并提交到预览，再发布到主站。':'在「首页编排」提交到预览，再发布到主站。'
  };
  if(pendingPreview&&target.submittedName&&target.submittedName!==target.name){
    return {path:target.name,hint:'当前发布清单使用「'+target.submittedName+'」。如需展示新名称，请先在「主题与子版块」提交改名到预览。'};
  }
  return {path:target.name,hint:pendingPreview?'在「发布到主站」中核对新增作品并确认发布。':
    target.hidden?'子版块已隐藏。在「主题与子版块」恢复展示、提交到预览后再发布。':
    '在「主题与子版块」提交到预览，再发布到主站。'};
}

function destinationPicker(form,options,initial,changed){
  const tabs=form.querySelector('.upload-tabs'),choices=form.querySelector('.upload-targets');
  const hint=form.querySelector('.upload-hint'),search=form.querySelector('[type=search]');
  const types=[['library','仅存作品库'],['section','加入子版块'],['module','首页照片模块']];
  let target=options.find(option=>option.id===initial),mode=target?.kind||(initial?'section':'library');
  tabs.innerHTML=types.filter(([type])=>type!=='module'||options.some(o=>o.kind===type)).map(([key,label])=>
    `<button type="button" data-mode="${key}">${label}</button>`).join('');
  function draw(){
    for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
    choices.hidden=mode==='library';
    const list=options.filter(o=>o.kind===mode);
    search.hidden=list.length<=6;
    const matches=list.filter(o=>o.name.toLowerCase().includes(search.value.trim().toLowerCase()));
    choices.innerHTML=matches.map(o=>`<button type="button" data-id="${esc(o.id)}" aria-pressed="${target===o}">
      <span>${esc(o.name)}</span><small>${o.hidden?'已隐藏':o.draft?'草稿':''}</small></button>`).join('')
      ||'<p class="note">'+(list.length?'没有匹配的位置':'还没有子版块，可先存入作品库。')+'</p>';
    hint.textContent=target?'已选「'+target.name+'」，同时存入作品库。'+uploadRoute(target).hint:
      mode==='library'?libraryHint:'请选择具体位置，或切回「仅存作品库」。';
    changed();
  }
  tabs.onclick=ev=>{
    const key=ev.target.closest('[data-mode]')?.dataset.mode;
    if(!key||key===mode)return;
    mode=key;target=undefined;search.value='';draw();
  };
  search.oninput=()=>{target=undefined;draw()};
  search.onkeydown=ev=>{if(ev.key==='Enter')ev.preventDefault()};
  choices.onclick=ev=>{
    const b=ev.target.closest('[data-id]');if(!b)return;
    target=options.find(o=>o.id===b.dataset.id);
    draw();choices.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  };
  return {draw,get selected(){return target},get ready(){return mode==='library'||Boolean(target)}};
}

export function openUpload({destinations,initialDestination='',onPhoto,place,canView,onDone}){
  const dialog=document.createElement('dialog');
  dialog.className='picker-dialog upload-dialog';
  dialog.setAttribute('aria-labelledby','upload-title');
  dialog.innerHTML=`<header><h2 id="upload-title">上传照片</h2><button type="button" data-close aria-label="关闭上传">×</button></header>
    <form id="upload"><fieldset>
      <label class="drop-zone"><span class="upload-mark" aria-hidden="true">↑</span><span><strong>选择或拖入照片</strong><small>JPG、PNG、WebP，可多选</small></span><input name="files" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="选择上传文件"></label>
      <p class="note">单张上限 36 MiB、1.28 亿像素，短边至少 64 像素。</p>
      <div class="upload-label"><h3>上传去向</h3><small>展示位置可选</small></div>
      <div class="segmented upload-tabs" role="group" aria-label="上传去向"></div>
      <input type="search" placeholder="查找位置" aria-label="查找上传位置" hidden>
      <div class="upload-targets" role="group" aria-label="选择展示位置" hidden></div>
      <p class="upload-hint" aria-live="polite"></p>
    </fieldset>
    <div class="upload-receipt" aria-live="polite" aria-atomic="true" hidden><small></small><strong></strong><p></p></div>
    <ol class="upload-queue" aria-label="上传清单"></ol>
    <p class="upload-result" role="status" aria-live="polite"></p>
    <a data-login href="/admin" target="_blank" rel="noopener" hidden>在新窗口重新登录</a>
    <footer><button type="button" data-finish hidden>完成</button><button type="button" data-view hidden>在作品库查看本次上传 ${icon('right',14)}</button><button type="submit" class="solid" disabled>开始上传</button></footer></form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form'),input=form.elements.files,drop=form.querySelector('.drop-zone');
  const receipt=form.querySelector('.upload-receipt'),finishButton=form.querySelector('[data-finish]');
  const list=form.querySelector('ol'),status=form.querySelector('[role=status]'),submit=form.querySelector('[type=submit]');
  const close=dialog.querySelector('[data-close]'),view=form.querySelector('[data-view]');
  const login=form.querySelector('[data-login]');
  let items=[],busy=false,started=false,inspect=false,placementError='',pendingPreview;
  const picker=destinationPicker(form,destinations,initialDestination,()=>{
    submit.disabled=!items.length||!picker.ready;
    submit.textContent=items.length?'上传 '+items.length+' 张':'开始上传';
  });
  const successful=()=>items.filter(item=>item.photo);
  const preventLeave=ev=>{ev.preventDefault();ev.returnValue=''};
  function select(files){
    if(started||!files.length)return;
    for(const file of files){
      const li=document.createElement('li'),label=document.createElement('span'),state=document.createElement('small');
      label.textContent=file.name;li.append(label,state);list.append(li);
      items.push({file,key:crypto.randomUUID(),li,state,photo:null,placed:false});
      state.textContent='待上传';
    }
    picker.draw();
  }
  input.onchange=()=>{select(input.files);input.value=''};
  drop.ondragover=ev=>{ev.preventDefault();if(!started)drop.classList.add('dragging')};
  drop.ondragleave=()=>drop.classList.remove('dragging');
  drop.ondrop=ev=>{ev.preventDefault();drop.classList.remove('dragging');select(ev.dataTransfer.files)};
  function finish(){
    if(!dialog.isConnected||busy)return;
    if(dialog.open)dialog.close();
    dialog.remove();onDone(successful().map(item=>item.photo.id),inspect);
  }
  close.onclick=finishButton.onclick=finish;
  view.onclick=()=>{if(canView()){inspect=true;finish()}};
  dialog.oncancel=ev=>{ev.preventDefault();if(!busy)finish()};
  form.onsubmit=async ev=>{
    ev.preventDefault();
    if(busy||!items.length||!picker.ready||submit.hidden)return;
    const target=picker.selected,destination=target?.id;
    started=busy=true;form.querySelector('fieldset').disabled=true;
    form.querySelector('fieldset').hidden=true;
    receipt.hidden=false;receipt.querySelector('small').textContent='上传去向';
    receipt.querySelector('strong').textContent=uploadRoute(target).path;
    receipt.querySelector('p').textContent=target?'先存入作品库，再加入所选位置。':'保存为草稿，不会自动公开。';
    finishButton.hidden=true;
    close.disabled=submit.disabled=view.disabled=true;login.hidden=true;placementError='';
    dialog.setAttribute('aria-busy','true');window.addEventListener('beforeunload',preventLeave);
    try{
      for(const [i,item] of items.entries()){
        if(item.photo)continue;
        status.textContent='正在上传 '+(i+1)+' / '+items.length+' · '+item.file.name;
        item.li.dataset.state='busy';item.state.textContent='处理中';
        try{
          item.photo=await uploadPhoto(item.file,item.key);
          onPhoto(item.photo);item.state.textContent='已入库';item.li.dataset.state='done';
        }catch(error){if(error.status===401)login.hidden=false;item.state.textContent=error.message;item.li.dataset.state='error'}
      }
      const pending=successful().filter(item=>!item.placed);
      if(destination&&pending.length){
        try{
          const result=await place(destination,successful().map(item=>item.photo.id));
          pendingPreview=result.pendingPreview;
          for(const item of pending){item.placed=true;item.state.textContent='已归入草稿'}
        }catch(error){if(error.status===401)login.hidden=false;placementError=error instanceof TypeError?'连接中断，请重试。':error.message}
      }
    }finally{
      busy=false;close.disabled=view.disabled=false;dialog.removeAttribute('aria-busy');window.removeEventListener('beforeunload',preventLeave);
      const done=successful().length,failed=items.length-done;
      const route=uploadRoute(target,pendingPreview);
      const placed=successful().filter(item=>item.placed).length;
      receipt.dataset.state=failed||placementError?'warning':'done';
      receipt.querySelector('small').textContent='作品库已保存 '+done+' 张'+(failed?'，'+failed+' 张上传失败':'');
      receipt.querySelector('strong').textContent=!done?'未完成上传':placementError?'展示位置待确认':target?'已加入「'+route.path+'」':route.path;
      receipt.querySelector('p').textContent=!done?'请检查下方失败原因。':placementError?
        '已确认加入「'+route.path+'」的有 '+placed+' 张。其余照片可重试归入，也可在「作品库 › 未公开」找到。':target?route.hint:'照片已保存为草稿。可在「作品资料」添加展示位置，或在「首页编排」选作轮播图和卡片配图。';
      status.textContent=placementError;
      view.hidden=!done;submit.hidden=!failed&&!placementError;submit.disabled=submit.hidden;
      finishButton.hidden=!submit.hidden;view.classList.toggle('solid',submit.hidden);
      submit.textContent=failed?'重试失败项':'重试归入';
      form.scrollTop=0;(submit.hidden?view:submit).focus({preventScroll:true});
    }
  };
  picker.draw();dialog.showModal();input.focus({preventScroll:true});
  form.querySelector('.upload-targets [aria-pressed=true]')?.scrollIntoView({block:'nearest'});
}
