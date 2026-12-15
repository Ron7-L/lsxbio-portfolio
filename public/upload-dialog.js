import {api,esc,icon,media} from './shared.js';
import {batchState,checkFiles,transfer,transferState,resolveReceipt,markDeleted,uploadSummary} from './upload-queue.js';
import {photoStateLabel,sectionChoiceContent,sectionDirectory,sectionLabel,homePlacements} from './library.js';
import {sectionPlan} from './section-order.js';
export {uploadSummary};

const libraryPath='作品库 › 仅草稿';
const libraryHint='照片会保存在「'+libraryPath+'」，不会自动发布。';

export function destinationsFor(entries){
  const layout=entries.find(r=>r.id==='layout')?.live,home=entries.find(r=>r.id==='folio')?.draft;
  const sections=entries.filter(r=>r.kind==='collection'),directory=sectionDirectory(entries);
  const visible=new Set(layout?.collections),hidden=new Set(sectionPlan(layout,sections).hidden);
  const options=sections.map(c=>({kind:'section',...directory.get(c.id),
    pendingPreview:!!c.live&&visible.has(c.id),hidden:hidden.has(c.id),draft:!c.live}));
  for(const m of home?.modules||[]){
    options.push({kind:'module',id:'module:'+m.id,name:m.title,hidden:home.hiddenModules?.includes(m.id)});
  }
  return options;
}

// Use the same full snapshot for the dialog and the library behind it. Replace
// records, never mutate the revision held by an open, unsaved editor.
export async function readUploadSnapshot(id,order,entries){
  const fresh=await api('/api/admin?messages=none','GET',undefined,AbortSignal.timeout(5000));
  if(!Array.isArray(fresh?.entries)||!fresh.entries.some(r=>r.id==='layout'&&Array.isArray(r.live?.collections))){
    throw Error('未收到完整的作品库记录。');
  }
  const options=destinationsFor(fresh.entries);
  if(entries){
    const prior=new Map(entries.map(r=>[r.id,r]));
    const rows=fresh.entries.map(r=>prior.get(r.id)?.rev>r.rev?prior.get(r.id):r);
    entries.length=0;
    for(const row of rows)entries.push(row);
  }
  return sectionReceipt(id,order,fresh.entries,options);
}

export function uploadRoute(target,pendingPreview=target?.pendingPreview){
  if(!target)return {path:libraryPath,hint:libraryHint};
  if(target.kind==='module')return {
    path:'首页编排 › '+target.name,
    hint:target.hidden?'此模块已隐藏。在「首页编排」中恢复展示并提交到预览，再发布到主站。':'在「首页编排」提交到预览，再发布到主站。'
  };
  if(pendingPreview&&target.submittedName&&target.submittedName!==target.name){
    return {path:sectionLabel(target),hint:'当前发布清单使用「'+sectionLabel(target,target.submittedName)+'」。如需展示新名称，请先在「主题与子版块」提交改名到预览。'};
  }
  return {path:sectionLabel(target),hint:pendingPreview?'请在「发布到主站」核对新增作品，确认后才会公开。':
    target.hidden?'子版块已隐藏。在「主题与子版块」恢复展示、提交到预览后再发布。':
    '在「主题与子版块」提交到预览，再发布到主站。'};
}

// Keep a deleted item's receipt so a retry can never resend its original.
// Only a complete admin snapshot can distinguish deletion from a move.
function reconcileOutside(item,facts){
  const fact=facts.get(item.photo.id);
  item.placed=null;
  item.offPreview=false;
  if(!fact)markDeleted(item);
  item.owner=fact?.owner||'';
  item.home=fact?.home||'';
  item.queued=!!fact?.photo.inRelease;
  item.skipped=item.deleted||!!item.owner||item.queued;
  if(fact)item.photo=fact.photo;
  const label=fact&&photoStateLabel(fact.photo);
  item.state.textContent=item.deleted?'已被删除':item.owner?'保留在「'+item.owner+'」 · '+label:
    item.home?item.home+' · '+label:label==='仅草稿'?'已入库':label;
  item.li.dataset.state=item.skipped?'error':'done';
}

export function resetMissingTarget(saved,id,facts){
  for(const item of saved){
    if(facts){reconcileOutside(item,facts);continue}
    if(item.placed===id)item.placed=null;
    if(!item.placed&&!item.skipped){
      item.queued=item.offPreview=false;
      item.state.textContent='已入库';
      item.li.dataset.state='done';
    }
  }
}

