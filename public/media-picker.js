import {esc as e,media} from './shared.js';
import {rememberUpload,photoStateLabel} from './library.js';
import {openUpload,readUploadSnapshot} from './upload-dialog.js';
export {fileProblem,uploadPhoto} from './upload-queue.js';
export {choosePhotos};
async function choosePhotos({entries,selected=[],exclude=[],multiple=false,limit=Infinity,house={},libraryOnly=false,includeSamples=false,title='选择照片'}){
 const excluded=new Set(exclude);
 const picked=new Set(selected.filter(Boolean));
 const dlg=document.createElement('dialog');
 dlg.className='picker-dialog';dlg.setAttribute('aria-label',title);
 dlg.innerHTML=`<header><h2>${e(title)}</h2><button type="button" data-cancel aria-label="关闭选片">×</button></header>
 <div class="picker-tools"><input type="search" placeholder="搜索作品标题" aria-label="搜索作品标题"><label class="upload-trigger">上传照片<input type="file" ${multiple?'multiple':''} accept="image/jpeg,image/png,image/webp"></label></div>
 ${libraryOnly?'':'<p class="picker-upload-note">新照片会存入「作品库 › 仅草稿」。点击「使用所选照片」放到当前位置。</p>'}
 <div class="picker-scroll"><div class="picker-grid"></div></div><p role="status" class="picker-status"></p>
 <footer><span class="picked-count"></span><button type="button" data-cancel>取消</button><button type="button" class="solid" data-done>使用所选照片</button></footer>`;
 document.body.append(dlg);
 const grid=dlg.querySelector('.picker-grid'),search=dlg.querySelector('[type=search]'),status=dlg.querySelector('[role=status]');
 let busy=false;
 function draw(){
   const q=search.value.trim().toLowerCase();
   const list=entries.filter(p=>p.kind==='photo'&&!excluded.has(p.id)&&(includeSamples||!p.draft.demo)).map(p=>({id:p.id,title:p.draft.title,src:media(p.id),state:p.draft.demo?'样片':p.inRelease||!p.live||p.siteStatus==='unconfirmed'?photoStateLabel(p):''})).reverse();
   for(const [id,title] of Object.entries(house))list.push({id,title,src:'/folio/'+id+'.jpg',state:'设计底图'});
   grid.innerHTML=list.filter(p=>p.title.toLowerCase().includes(q)).map(p=>`<button type="button" data-id="${e(p.id)}" aria-pressed="${picked.has(p.id)}" ${picked.size>=limit&&!picked.has(p.id)?'disabled':''}><img decoding="async" loading="lazy" src="${p.src}" alt=""><span>${e(p.title)}</span>${p.state?'<small>'+p.state+'</small>':''}</button>`).join('')||'<p class="note">没有匹配的照片。</p>';
   updateCount();
 }
 function updateCount(){
   dlg.querySelector('.picked-count').textContent='已选 '+picked.size+(Number.isFinite(limit)?' / '+limit:'')+' 张'+(picked.size>=limit?'，请先取消一张再换选':'');
   dlg.querySelector('[data-done]').disabled=busy;
 }
 function busyState(flag){busy=flag;dlg.querySelectorAll('footer button,[data-cancel],input[type=file]').forEach(b=>b.disabled=flag);grid.inert=flag}
 const uploadedFiles=new Map();
 function upload(files){
   if(libraryOnly||busy||!files.length)return;
   if(!multiple&&files.length>1){status.textContent='此位置放一张照片，请选择一个文件。';return}
   const remaining=multiple?limit-picked.size:1;
   if(remaining<1){status.textContent='已达到选片上限，请先取消部分选片。';return}
   busyState(true);
   openUpload({
     seed:files,existing:[...uploadedFiles.values()],limit:remaining,
     readSection:(id,order)=>readUploadSnapshot(id,order,entries),
     onPhoto(entry,file){
       if(!entries.some(row=>row.id===entry.id))entries.push(entry);
       uploadedFiles.set(entry.id,file);
     },
     onDone(ids,inspect,review,deleted,unverified){
       const available=new Set(entries.filter(r=>r.kind==='photo').map(r=>r.id));
       for(const id of uploadedFiles.keys())if(!available.has(id))uploadedFiles.delete(id);
       for(const id of picked)if(!available.has(id)&&!Object.hasOwn(house,id))picked.delete(id);
       if(ids.length&&!multiple)picked.clear();
       for(const id of ids)picked.add(id);
       rememberUpload(ids);busyState(false);
       if(ids.length)search.value='';
       draw();
       status.textContent=unverified?'上传结果尚未核实，未自动选中。请稍后到作品库核对。':
         ids.length?ids.length+' 张已存入作品库并选中。取消选片也会保留原片。':'';
     }
   });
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
