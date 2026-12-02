import {photoRefs} from './composition.js';
import {uploadPhoto,choosePhotos} from './media-picker.js';
import {mountFolioEditor} from './folio-editor.js';
import {api,esc as e,media} from './shared.js';
import {mountPhotoLibrary, photoLibraryMarkup, photoReferences, photoStateLabel} from './library.js';
const $=q=>document.querySelector(q),root=$('#dashboard');
let model,tab='photos',selection={},editOrder=[],studio;
const navIcons={photos:'M3 5h18v14H3z M3 15l5-5 4 4 3-3 6 6',collections:'M3 7h7l2 2h9v11H3z M4 4h8l2 2h6',layout:'M3 4h18v4H3z M3 12h7v8H3z M14 12h7v8h-7z',folio:'M3 4h18v16H3z M14 4v16 M5 15l3-3 3 3',site:'M3 7h18 M3 17h18 M8 4v6 M16 14v6',discussion:'M3 4h18v13H8l-5 4z'};
const navIcon=k=>'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="'+navIcons[k]+'"/></svg>';
function canLeave(){return !studio?.dirty()||confirm('离开编辑器会放弃尚未保存的修改。继续离开？')}
window.addEventListener('beforeunload',ev=>{if(studio?.dirty()){ev.preventDefault();ev.returnValue=''}});
const tabs={photos:'作品库',collections:'摄影系列',layout:'板块编排',folio:'首页画册',site:'网站资料',discussion:'弹幕与审核'};
const all=k=>model.entries.filter(r=>r.kind===k),get=id=>model.entries.find(r=>r.id===id);
const text=(name,label,value,limit,required=false)=>'<label>'+label+'<input name="'+name+'" maxlength="'+limit+'" value="'+e(value)+'" '+(required?'required':'')+'></label>';
const area=(n,l,v,limit)=>'<label>'+l+'<textarea name="'+n+'" maxlength="'+limit+'">'+e(v)+'</textarea></label>';
const say=msg=>{if($('#status'))$('#status').textContent=msg};
const listen=(sel,evt,fn)=>{const el=$(sel);if(el)el.addEventListener(evt,async ev=>{try{await fn(ev)}catch(er){say(er.message)}})};
async function reload(msg=''){
 try{model=await api('/api/admin');render();say(msg)}catch(er){if(er.status===401)login();else root.textContent=er.message}
}
function login(){
 studio?.destroy();studio=null;
 root.innerHTML='<section class="login-wrap"><div class="login-art" aria-hidden="true"></div><section class="login"><h1>登录摄影工作室</h1><p>打开项目内的 <code>.local/admin-password.txt</code>，输入首次启动时生成的本机口令。</p><form id="login"><label>管理口令<input name="password" type="password" required autocomplete="current-password"></label><button class="solid">登录</button></form><p id="status" role="status"></p></section></section>';
 const art=root.querySelector('.login-art');api('/api/catalog').then(c=>{const photo=c.photos.find(p=>p.id===c.folio.heroImage&&!p.demo);if(!photo||!art.isConnected)return;const img=new Image();img.alt='';img.src=media(photo.id,'cover');art.append(img);const title=document.createElement('span');title.textContent=photo.title;art.append(title)}).catch(()=>{});
 listen('#login','submit',async ev=>{ev.preventDefault();await api('/api/login','POST',{password:ev.target.elements.password.value});await reload()});
}
function render(){
 studio?.destroy();studio=null;
 root.innerHTML='<div class="shell"><nav class="side" aria-label="后台模块">'+Object.entries(tabs).map(([k,l])=>'<button data-tab="'+k+'" aria-current="'+(k===tab)+'">'+navIcon(k)+'<span>'+l+'</span></button>').join('')+'<button id="logout">退出</button></nav><section class="panel" data-panel="'+tab+'"><h1>'+tabs[tab]+'</h1><p id="status" role="status"></p><div id="region"></div></section></div>';
 root.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{if(b.dataset.tab===tab||!canLeave())return;tab=b.dataset.tab;history.replaceState(null,'','#'+tab);render()});listen('#logout','click',async()=>{if(!canLeave())return;await api('/api/logout','POST');login()});
 if(tab==='discussion')discussion();else editor();
}
function galleryDestinations(){
 const modules=get('folio')?.draft.modules||[];
 return modules.length?'<optgroup label="首页照片模块">'+modules.map(m=>'<option value="module:'+e(m.id)+'">'+e(m.title)+'</option>').join('')+'</optgroup>':'';
}
async function savePlacement(folio,slot,ids){
 const value=structuredClone(folio.draft),[type,key]=slot.split(':');
 if(type==='module'){
   const module=value.modules?.find(m=>m.id===key);if(!module)throw Error('找不到所选模块。');
   module.photos=[...new Set([...module.photos,...ids])];
 }else if(type==='plates'||type==='details'){
   value[type][Number(key)].image=ids[0];
 }else if(type==='hero'){
   value[key]=ids[0];
 }else throw Error('请选择放置位置。');
 await api('/api/admin/entries/folio','POST',{action:'draft',rev:folio.rev,value});
 const latest=await api('/api/admin');model.entries=latest.entries;
}
function placementFields(photo){
 const f=get('folio')?.draft;if(!f)return '';
 const hero=photo.draft.demo?'':'<optgroup label="首页轮播">'+[['heroImage','首图'],['secondHeroImage','第二张'],['thirdHeroImage','第三张']].map(([k,label])=>'<option value="hero:'+k+'">'+label+'</option>').join('')+'</optgroup>';
 const cards=['plates','details'].map(group=>'<optgroup label="'+(group==='plates'?'竖排系列':'影像选页')+'">'+f[group].map((c,i)=>'<option value="'+group+':'+i+'">'+e(c.title)+'</option>').join('')+'</optgroup>').join('');
 return '<div class="photo-placement"><label>放入首页模块<select id="photo-place"><option value="">选择位置</option>'+galleryDestinations()+hero+cards+'</select></label><button type="button" id="place-button">加入模块草稿</button></div>';
}
function options(arr,selected){return arr.map(r=>'<option value="'+r.id+'" '+(r.id===selected?'selected':'')+'>'+e(r.draft.title||r.id)+' · '+(r.kind==='photo'?photoStateLabel(r):r.live?'已发布':'草稿')+'</option>').join('')}
function editor(){
 const reg=$('#region');let pre='', r;
 if(tab==='photos'||tab==='collections'){
   const list=all(tab==='photos'?'photo':'collection');r=get(selection[tab])||list[0];selection[tab]=r?.id;
   const picker=tab==='photos'?photoLibraryMarkup():'';
   pre=(tab==='photos'?`<form id="upload" class="upload"><label class="drop-zone"><span class="upload-mark" aria-hidden="true">↑</span><span><strong>批量上传照片</strong><small>拖入文件或点击选片 · JPG、PNG、WebP</small></span><input name="files" type="file" accept="image/jpeg,image/png,image/webp" multiple required aria-label="选择上传文件"></label><div class="upload-destination"><label>上传到<select name="destination"><option value="">仅加入作品库</option>${galleryDestinations()}${all('collection').map(c=>'<option value="'+e(c.id)+'">'+e(c.draft.title)+'</option>').join('')}</select></label><button class="solid">上传</button></div><p class="upload-count note">每张最多 36 MiB、1.28 亿像素。上传后保存为草稿。</p></form>`:'<button id="new-collection">新建系列</button>')+picker+'<label>当前编辑<select id="choose">'+options(list,r?.id)+'</select></label>';
 }else r=get(tab);
 const d=r?.draft;let fields='';
 if(d&&tab==='folio')fields='<div class="folio-config"></div>';
 if(d&&tab==='photos')fields='<img id="photo-preview" src="'+media(r.id)+'" alt="编辑预览"><div class="note">'+d.width+' × '+d.height+(d.demo?'　示例照片 / '+e(d.credit):'')+'</div>'+text('title','作品标题',d.title,120,true)+text('location','公开地点',d.location,160)+'<label>拍摄年月<input name="taken" type="month" value="'+e(d.taken||'')+'"></label><p class="note">系列编排中的引用　'+e(photoReferences(r.id,all('collection')))+'</p>'+area('notes','拍摄手记',d.notes,5000)+text('alt','图片描述',d.alt,300)+placementFields(r);
 if(d&&tab==='collections')fields=text('title','系列标题',d.title,100,true)+area('intro','系列简介',d.intro,1500)+'<h2>系列里的作品</h2><div id="ordered"></div><label>封面<select name="cover" id="cover"></select></label>';
 if(d&&tab==='layout')fields='<p class="note">选择公开展示的系列，调整作品集筛选与首页轮播的顺序。首页题签可在「首页画册」中单独指定链接。</p><div id="ordered"></div>';
 if(d&&tab==='site')fields=text('name','网站名称',d.name,60,true)+area('about','摄影师简介',d.about,3000)+text('copyright','版权署名',d.copyright,100,true)+text('contact','授权联系方式',d.contact,160)+text('signature','新上传照片的水印署名',d.signature,60,true);
 reg.innerHTML=pre+(r?'<form id="edit">'+fields+'<div class="actions"><button data-action="draft" type="submit">保存草稿</button><button data-action="publish" type="submit" class="solid">发布</button>'+(['photo','collection'].includes(r.kind)&&r.live?'<button type="button" id="hide">下架</button>':'')+'</div></form>':'<p>暂无内容。</p>');
 if(tab==='folio'&&r)studio=mountFolioEditor($('#edit'),d,model.entries);
 if(tab==='photos')mountPhotoLibrary(reg,all('photo'),all('collection'),r?.id,id=>{
   if(selection.photos!==id){selection.photos=id;render()}
   $('#edit')?.scrollIntoView({block:'start'});
 });
 if(r&&['photo','collection','folio'].includes(r.kind)){
   const link=document.createElement('a');
   link.className='draft-link';link.target='_blank';link.rel='noopener';
   link.href=r.kind==='folio'?'/#/?preview=folio':'/#/'+(r.kind==='photo'?'photo':'series')+'/'+encodeURIComponent(r.id)+'?preview='+encodeURIComponent(r.id);
   link.textContent='预览已保存草稿 ↗';$('#edit .actions').append(link);
 }
 listen('#place-button','click',async ev=>{
   const slot=$('#photo-place').value;if(!slot){$('#photo-place').focus();return}
   const button=ev.currentTarget;button.disabled=true;
   try{await savePlacement(get('folio'),slot,[r.id]);say('已将「'+r.draft.title+'」放入首页模块草稿。')}
   finally{button.disabled=false}
 });
 listen('#choose','change',ev=>{selection[tab]=ev.target.value;render()});
 listen('#new-collection','click',async()=>{const v=await api('/api/admin/collections','POST',{title:'新系列',intro:'',photos:[],cover:''});selection.collections=v.id;await reload('已创建系列草稿。')});
 const upload=$('#upload');
 if(upload){
   const input=upload.elements.files,drop=upload.querySelector('.drop-zone');
   input.onchange=()=>{upload.querySelector('.upload-count').textContent=input.files.length?'已选择 '+input.files.length+' 张照片':'请选择文件'};
   drop.ondragover=ev=>{ev.preventDefault();drop.classList.add('dragging')};drop.ondragleave=()=>drop.classList.remove('dragging');
   drop.ondrop=ev=>{ev.preventDefault();drop.classList.remove('dragging');if(!input.disabled){input.files=ev.dataTransfer.files;input.onchange()}};
   listen('#upload','submit',async ev=>{
     ev.preventDefault();const files=[...input.files],slot=upload.elements.destination.value,dest=get(slot),folio=get('folio');
     const errors=[],ids=[];upload.querySelectorAll('button,input,select').forEach(x=>x.disabled=true);
     for(const [i,file] of files.entries()){
       say('正在处理 '+(i+1)+' / '+files.length+' · '+file.name);
       try{const p=await uploadPhoto(file);ids.push(p.id);selection.photos=p.id}catch(err){errors.push(file.name+'：'+err.message)}
     }
     if(dest&&ids.length){
       const photos=[...new Set([...dest.draft.photos,...ids])];
       try{await api('/api/admin/entries/'+dest.id,'POST',{action:'draft',rev:dest.rev,value:{...dest.draft,photos,cover:dest.draft.cover||photos[0]}})}
       catch(err){errors.push('照片已存入作品库，未加入系列：'+err.message)}
     }
     if(slot.startsWith('module:')&&ids.length){
       try{await savePlacement(folio,slot,ids)}catch(err){errors.push('照片已存入作品库，未加入首页模块：'+err.message)}
     }
     await reload('已上传 '+ids.length+' 张。'+(slot.startsWith('module:')&&ids.length&&!errors.length?'已加入首页模块草稿。':'')+(dest&&ids.length&&!errors.length?'已加入「'+dest.draft.title+'」的草稿。':'')+errors.join('；'));
   });
 }
 if(!r)return;
 if(tab==='collections'||tab==='layout'){
   const isCollection=tab==='collections';editOrder=[...(isCollection?d.photos:d.collections)];
   let cover=d.cover;
   function order(){
    const candidates=all(isCollection?'photo':'collection');
    const name=id=>get(id)?.draft.title||'';
    $('#ordered').innerHTML=editOrder.map((id,i)=>'<div class="row">'+(isCollection?'<img src="'+media(id)+'" alt="">':'')+'<strong>'+e(name(id))+'</strong><button type="button" data-i="'+i+'" data-op="up" '+(!i?'disabled':'')+'>上移</button><button type="button" data-i="'+i+'" data-op="down" '+(i===editOrder.length-1?'disabled':'')+'>下移</button><button type="button" data-i="'+i+'" data-op="remove">移出</button></div>').join('')+'<div class="tools">'+(isCollection?'<button type="button" id="pick-series">批量选片 / 上传</button>':'')+'<select id="candidate" aria-label="可添加项目"><option value="">选择'+(isCollection?'作品':'系列')+'</option>'+options(candidates.filter(x=>!editOrder.includes(x.id)))+'</select><button type="button" id="add">加入</button></div>';
    $('#ordered').querySelectorAll('[data-op]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.i),op=b.dataset.op;if(op==='remove')editOrder.splice(i,1);else{const j=op==='up'?i-1:i+1;[editOrder[i],editOrder[j]]=[editOrder[j],editOrder[i]]}order()});
    if(isCollection)$('#pick-series').onclick=async()=>{const result=await choosePhotos({entries:model.entries,selected:editOrder,multiple:true,includeSamples:true,title:'选择系列照片'});if(result){editOrder=result;order()}};
    $('#add').onclick=()=>{if($('#candidate').value){editOrder.push($('#candidate').value);order()}};
    if(isCollection){if(!editOrder.includes(cover))cover=editOrder[0]||'';$('#cover').innerHTML=editOrder.map(id=>'<option value="'+id+'" '+(id===cover?'selected':'')+'>'+e(name(id))+'</option>').join('');$('#cover').onchange=ev=>{cover=ev.target.value}}
   }order();
 }
 const save=async action=>{
  const form=$('#edit'),v=studio?studio.read():Object.fromEntries(new FormData(form));if(tab==='collections')Object.assign(v,{photos:editOrder,cover:v.cover||''});if(tab==='layout')v.collections=editOrder;
  let publishPhotos=[];
  if(tab==='folio'&&action==='publish'){
    const previous=new Set(r.live?photoRefs(r.live):[]);
    const pending=photoRefs(v).filter(id=>!previous.has(id)).map(get).filter(p=>p?.kind==='photo'&&!p.live);
    if(pending.length&&!confirm('本次同时发布首页和 '+pending.length+' 张未公开照片：'+pending.map(p=>p.draft.title).join('、')+'。继续发布？'))return;
    publishPhotos=pending.map(p=>({id:p.id,rev:p.rev}));
  }
  const buttons=[...form.querySelectorAll('button:not(:disabled)')];buttons.forEach(b=>b.disabled=true);
  try{await api('/api/admin/entries/'+r.id,'POST',{action,rev:r.rev,value:v,publishPhotos});await reload(action==='publish'?'已发布，可在前台查看。':action==='draft'?'草稿已保存。':'已下架。')}catch(err){buttons.forEach(b=>b.disabled=false);throw err}
 };
 listen('#edit','submit',async ev=>{ev.preventDefault();await save(ev.submitter?.dataset.action||'draft')});listen('#hide','click',()=>save('hide'));
}
function discussion(){
 const state={pending:'待审核',approved:'已通过',rejected:'已撤下',reported:'已举报'};
 $('#region').innerHTML='<label><input id="global-discussion" type="checkbox" '+(model.discussion?'checked':'')+'>全站接受新留言</label><details><summary>设置单张作品是否接受留言</summary>'+all('photo').map(p=>'<label><input data-disc="'+p.id+'" type="checkbox" '+(model.closed.includes(p.id)?'':'checked')+'>'+e(p.draft.title)+'</label>').join('')+'</details><h2>留言记录</h2>'+model.messages.map(m=>'<div class="msg"><small>'+e(get(m.photo)?.draft.title)+' · '+state[m.status]+'</small><p>'+e(m.name)+'　'+e(m.body)+'</p><button data-msg="'+m.id+'" data-state="approved">通过</button> <button data-msg="'+m.id+'" data-state="rejected">撤下</button></div>').join('')+(model.messages.length?'':'<p class="note">暂无留言。</p>');
 const apply=async(url,value)=>{try{await api('/api/admin/'+url,'POST',value);await reload('已更新。')}catch(er){await reload(er.message)}};
 $('#global-discussion').onchange=ev=>apply('discussion',{enabled:ev.target.checked});
 document.querySelectorAll('[data-disc]').forEach(b=>b.onchange=()=>apply('discussion',{id:b.dataset.disc,enabled:b.checked}));document.querySelectorAll('[data-msg]').forEach(b=>b.onclick=()=>apply('moderate',{id:b.dataset.msg,status:b.dataset.state}));
}
if(Object.hasOwn(tabs,location.hash.slice(1)))tab=location.hash.slice(1);
reload();