// Read the destination, the photo records and the release queue from one admin
// snapshot. Hiding a photo leaves its ID in the section's submitted order.
export function sectionReceipt(id,order,entries,destinations){
  const rows=new Map(entries.map(row=>[row.id,row]));
  const positions=homePlacements(rows.get('folio')?.draft,entries);
  const facts=new Map();
  for(const key of order){
    const photo=rows.get(key);
    if(photo?.kind==='photo')facts.set(key,{photo,home:positions.get(key)?.join('、')});
  }
  for(const option of destinations){
    const section=rows.get(option.id);
    if(section?.kind!=='collection')continue;
    const name=sectionLabel(option);
    const submitted=sectionLabel(option,option.submittedName||option.name);
    for(const key of section.draft.photos){
      const fact=facts.get(key);
      if(fact)fact.owner=fact.photo.inRelease?submitted:name;
    }
    if(option.pendingPreview)for(const key of section.live?.photos||[]){
      const fact=facts.get(key);
      if(fact?.photo.live&&!fact.owner)fact.owner=submitted;
    }
  }
  if(!id)return {facts,destinations};
  const target=destinations.find(option=>option.id===id);
  if(id.startsWith('module:')){
    const module=rows.get('folio')?.draft.modules?.find(m=>'module:'+m.id===id);
    if(!target||!module)throw Object.assign(Error('所选首页模块已删除。'),{status:404,destinations,facts});
    const members=new Set(module.photos);
    return {target,facts,order:order.filter(key=>members.has(key)&&facts.has(key)),pendingPreview:false};
  }
  const entry=rows.get(id);
  if(!target||entry?.kind!=='collection'){
    throw Object.assign(Error('所选子版块已删除。'),{status:404,destinations,facts});
  }
  const draft=new Set(entry.draft.photos),live=new Set(entry.live?.photos);
  const included=order.filter(key=>draft.has(key)&&rows.get(key)?.kind==='photo');
  return {target,entry,facts,order:included,pendingPreview:target.pendingPreview,
    queuedPhotos:included.filter(key=>rows.get(key).inRelease),
    previewPhotos:included.filter(key=>live.has(key)&&rows.get(key).live)};
}

export function applyPlacementReceipt(items,target,result,{allowUnplaced=false}={}){
  const included=new Set(result.order);
  const queued=new Set(result.queuedPhotos);
  const preview=new Set(result.previewPhotos);
  for(const item of items){
    if(transferState(item)!=='saved')continue;
    const id=item.photo.id;
    const previous=item.placed||item.skipped;
    if(result.facts&&!included.has(id)){
      reconcileOutside(item,result.facts);
      if(target&&!item.skipped&&(!allowUnplaced||previous)){
        item.skipped=true;
        item.state.textContent='已移出所选位置 · '+photoStateLabel(item.photo);
        item.li.dataset.state='error';
      }
      continue;
    }
    const fact=result.facts?.get(id);
    if(fact)item.photo=fact.photo;
    const inModule=target.kind==='module';
    item.owner=inModule?fact?.owner||'':'';
    item.home=fact?.home||'';
    item.skipped=!included.has(id);
    item.placed=item.skipped?null:target.id;
    item.queued=!!item.placed&&(inModule?!!fact?.photo.inRelease:result.pendingPreview&&queued.has(id));
    item.offPreview=!!item.placed&&result.pendingPreview&&!item.queued&&!preview.has(id);
    const owner=result.conflicts?.[id];
    item.state.textContent=item.skipped?(owner?'保留在「'+owner+'」':'位置已变更'):
      inModule&&item.queued?'已加入首页草稿 · 子版块待发布':
      item.queued?'待发布':item.offPreview?'未在预览':result.pendingPreview?'已在预览':'已加入草稿';
    item.li.dataset.state=item.skipped||item.offPreview?'error':'done';
  }
}

