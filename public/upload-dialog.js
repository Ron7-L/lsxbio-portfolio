import {showChoices} from './dashboard-controls.js';
import {uploadPhoto} from './media-picker.js';

export function openUpload({destinations,initialDestination='',onPhoto,place,canView,onDone}){
  const dialog=document.createElement('dialog');
  dialog.className='picker-dialog upload-dialog';
  dialog.setAttribute('aria-labelledby','upload-title');
  dialog.innerHTML=`<header><h2 id="upload-title">上传到作品库</h2><button type="button" data-close aria-label="关闭上传">×</button></header>
    <form id="upload"><fieldset>
      <label class="drop-zone"><span class="upload-mark" aria-hidden="true">↑</span><span><strong>选择或拖入照片</strong><small>JPG、PNG、WebP，可多选</small></span><input name="files" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="选择上传文件"></label>
      <p class="note">单张上限 36 MiB、1.28 亿像素，短边至少 64 像素。照片以草稿保存。</p>
      <label>上传后放到<select name="destination"><option value="">仅加入作品库</option>${destinations}</select></label>
    </fieldset>
    <ol class="upload-queue" aria-label="上传清单"></ol>
    <p class="upload-result" role="status" aria-live="polite"></p>
    <a data-login href="/admin" target="_blank" rel="noopener" hidden>在新窗口重新登录</a>
    <footer><button type="button" data-view hidden>查看作品</button><button type="submit" class="solid" disabled>开始上传</button></footer></form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form'),input=form.elements.files,drop=form.querySelector('.drop-zone');
  form.elements.destination.value=initialDestination;
  const list=form.querySelector('ol'),status=form.querySelector('[role=status]'),submit=form.querySelector('[type=submit]');
  const close=dialog.querySelector('[data-close]'),view=form.querySelector('[data-view]');
  const login=form.querySelector('[data-login]');
  let placementNote='',items=[],busy=false,started=false,viewId='',placementError='';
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
    status.textContent='已选 '+items.length+' 张';submit.disabled=false;
  }
  input.onchange=()=>{select(input.files);input.value=''};
  drop.ondragover=ev=>{ev.preventDefault();if(!started)drop.classList.add('dragging')};
  drop.ondragleave=()=>drop.classList.remove('dragging');
  drop.ondrop=ev=>{ev.preventDefault();drop.classList.remove('dragging');select(ev.dataTransfer.files)};
  function finish(){
    if(!dialog.isConnected)return;
    if(dialog.open)dialog.close();
    dialog.remove();onDone(viewId,successful().length);
  }
  close.onclick=finish;
  view.onclick=()=>{if(canView()){viewId=successful().at(-1).photo.id;finish()}};
  dialog.oncancel=ev=>{ev.preventDefault();if(!busy)finish()};
  form.onsubmit=async ev=>{
    ev.preventDefault();
    if(busy||!items.length)return;
    const destination=form.elements.destination.value;
    started=busy=true;form.querySelector('fieldset').disabled=true;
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
          placementNote=result?.pendingPreview?'已选入子版块，点击「发布到主站」可核对新增作品。':destination.startsWith('module:')?'已加入首页草稿，请在「首页编排」提交到预览。':'已加入子版块草稿，请在「主题与子版块」提交到预览。';
          for(const item of pending){item.placed=true;item.state.textContent='已归入草稿'}
        }catch(error){if(error.status===401)login.hidden=false;placementError=error instanceof TypeError?'连接中断，请重试。':error.message}
      }
    }finally{
      busy=false;close.disabled=view.disabled=false;dialog.removeAttribute('aria-busy');window.removeEventListener('beforeunload',preventLeave);
      const done=successful().length,failed=items.length-done;
      status.textContent='已入库 '+done+' 张'+(failed?'，'+failed+' 张上传失败':'')+'。'+
        (placementError?'照片仍在作品库，归入目标失败。'+placementError:destination&&done?placementNote:'');
      view.hidden=!done;submit.hidden=!failed&&!placementError;submit.disabled=submit.hidden;
      submit.textContent=failed?'重试失败项':'重试归入';
      (submit.hidden?view:submit).focus({preventScroll:true});
    }
  };
  showChoices(form);dialog.showModal();input.focus({preventScroll:true});
}
