import {esc as e,media} from './shared.js';
import {rememberUpload} from './library.js';
export {uploadPhoto,choosePhotos};

async function uploadPhoto(file,key=crypto.randomUUID()){
 const title=file.name.replace(/\.[^.]+$/,'').slice(0,120).replace(/[\uD800-\uDBFF]$/,'').trim()||'新作品';
 if(!file.size)throw Error('文件为空，请重新选片。');
 if(file.size>36*1024*1024)throw Error('文件超过 36 MiB。');
 let response,body;
 try{
   response=await fetch('/api/admin/upload?title='+encodeURIComponent(title),{method:'POST',headers:{'X-Upload-Id':key},body:file});
   body=await response.json();
 }catch{throw Error('连接中断，请重试。')}
 if(!response.ok)throw Object.assign(Error(body.error||'上传失败，请重试。'),{status:response.status});
 return body.entry;
}
async function choosePhotos({entries,selected=[],exclude=[],multiple=false,limit=Infinity,house={},libraryOnly=false,includeSamples=false,title='选择照片'}){
 const excluded=new Set(exclude);
 const picked=new Set(selected.filter(Boolean));
 const dlg=document.createElement('dialog');
 dlg.className='picker-dialog';dlg.setAttribute('aria-label',title);
 dlg.innerHTML=`<header><h2>${e(title)}</h2><button type="button" data-cancel aria-label="关闭选片">×</button></header>
 <div class="picker-tools"><input type="search" placeholder="搜索作品标题" aria-label="搜索作品标题"><label class="upload-trigger">上传照片<input type="file" ${multiple?'multiple':''} accept="image/jpeg,image/png,image/webp"></label></div>
 ${libraryOnly?'':'<p class="picker-upload-note">上传后保存在「作品库 › 未公开」。点击「使用所选照片」后才会放到当前位置。</p>'}
 <div class="picker-scroll"><div class="picker-grid"></div></div><p role="status" class="picker-status"></p>
 <footer><span class="picked-count"></span><button type="button" data-cancel>取消</button><button type="button" class="solid" data-done>使用所选照片</button></footer>`;
 document.body.append(dlg);
 const grid=dlg.querySelector('.picker-grid'),search=dlg.querySelector('[type=search]'),status=dlg.querySelector('[role=status]');
 let busy=false;
 function draw(){
   const q=search.value.trim().toLowerCase();
   const list=entries.filter(p=>p.kind==='photo'&&!excluded.has(p.id)&&(includeSamples||!p.draft.demo)).map(p=>({id:p.id,title:p.draft.title,src:media(p.id),state:p.draft.demo?'样片':p.live?'':'草稿'})).reverse();
   for(const [id,title] of Object.entries(house))list.push({id,title,src:'/folio/'+id+'.jpg',state:'设计底图'});
   grid.innerHTML=list.filter(p=>p.title.toLowerCase().includes(q)).map(p=>`<button type="button" data-id="${e(p.id)}" aria-pressed="${picked.has(p.id)}" ${picked.size>=limit&&!picked.has(p.id)?'disabled':''}><img decoding="async" loading="lazy" src="${p.src}" alt=""><span>${e(p.title)}</span>${p.state?'<small>'+p.state+'</small>':''}</button>`).join('')||'<p class="note">没有匹配的照片。</p>';
   updateCount();
 }
 function updateCount(){
   dlg.querySelector('.picked-count').textContent='已选 '+picked.size+(Number.isFinite(limit)?' / '+limit:'')+' 张'+(picked.size>=limit?'，请先取消一张再换选':'');
   dlg.querySelector('[data-done]').disabled=busy;
 }
 function busyState(flag){busy=flag;dlg.querySelectorAll('footer button,[data-cancel],input[type=file]').forEach(b=>b.disabled=flag);grid.inert=flag}
 async function upload(files){
   if(libraryOnly||busy||!files.length)return;
   if(!multiple&&files.length>1){status.textContent='此位置放一张照片，请选择一个文件。';return}
   if(files.length>limit-picked.size){status.textContent='此模块最多 500 张，本次还能添加 '+Math.max(0,limit-picked.size)+' 张。';return}
   busyState(true);const errors=[],uploaded=[];
   for(const file of files){
     status.textContent=`正在处理 ${uploaded.length+errors.length+1} / ${files.length} · ${file.name}`;
     try{
       const entry=await uploadPhoto(file);entries.push(entry);
       if(!multiple)picked.clear();picked.add(entry.id);uploaded.push(entry.id);
     }catch(error){errors.push(file.name+'：'+error.message)}
   }
   rememberUpload(uploaded);
   const count=uploaded.length;
   busyState(false);search.value='';draw();
   status.textContent=`${count} 张已存入作品库`+(count?'并选中。取消选片也会保留原片。':'。')+errors.join('；');
 }
 grid.onclick=ev=>{
   const button=ev.target.closest('[data-id]');if(!button||button.disabled||busy)return;
   const id=button.dataset.id,had=picked.has(id),wasFull=picked.size>=limit;
   if(!multiple){grid.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');picked.clear()}
   if(had)picked.delete(id);else picked.add(id);
   button.setAttribute('aria-pressed',String(!had));
   if(wasFull!==(picked.size>=limit)){
     for(const card of grid.querySelectorAll('[data-id]'))card.disabled=picked.size>=limit&&!picked.has(card.dataset.id);
   }
   updateCount();
 };
 search.oninput=draw;
 dlg.querySelector('[type=file]').onchange=ev=>{upload([...ev.target.files]);ev.target.value=''};
 dlg.ondragover=ev=>{if(ev.dataTransfer.types.includes('Files')){ev.preventDefault();dlg.classList.add('is-dropping')}};
 dlg.ondragleave=ev=>{if(!dlg.contains(ev.relatedTarget))dlg.classList.remove('is-dropping')};
 dlg.ondrop=ev=>{ev.preventDefault();dlg.classList.remove('is-dropping');upload([...ev.dataTransfer.files])};
 dlg.oncancel=ev=>{if(busy)ev.preventDefault()};
 let resolveChoice;
 const done=new Promise(resolve=>{resolveChoice=resolve});
 function finish(value){
   if(!dlg.open)return;
   dlg.close();dlg.remove();resolveChoice(value);
 }
 dlg.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>finish(null));
 dlg.querySelector('[data-done]').onclick=()=>finish([...picked]);
 dlg.onclose=()=>{dlg.remove();resolveChoice(null)};
 if(libraryOnly){dlg.querySelector('.upload-trigger').remove();dlg.ondragover=ev=>ev.preventDefault();dlg.ondrop=ev=>ev.preventDefault()}
 draw();dlg.showModal();return done;
}
