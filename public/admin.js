import {mountFolioEditor} from './folio-editor.js';
import {api,esc as e,media} from './shared.js';
import {mountPhotoLibrary, photoLibraryMarkup, photoReferences, photoStateLabel} from './library.js';
const $=q=>document.querySelector(q),root=$('#dashboard');
let model,tab='photos',selection={},editOrder=[];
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
 root.innerHTML='<section class="login"><h1>站主管理</h1><p>打开项目内的 <code>.local/admin-password.txt</code>，输入首次启动时生成的本机口令。</p><form id="login"><label>管理口令<input name="password" type="password" required autocomplete="current-password"></label><button class="solid">登录</button></form><p id="status" role="status"></p></section>';
 listen('#login','submit',async ev=>{ev.preventDefault();await api('/api/login','POST',{password:ev.target.elements.password.value});await reload()});
}
function render(){
 root.innerHTML='<div class="shell"><nav class="side" aria-label="后台模块">'+Object.entries(tabs).map(([k,l])=>'<button data-tab="'+k+'" aria-current="'+(k===tab)+'">'+l+'</button>').join('')+'<button id="logout">退出</button></nav><section class="panel"><h1>'+tabs[tab]+'</h1><p id="status" role="status"></p><div id="region"></div></section></div>';
 root.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render()});listen('#logout','click',async()=>{await api('/api/logout','POST');login()});
 if(tab==='discussion')discussion();else editor();
}
function options(arr,selected){return arr.map(r=>'<option value="'+r.id+'" '+(r.id===selected?'selected':'')+'>'+e(r.draft.title||r.id)+' · '+(r.kind==='photo'?photoStateLabel(r):r.live?'已发布':'草稿')+'</option>').join('')}
function editor(){
 const reg=$('#region');let pre='', r;
 if(tab==='photos'||tab==='collections'){
   const list=all(tab==='photos'?'photo':'collection');r=get(selection[tab])||list[0];selection[tab]=r?.id;
   const picker=tab==='photos'?photoLibraryMarkup():'';
   pre=(tab==='photos'?'<form id="upload" class="upload"><label>批量上传照片<input name="files" type="file" accept="image/jpeg,image/png,image/webp" multiple required></label><span class="note">每张最多 36 MiB、1.28 亿像素。上传后自动加水印，并保存为草稿。</span> <button>上传</button></form>':'<button id="new-collection">新建系列</button>')+picker+'<label>当前编辑<select id="choose">'+options(list,r?.id)+'</select></label>';
 }else r=get(tab);
 const d=r?.draft;let fields='', readFolio;
 if(d&&tab==='folio')fields='<div class="folio-config"></div>';
 if(d&&tab==='photos')fields='<img id="photo-preview" src="'+media(r.id)+'" alt="编辑预览"><div class="note">'+d.width+' × '+d.height+(d.demo?'　示例照片 / '+e(d.credit):'')+'</div>'+text('title','作品标题',d.title,120,true)+text('location','公开地点',d.location,160)+'<label>拍摄年月<input name="taken" type="month" value="'+e(d.taken||'')+'"></label><p class="note">系列编排中的引用　'+e(photoReferences(r.id,all('collection')))+'</p>'+area('notes','拍摄手记',d.notes,5000)+text('alt','图片描述',d.alt,300);
 if(d&&tab==='collections')fields=text('title','系列标题',d.title,100,true)+area('intro','系列简介',d.intro,1500)+'<h2>系列里的作品</h2><div id="ordered"></div><label>封面<select name="cover" id="cover"></select></label>';
 if(d&&tab==='layout')fields='<p class="note">选择公开展示的系列，调整作品集筛选与首页轮播的顺序。首页题签可在「首页画册」中单独指定链接。</p><div id="ordered"></div>';
 if(d&&tab==='site')fields=text('name','网站名称',d.name,60,true)+area('about','摄影师简介',d.about,3000)+text('copyright','版权署名',d.copyright,100,true)+text('contact','授权联系方式',d.contact,160)+text('signature','新上传照片的水印署名',d.signature,60,true);
 reg.innerHTML=pre+(r?'<form id="edit">'+fields+'<div class="actions"><button data-action="draft" type="submit">保存草稿</button><button data-action="publish" type="submit" class="solid">发布</button>'+(['photo','collection'].includes(r.kind)&&r.live?'<button type="button" id="hide">下架</button>':'')+'</div></form>':'<p>暂无内容。</p>');
 if(tab==='folio'&&r)readFolio=mountFolioEditor($('#edit'),d,model.entries);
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
 listen('#choose','change',ev=>{selection[tab]=ev.target.value;render()});
 listen('#new-collection','click',async()=>{const v=await api('/api/admin/collections','POST',{title:'新系列',intro:'',photos:[],cover:''});selection.collections=v.id;await reload('已创建系列草稿。')});
 listen('#upload','submit',async ev=>{ev.preventDefault();const f=ev.target,files=Array.from(f.elements.files.files);f.querySelector('button').disabled=true;const errors=[];let ok=0;for(const [i,file] of files.entries()){say('处理 '+(i+1)+' / '+files.length+'　'+file.name);try{const r=await fetch('/api/admin/upload?title='+encodeURIComponent(file.name.replace(/\.[^.]*$/,'').slice(0,120)||'新作品'),{method:'POST',body:file});const v=await r.json();if(!r.ok)throw Error(v.error);selection.photos=v.id;ok++}catch(er){errors.push(file.name+'：'+er.message)}}await reload('已上传 '+ok+' 张。'+(errors.length?'\n'+errors.join('\n'):''))});
 if(!r)return;
 if(tab==='collections'||tab==='layout'){
   const isCollection=tab==='collections';editOrder=[...(isCollection?d.photos:d.collections)];
   let cover=d.cover;
   function order(){
    const candidates=all(isCollection?'photo':'collection');
    const name=id=>get(id)?.draft.title||'';
    $('#ordered').innerHTML=editOrder.map((id,i)=>'<div class="row">'+(isCollection?'<img src="'+media(id)+'" alt="">':'')+'<strong>'+e(name(id))+'</strong><button type="button" data-i="'+i+'" data-op="up" '+(!i?'disabled':'')+'>上移</button><button type="button" data-i="'+i+'" data-op="down" '+(i===editOrder.length-1?'disabled':'')+'>下移</button><button type="button" data-i="'+i+'" data-op="remove">移出</button></div>').join('')+'<div class="tools"><select id="candidate" aria-label="可添加项目"><option value="">选择'+(isCollection?'作品':'系列')+'</option>'+options(candidates.filter(x=>!editOrder.includes(x.id)))+'</select><button type="button" id="add">加入</button></div>';
    $('#ordered').querySelectorAll('[data-op]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.i),op=b.dataset.op;if(op==='remove')editOrder.splice(i,1);else{const j=op==='up'?i-1:i+1;[editOrder[i],editOrder[j]]=[editOrder[j],editOrder[i]]}order()});
    $('#add').onclick=()=>{if($('#candidate').value){editOrder.push($('#candidate').value);order()}};
    if(isCollection){if(!editOrder.includes(cover))cover=editOrder[0]||'';$('#cover').innerHTML=editOrder.map(id=>'<option value="'+id+'" '+(id===cover?'selected':'')+'>'+e(name(id))+'</option>').join('');$('#cover').onchange=ev=>{cover=ev.target.value}}
   }order();
 }
 const save=async action=>{
  const form=$('#edit'),v=readFolio?readFolio():Object.fromEntries(new FormData(form));if(tab==='collections')Object.assign(v,{photos:editOrder,cover:v.cover||''});if(tab==='layout')v.collections=editOrder;
  const buttons=form.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
  try{await api('/api/admin/entries/'+r.id,'POST',{action,rev:r.rev,value:v});await reload(action==='publish'?'已发布，可在前台查看。':action==='draft'?'草稿已保存。':'已下架。')}catch(err){buttons.forEach(b=>b.disabled=false);throw err}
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
reload();