function destinationPicker(form,options,initial,changed){
  const tabs=form.querySelector('.upload-tabs'),choices=form.querySelector('.upload-targets');
  const hint=form.querySelector('.upload-hint'),search=form.querySelector('[type=search]');
  const types=[['library','仅存作品库'],['section','加入子版块'],['module','首页照片模块']];
  let target=options.find(option=>option.id===initial),mode=target?.kind||(initial?'section':'library'),reselect=false;
  function drawTabs(){
    tabs.innerHTML=types.filter(([type])=>type!=='module'||options.some(o=>o.kind===type)).map(([key,label])=>
      `<button type="button" data-mode="${key}">${label}</button>`).join('');
  }
  drawTabs();
  function draw(){
    for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
    choices.hidden=mode==='library';
    const list=options.filter(o=>o.kind===mode);
    search.hidden=list.length<=6;
    const matches=list.filter(o=>o.name.toLowerCase().includes(search.value.trim().toLowerCase()));
    choices.innerHTML=matches.map(o=>`<button type="button" data-id="${esc(o.id)}" aria-pressed="${target===o}">
      ${sectionChoiceContent(o)}<small>${o.hidden?'已隐藏':o.draft?'草稿':''}</small></button>`).join('')
      ||'<p class="note">'+(list.length?'没有匹配的位置':'还没有子版块，可先存入作品库。')+'</p>';
    hint.textContent=target?(target.pendingPreview?'将存入作品库并加入发布清单。':'照片会存入作品库，展示位置先保存为草稿。')+uploadRoute(target).hint:
      mode==='library'?(reselect?'仅保留作品库中的现有记录，不会撤销其他窗口的选片。':libraryHint):'请选择具体位置，或切回「仅存作品库」。';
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
  return {draw,get selected(){return target},get ready(){return mode==='library'||Boolean(target)},
    forget(id,fresh){
      reselect=true;
      options=(fresh||options).filter(o=>o.id!==id);
      drawTabs();
      mode='section';target=undefined;search.value='';draw();
    }};
}

export function openUpload({destinations=[],initialDestination='',onPhoto,place,readSection,canView,canReview,onDone,seed,existing=[],limit=Infinity}){
  const dialog=document.createElement('dialog');
  dialog.className='picker-dialog upload-dialog';
  dialog.setAttribute('aria-labelledby','upload-title');
  dialog.innerHTML=`<header><h2 id="upload-title">上传照片</h2><button type="button" data-close aria-label="关闭上传">×</button></header>
    <form id="upload"><fieldset>
      <label class="drop-zone"><span class="upload-mark" aria-hidden="true"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m-4.5 4.5L12 3l4.5 4.5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/></svg></span><span><strong>选择或拖入照片</strong><small>JPG、PNG、WebP，可多选</small></span><input name="files" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="选择上传文件"></label>
      <p class="note">每张最多 36 MiB、1.28 亿像素，短边至少 64 像素。</p>
      <div class="upload-location"><div class="upload-label"><h3>上传去向</h3><small>展示位置可选</small></div>
      <div class="segmented upload-tabs" role="group" aria-label="上传去向"></div>
      <input type="search" placeholder="查找位置" aria-label="查找上传位置" hidden>
      <div class="upload-targets" role="group" aria-label="选择展示位置" hidden></div>
      <p class="upload-hint" aria-live="polite"></p></div>
    </fieldset>
    <input type="file" aria-label="选择替换照片" accept="image/jpeg,image/png,image/webp" data-replacement hidden>
    <div class="upload-receipt" aria-live="polite" aria-atomic="true" hidden><small></small><strong></strong><p></p></div>
    <div class="queue-summary" hidden><strong></strong><button type="button" data-clear>清空选择</button></div>
    <div class="upload-progress" hidden><span role="status"></span><progress aria-label="本次上传进度"></progress></div>
    <ol class="upload-queue" aria-label="上传清单"></ol>
    <p class="upload-result" role="alert"></p>
    <a data-login href="/admin" target="_blank" rel="noopener" hidden>在新窗口重新登录</a>
    <footer><span class="upload-path" hidden></span>
      <button type="button" data-stop hidden>取消剩余上传</button><button type="button" data-pause hidden>暂停</button>
      <button type="button" data-finish hidden>完成</button><button type="button" data-view hidden>查看本次上传 ${icon('right',14)}</button>
      <button type="button" data-review class="solid" hidden>核对发布清单</button><button type="submit" class="solid" disabled>开始上传</button>
    </footer></form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form'),input=form.elements.files,drop=form.querySelector('.drop-zone');
  const receipt=form.querySelector('.upload-receipt'),finishButton=form.querySelector('[data-finish]');
  const list=form.querySelector('ol'),status=form.querySelector('.upload-result'),submit=form.querySelector('[type=submit]');
  const close=dialog.querySelector('[data-close]'),view=form.querySelector('[data-view]'),review=form.querySelector('[data-review]');
  const login=form.querySelector('[data-login]'),path=form.querySelector('.upload-path');
  const summary=form.querySelector('.queue-summary'),clear=summary.querySelector('button');
  const progress=form.querySelector('.upload-progress'),meter=progress.querySelector('progress'),activity=progress.querySelector('span');
  const pause=form.querySelector('[data-pause]'),stop=form.querySelector('[data-stop]');
  const replacement=form.querySelector('[data-replacement]'),fieldset=form.querySelector('fieldset');
  const batch=crypto.randomUUID(),embedded=Boolean(seed);
  let items=[],busy=false,started=false,checking=false,placementError='',verifyError='',pendingPreview,actualTarget;
  let controller,stopping='',paused=false,cancelled=false,replacing,choosingAgain=false;
  const state=()=>batchState(items,{target:actualTarget,paused,cancelled,choosingAgain,verifyError,placementError});
  const preventLeave=ev=>{ev.preventDefault();ev.returnValue=''};
  const picker=destinationPicker(form,destinations,initialDestination,refreshSelection);
  if(embedded)form.querySelector('.upload-location').hidden=true;
  if(limit===1)input.multiple=false;

  // Keep the button label, availability and permission to write together.
  function primary(label,intent='submit',disabled=false){
    submit.hidden=!label;
    submit.disabled=!label||disabled||checking||busy;
    submit.dataset.intent=intent;
    submit.textContent=label;
  }
  function nextAction({unconfirmed,waiting,pending}){
    if(verifyError)return primary('重新核对记录','verify');
    if(cancelled)return primary(unconfirmed.length?'核对入库':'','verify');
    if(choosingAgain){
      if(!picker.ready)return primary('请选择位置','submit',true);
      if(waiting.length||unconfirmed.length)return primary('确认位置并继续上传');
      return primary(picker.selected?'确认归入':'仅存作品库');
    }
    if(paused&&(waiting.length||unconfirmed.length))return primary('继续上传');
    if(waiting.some(item=>item.allowCopy))return primary('确认上传');
    if(waiting.length||unconfirmed.length)return primary('重试未完成项');
    return primary(pending.length?(placementError?'重试归入':'继续归入 '+pending.length+' 张'):'');
  }
  function refreshSelection(){
    if(started)return nextAction(state());
    const count=items.length,invalid=items.filter(item=>item.problem).length;
    const size=items.reduce((sum,item)=>sum+item.file.size,0);
    summary.hidden=!count;
    summary.querySelector('strong').textContent='已选 '+count+' 张 · '+sizeLabel(size);
    clear.textContent=invalid?'移除 '+invalid+' 个异常文件':'清空选择';
    drop.querySelector('strong').textContent=count?'继续添加照片':'选择或拖入照片';
    status.textContent=count>limit?'本次还能添加 '+limit+' 张，请移除多余的照片。':invalid?'请先替换或移除异常文件。':'';
    path.hidden=!count;
    path.textContent=picker.ready?(picker.selected?sectionLabel(picker.selected):'仅存作品库'):'请选择展示位置';
    path.title=path.textContent;
    primary(count?'上传 '+count+' 张':'开始上传','submit',!count||!picker.ready||!!invalid||count>limit);
  }
  function sizeLabel(bytes){
    return bytes>=1048576?(bytes/1048576).toFixed(1)+' MiB':Math.ceil(bytes/1024)+' KiB';
  }
  function release(item){
    if(item.url)URL.revokeObjectURL(item.url);
    item.url=null;
  }
  function discard(matches){
    if(busy||checking)return;
    items=items.filter(item=>{
      if(!['waiting','rejected'].includes(transferState(item))||!matches(item))return true;
      release(item);item.li.remove();return false;
    });
    if(!items.length){
      started=paused=cancelled=choosingAgain=false;placementError=verifyError='';
      delete dialog.dataset.started;
      receipt.hidden=finishButton.hidden=view.hidden=review.hidden=login.hidden=stop.hidden=true;
      fieldset.hidden=fieldset.disabled=drop.hidden=drop.nextElementSibling.hidden=submit.hidden=false;
    }
    if(started)return runUpload('verify');
    refreshSelection();
  }
  clear.onclick=()=>{
    const invalid=items.some(item=>item.problem);
    discard(item=>!invalid||item.problem);
  };
  function makeRow(item,index){
    const li=document.createElement('li');
    li.innerHTML='<div class="upload-thumb">'+icon('mount',18)+'</div><span></span><small></small><button type="button" data-swap>替换</button><button type="button" data-remove>'+icon('close',15)+'</button>';
    const label=li.querySelector('span'),state=li.querySelector('small');
    const remove=li.querySelector('[data-remove]'),swap=li.querySelector('[data-swap]');
    const {file,problem}=item;
    label.textContent=file.name;label.title=file.name;
    remove.setAttribute('aria-label','移除「'+file.name+'」');
    swap.setAttribute('aria-label','替换「'+file.name+'」');
    Object.assign(item,{li,state,remove,swap});
    remove.onclick=()=>discard(other=>other===item);
    swap.hidden=!problem;
    swap.onclick=()=>{
      if(busy||checking)return;
      if(item.uncertain)return runUpload('verify');
      if(transferState(item)!=='rejected')return;
      if(item.duplicate){
        item.duplicate='';item.problem='';item.allowCopy=true;
        item.state.textContent='将另存一份';item.state.title='';item.li.dataset.state='waiting';
        showResult();return;
      }
      replacing=item;replacement.click();
    };
    state.textContent=problem||sizeLabel(file.size);
    if(problem)li.dataset.state='error';
    else if(file.size<=6*1024*1024&&index<12){
      item.url=URL.createObjectURL(file);showThumb(item,item.url);
    }
    return li;
  }
  async function select(files,old){
    if(busy||checking||!files.length||(started&&!old))return;
    const index=old?items.indexOf(old):items.length;
    if(index<0||old&&transferState(old)!=='rejected')return;
    checking=true;submit.disabled=clear.disabled=input.disabled=true;list.inert=true;
    status.textContent='正在检查文件…';
    let message='';
    try{
      const {accepted,duplicates}=await checkFiles(files,[...existing,...items.filter(item=>item!==old).map(item=>item.file)]);
      if(!dialog.isConnected)return;
      if(duplicates.length)message='已跳过 '+duplicates.length+' 张重复照片。';
      if(old&&accepted.length){
        const item=accepted[0];
        old.li.replaceWith(makeRow(item,index));release(old);items[index]=item;
      }else if(!old){
        const fragment=document.createDocumentFragment();
        for(const item of accepted){fragment.append(makeRow(item,items.length));items.push(item)}
        list.append(fragment);
      }
    }catch{message='检查文件失败，请重新选择。'}
    finally{
      checking=clear.disabled=input.disabled=list.inert=false;
      if(dialog.isConnected){
        if(started)await runUpload('verify');else refreshSelection();
        if(message)status.textContent=message+status.textContent;
      }
    }
  }
  function showThumb(item,src){
    const img=new Image();img.alt='';img.loading='lazy';img.decoding='async';
    img.onerror=()=>{img.remove()};
    item.li.querySelector('.upload-thumb').append(img);img.src=src;
  }
  input.onchange=()=>{select([...input.files]);input.value=''};
  replacement.onchange=()=>{const old=replacing;replacing=null;select([...replacement.files],old);replacement.value=''};
  replacement.oncancel=()=>{replacing=null;verifyOnReturn()};
  dialog.ondragover=ev=>{
    if(!ev.dataTransfer.types.includes('Files'))return;
    ev.preventDefault();if(!started)drop.classList.add('dragging');
  };
  dialog.ondragleave=ev=>{if(!dialog.contains(ev.relatedTarget))drop.classList.remove('dragging')};
  dialog.ondrop=ev=>{ev.preventDefault();drop.classList.remove('dragging');select([...ev.dataTransfer.files])};
  function finish(action){
    if(!dialog.isConnected||busy||checking)return;
    if(action==='view'&&!canView())return;
    window.removeEventListener('focus',verifyOnReturn);
    if(dialog.open)dialog.close();
    dialog.remove();items.forEach(release);
    const {saved,verified,deleted}=state();
    onDone(verified?saved.map(item=>item.photo.id):[],action==='view',action==='review',!!deleted,!verified);
  }
  // Revalidate all batches, including partial, cancelled and paused ones.
  function verifyOnReturn(){
    if(!started||!dialog.open||replacing||busy||checking)return;
    const {saved,unconfirmed,notFound}=state();
    if(saved.length||unconfirmed.length||notFound.length||actualTarget)return runUpload('verify');
  }
  window.addEventListener('focus',verifyOnReturn);
  function closeUpload(){
    if(embedded&&state().saved.length&&!verifyError)return runUpload('close');
    finish();
  }
  close.onclick=finishButton.onclick=closeUpload;
  view.onclick=()=>runUpload('view');
  review.onclick=()=>runUpload('review');
  dialog.oncancel=ev=>{ev.preventDefault();return closeUpload()};
  function revealItem(li){
    if(!li)return;
    const row=li.getBoundingClientRect(),bounds=list.getBoundingClientRect();
    if(row.bottom>bounds.bottom)list.scrollTop+=row.bottom-bounds.bottom;
    else if(row.top<bounds.top)list.scrollTop-=bounds.top-row.top;
  }
  function requestStop(action){
    if(checking)return;
    if(!busy){
      if(paused&&action==='cancel'){paused=choosingAgain=false;cancelled=true;return runUpload('verify')}
      return;
    }
    if(!controller||stopping)return;
    stopping=action;
    pause.disabled=stop.disabled=true;
    activity.textContent=action==='pause'?'正在暂停，等待当前照片保存。':'正在取消，等待当前照片保存。';
    controller.abort();
  }
  pause.onclick=()=>requestStop('pause');
  stop.onclick=()=>requestStop('cancel');

  function recordPhoto(item){
    onPhoto(item.photo,item.file);
    item.state.title='';
    item.state.textContent='已入库';item.li.dataset.state='done';
    item.li.querySelector('img')?.remove();release(item);
    showThumb(item,media(item.photo.id));
  }
  async function checkReceipts(){
    const {unconfirmed,notFound}=state();
    for(const item of [...unconfirmed,...notFound]){
      try{
        await resolveReceipt(item,undefined,{cancelled});
        if(item.photo)recordPhoto(item);
      }catch(error){
        if(error.status===401)login.hidden=false;
        item.state.title=error.message;
      }
    }
  }
  async function sendFiles(){
    controller=new AbortController();
    const {waiting,unconfirmed}=uploadSummary(items);
    const queued=waiting.length+unconfirmed.length;
    pause.hidden=stop.hidden=meter.hidden=!queued;
    pause.disabled=stop.disabled=false;
    await transfer(items,{
      signal:controller.signal,
      progress(item,{index,count,loaded,bytes,total}){
        const prefix=(index+1)+' / '+count+' · ';
        const processing=loaded===item.file.size;
        if(!stopping)activity.textContent=prefix+(item.uncertain?'正在核对入库状态':processing?'正在生成展示图':'正在上传 '+item.file.name);
        meter.max=total;meter.value=bytes;
        if(!loaded){item.li.dataset.state='busy';item.state.title='';revealItem(item.li)}
        item.state.textContent=processing?'生成展示图中':Math.floor(100*loaded/item.file.size)+'%';
      },
      saved:recordPhoto,
      failed(item,error){
        item.state.textContent=item.problem||error.message;
        item.state.title=error.message;item.li.dataset.state='error';
        if(error.status===401)login.hidden=false;
      }
    });
    controller=null;
    pause.hidden=stop.hidden=true;
  }
  function showResult(keepFocus=false){
    const summary=state();
    const {saved,deleted,remaining,unconfirmed,rejected,waiting,notFound,pending,complete}=summary,done=saved.length;
    const invalid=rejected.length;
    const duplicates=items.filter(item=>item.duplicate);
    const copies=waiting.filter(item=>item.allowCopy);
    const skipped=saved.filter(item=>item.skipped).length;
    const moved=saved.filter(item=>item.owner);
    const movedQueued=moved.filter(item=>item.queued).length;
    const retained=moved.length?(moved.length===1?'1 张已在「'+moved[0].owner+'」。':moved.length+' 张已归入其他子版块。')+
      (movedQueued?movedQueued+' 张仍在发布清单中。':''):'';
    const offPreview=saved.filter(item=>item.offPreview).length;
    const queued=saved.some(item=>item.queued);
    const uncertain=unconfirmed.length;
    const outstanding=remaining-uncertain;
    const route=uploadRoute(actualTarget,pendingPreview);
    const placed=saved.filter(item=>item.placed).length;
    const needsPlacement=new Set(pending);
    if(embedded&&complete&&done){finish();return}
    for(const item of items){
      const state=transferState(item);
      item.remove.hidden=cancelled||!['waiting','rejected'].includes(state);
      item.swap.hidden=state!=='unconfirmed'&&(state!=='rejected'||cancelled);
      if(state==='deleted'){
        item.state.title='';item.state.textContent='已被删除';item.li.dataset.state='error';continue;
      }
      if(state==='saved'&&verifyError){
        item.li.dataset.state='error';item.state.textContent='状态待核对';continue;
      }
      if(state==='notFound'){
        item.li.dataset.state='error';item.state.title='';item.state.textContent='暂未查到入库记录';continue;
      }
      if(needsPlacement.has(item)){
        item.state.textContent='已入库 · 待归入';item.li.dataset.state='waiting';
      }
      if(state==='rejected'){
        const label=item.duplicate?'另存一份':'替换';
        item.swap.textContent=label;
        item.swap.setAttribute('aria-label',label+'「'+item.file.name+'」');
      }
      if(state==='unconfirmed'){
        item.swap.textContent='核对入库';
        item.swap.setAttribute('aria-label','核对「'+item.file.name+'」的入库状态');
        item.li.dataset.state='error';item.state.textContent='入库待核对';
      }else if(state==='waiting'&&(cancelled||item.li.dataset.state==='busy')){
        item.li.dataset.state='waiting';item.state.textContent=cancelled?'已取消':'已暂停';
      }
    }
    stop.hidden=!paused;stop.disabled=false;
    receipt.dataset.state=complete&&!skipped&&!deleted&&!offPreview?'done':'warning';
    receipt.querySelector('small').textContent=(verifyError?'上次确认已入库 ':uncertain?'已确认入库 ':'作品库已保存 ')+done+' 张'+(deleted?' · '+deleted+' 张已被删除':'')+
      (uncertain?' · '+uncertain+' 张待核对':'')+
      (notFound.length?' · '+notFound.length+' 张暂未查到记录':'')+
      (outstanding?' · '+outstanding+(cancelled?' 张已取消':' 张未完成'):'');
    const title=receipt.querySelector('strong'),hint=receipt.querySelector('p');
    if(verifyError){
      title.textContent=paused?'已暂停，记录待核对':cancelled?'已停止上传，记录待核对':'作品库记录待核对';
      hint.textContent='核对时只读取后台记录，不会上传照片或修改位置。';
    }else if(choosingAgain){
      title.textContent=(paused?'上传已暂停，':'')+'请重新选择展示位置';
      hint.textContent=retained+'可重新选择位置，或仅存作品库。已归入其他子版块的照片会保留原位置。';
    }else if(cancelled&&notFound.length){
      title.textContent='已停止后续上传';
      hint.textContent=retained+'暂未查到入库记录的照片不会重传。稍后可到作品库查看。';
    }else if((paused&&(!pending.length||waiting.length||uncertain))||cancelled){
      title.textContent=paused?'上传已暂停':'已停止后续上传';
      hint.textContent=retained+(uncertain?(paused?'继续时会先核对保存结果，已入库的照片无需重传。':
        '当前照片可能已经保存。可核对入库状态，或稍后在作品库查看。不会继续上传。'):
        paused?'继续时只上传未完成的照片。取消剩余上传后，已保存的照片留在作品库。':
        (done?'已保存的照片保留在作品库。':deleted?'已删除的照片不会重新上传。':'没有照片入库。')+
        (placed?placed+' 张在「'+route.path+'」。':''));
    }else if(pending.length){
      title.textContent=pending.length+' 张已入库，待归入「'+route.path+'」';
      hint.textContent=retained+(placed?placed+' 张已归入。':'')+'继续后才会加入所选位置，已入库的照片无需重传。';
    }else if(copies.length){
      title.textContent='确认另存 '+copies.length+' 张照片';
      hint.textContent='确认上传后，作品库会新增副本，原有作品保持不变。';
    }else if(deleted&&!done&&!remaining){
      title.textContent='本次上传的照片已被删除';
      hint.textContent='作品库中已没有这些照片。如需重新上传，请重新选片。';
    }else if(!done){
      title.textContent=duplicates.length?'作品库中已有相同照片':'未完成上传';
      hint.textContent=duplicates.length?'本次没有新增副本。':invalid?'请替换或移除异常文件。':'请查看下方的文件提示。';
    }else if(!actualTarget&&(skipped||saved.some(item=>item.home||item.photo.live||item.photo.siteStatus==='withdraw'||item.photo.siteStatus==='unconfirmed'))){
      title.textContent='已保留其他窗口的调整';
      hint.textContent=retained+'请在作品库核对每张照片的展示位置和发布状态。';
    }else{
      title.textContent=embedded?'照片已存入作品库':actualTarget?(placed?placed+' 张已加入「'+route.path+'」':'未加入所选位置'):route.path;
      const next=actualTarget?.kind==='section'&&pendingPreview&&!saved.some(item=>item.placed&&item.queued)?'':route.hint;
      hint.textContent=embedded?'返回选片后，点击「使用所选照片」应用到当前位置。':
        !actualTarget?'可在「作品资料」选择展示位置，或在「首页编排」选作轮播图和卡片配图。':
        retained+(skipped>moved.length?(skipped-moved.length)+' 张因位置变更已跳过，保留其他窗口的调整。':'')+
        (offPreview?offPreview+' 张仍在子版块草稿中，未在预览中显示。可在作品库核对。':'')+
        (placed?next:'请在作品库核对位置。');
    }
    const canRetry=remaining>invalid;
    status.textContent=verifyError||(cancelled?'':placementError|| (paused?'':invalid&&done?'请替换或移除异常文件。已保存的照片无需重传。':
      canRetry&&done?'重试只处理未完成项，已保存的照片不会重复上传。':''));
    if(duplicates.length&&!paused&&!cancelled&&!placementError&&!verifyError){
      status.textContent=(duplicates.length===1?duplicates[0].duplicate:duplicates.length+' 张照片已有相同原件。')+
        '可移除重复项，或选择「另存一份」后再上传。';
    }
    view.hidden=embedded||!done||paused||!summary.verified||!!pending.length;
    nextAction(summary);
    review.hidden=!(complete&&queued&&canReview?.());
    finishButton.hidden=!(complete||cancelled)||!review.hidden;
    finishButton.textContent=embedded?'返回选片':'完成';
    view.classList.toggle('solid',(complete||cancelled)&&review.hidden);
    finishButton.classList.toggle('solid',embedded||!done);
    if(uncertain&&!paused&&!cancelled&&!placementError&&!verifyError)status.textContent='未收到保存结果。重试时先核对入库状态，已保存的照片无需重传。';
    if(keepFocus)return;
    form.scrollTop=0;list.scrollTop=0;
    revealItem(list.querySelector('[data-state=error]'));
    const focus=[submit,list.querySelector('[data-swap]:not([hidden])'),view,finishButton,close].find(b=>b&&!b.hidden&&!b.disabled);
    focus.focus({preventScroll:true});
  }
  // The only writable path is an explicit submit. Every path, including
  // partial failure and focus, finishes against one snapshot of this batch.
  async function reconcileBatch(commit){
    const target=actualTarget;
    const {saved,eligible,pending}=state();
    if(!saved.length&&!target){
      if(!choosingAgain)placementError='';
      return;
    }
    const ids=rows=>rows.map(item=>item.photo.id);
    if(commit&&target&&pending.length){
      activity.textContent='正在加入「'+sectionLabel(target)+'」';
      try{
        const result=await place(target.id,ids(pending),batch,ids(eligible));
        applyPlacementReceipt(eligible,target,result);
      }catch(error){
        if(error.status===401)login.hidden=false;
        placementError=error.name==='TimeoutError'||error instanceof TypeError?'连接中断，请重试。':error.message;
      }
    }
    activity.textContent='正在核对作品库和展示位置';
    try{
      const result=await readSection(target?.id||null,ids(saved));
      actualTarget=result.target||target;
      pendingPreview=result.pendingPreview;
      applyPlacementReceipt(saved,actualTarget,result,{allowUnplaced:true});
      if(!actualTarget||saved.every(item=>item.placed||item.skipped))placementError='';
    }catch(error){
      if(error.status===401)login.hidden=false;
      if(error.status!==404||!target||!error.facts){
        verifyError=error.status===401?'登录已过期，请重新登录后核对。':'暂时无法核对最新记录。请恢复连接后重新核对。';
        return;
      }
      resetMissingTarget(saved,target.id,error.facts);
      pendingPreview=false;
      const current=state();
      const needsChoice=!cancelled&&!!(current.saved.length||current.remaining);
      placementError=needsChoice?error.message:'';
      if(needsChoice&&!choosingAgain){
        drop.hidden=drop.nextElementSibling.hidden=true;
        picker.forget(target.id,error.destinations);
      }
      choosingAgain=needsChoice;
    }
  }
  form.onsubmit=ev=>{
    ev.preventDefault();
    if(busy||checking||!items.length||submit.hidden||submit.disabled)return;
    return runUpload(submit.dataset.intent);
  };
  async function runUpload(intent){
    if(busy||checking||!dialog.open)return;
    const commit=intent==='submit'&&!cancelled&&!verifyError;
    const continuing=commit&&started;
    if(commit&&!picker.ready)return;
    if(commit){
      if(!started||choosingAgain)actualTarget=picker.selected;
      pendingPreview=actualTarget?.pendingPreview;
      choosingAgain=false;
      placementError='';
    }
    started=busy=true;stopping=verifyError='';
    fieldset.disabled=list.inert=true;
    fieldset.hidden=!choosingAgain;
    summary.hidden=path.hidden=true;
    dialog.dataset.started='true';
    receipt.hidden=false;receipt.dataset.state='busy';
    if(commit){
      receipt.querySelector('small').textContent='上传去向';
      receipt.querySelector('strong').textContent=uploadRoute(actualTarget).path;
      receipt.querySelector('p').textContent=actualTarget?'先存入作品库，再加入所选位置。':'保存为草稿，不会自动公开。';
      form.scrollTop=0;
    }
    activity.textContent='正在核对入库状态';
    finishButton.hidden=review.hidden=view.hidden=login.hidden=submit.hidden=stop.hidden=meter.hidden=true;
    close.disabled=submit.disabled=true;status.textContent='';
    progress.hidden=false;
    dialog.setAttribute('aria-busy','true');
    if(commit)window.addEventListener('beforeunload',preventLeave);
    try{
      if(commit){
        if(continuing&&actualTarget){
          await reconcileBatch(false);
          if(verifyError||choosingAgain)return;
        }
        paused=false;
        await sendFiles();
        const {waiting,unconfirmed}=uploadSummary(items);
        cancelled=stopping==='cancel';
        paused=stopping==='pause'&&!!(waiting.length||unconfirmed.length||actualTarget);
      }
      meter.hidden=true;
      const writable=commit&&!paused&&!cancelled;
      if(!writable)await checkReceipts();
      await reconcileBatch(writable);
      if(paused&&!state().waiting.length&&!state().unconfirmed.length&&!state().pending.length&&!choosingAgain&&!verifyError)paused=false;
    }finally{
      busy=false;close.disabled=list.inert=false;progress.hidden=true;
      fieldset.hidden=fieldset.disabled=!choosingAgain;
      dialog.removeAttribute('aria-busy');window.removeEventListener('beforeunload',preventLeave);
      showResult(!commit);
    }
    if(intent==='view'&&!view.hidden)finish('view');
    if(intent==='review'&&!review.hidden)finish('review');
    if(intent==='close')finish();
  }
  picker.draw();dialog.showModal();input.focus({preventScroll:true});
  form.querySelector('.upload-targets [aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  if(embedded)select(seed).then(()=>{
    if(dialog.open&&!submit.disabled&&!status.textContent)form.requestSubmit(submit);
  });
}
