import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {openUpload,readUploadSnapshot,destinationsFor} from '../public/upload-dialog.js';
import {themeManager,confirmSectionRemoval} from '../public/section-manager.js';
import {sectionDirectory,sectionOption,deletionImpact} from '../public/library.js';
import {publicationRows} from '../public/publication-dialog.js';

// Minimal event targets for the real upload form. Keep its callbacks, receipt
// requests and transfer queue together so sequences of clicks are covered.
class Control {
  dataset={}; children=[]; nodes=new Map(); value=''; isConnected=true;
  classList={add(){},remove(){},toggle(){}};
  get elements(){return {files:this.querySelector('files')}}
  get nextElementSibling(){return this.querySelector('next')}
  querySelector(s){
    if(!this.nodes.has(s))this.nodes.set(s,new Control());
    return this.nodes.get(s);
  }
  querySelectorAll(s){return [this.querySelector(s+1),this.querySelector(s+2)]}
  append(...nodes){this.children.push(...nodes)}
  setAttribute(k,v){this[k]=v}
  removeAttribute(k){delete this[k]}
  getBoundingClientRect(){return {top:0,bottom:10}}
  showModal(){this.open=true}
  close(value){this.returnValue=value;this.open=false;this.onclose?.()}
  remove(){this.isConnected=false}
  replaceWith(){this.remove()}
  click(){}
  focus(){}
  scrollIntoView(){}
}
async function until(test){
  // File hashing can still be running after hundreds of event-loop turns.
  const deadline=performance.now()+5000;
  while(performance.now()<deadline){if(test())return;await delay(2)}
  assert.fail('Dialog did not settle');
}
function section(id,title='山谷',photos=[]){
  const draft={themeId:'theme',title,photos,cover:photos[0]};
  return {id,kind:'collection',draft,live:structuredClone(draft),rev:1};
}
function records(){
  return [
    {id:'layout',kind:'layout',draft:{collections:['b','a']},live:{collections:['b','a']}},
    {id:'folio',kind:'folio',draft:{modules:[],plates:[],details:[]}},
    {id:'theme',kind:'theme',draft:{title:'风光'},live:{title:'风光'}},
    section('a'),section('b','溪流')
  ];
}
function browser(t){
  const rows=[],dialogs=[];
  const original=new Map();
  function install(key,value){
    original.set(key,globalThis[key]);globalThis[key]=value;
  }
  t.after(()=>{for(const [key,val] of original)if(val===undefined)delete globalThis[key];else globalThis[key]=val});
  install('Image',Control);
  install('window',new EventTarget());
  install('document',{body:new Control(),createDocumentFragment:()=>new Control(),createElement(tag){
    const el=new Control();
    if(tag==='li')rows.push(el);
    if(tag==='dialog')dialogs.push(el);
    return el;
  }});
  return {rows,dialogs,install};
}
const file=name=>new File([name],name+'.jpg',{type:'image/jpeg'});
async function setup(t,names,{target='',embedded=false}={}){
  const {rows,dialogs,install}=browser(t);
  const db=records(),local=structuredClone(db),writes=[],reads=[],done=[];
  const get=id=>db.find(r=>r.id===id);
  const flags={offline:false,noReceipt:false};
  const erase=id=>db.splice(db.findIndex(r=>r.id===id),1);
  const assign=(id,dest)=>{
    get(dest).draft.photos.push(id);
    get(id).inRelease=true;
  };
  const button=key=>form.querySelector('[data-'+key+']');
  install('fetch',async (url,opts={})=>{
    assert.equal(opts.method||'GET','GET');
    reads.push(url);
    if(url.startsWith('/api/admin/upload?id=')){
      const id=url.split('=')[1];
      if(flags.noReceipt)throw Error('offline');
      if(flags.saving)return Response.json({saving:true});
      if(get(id))return Response.json({entry:get(id)});
      if(flags.missing)return Response.json({saving:false});
      return Response.json({error:'已删除'},{status:409});
    }
    assert.equal(url,'/api/admin?messages=none');
    if(flags.offline)throw Error('offline');
    return Response.json(flags.incomplete?{entries:[]}:{entries:db});
  });
  install('XMLHttpRequest',class {
    upload={};headers={};
    open(method){assert.equal(method,'POST')}
    setRequestHeader(k,v){this.headers[k]=v}
    abort(){this.onabort()}
    send(f){
      const id=this.headers['X-Upload-Id'],mode=f.name.split('.')[0];
      writes.push({file:mode,id});
      this.upload.onprogress({loaded:f.size});this.upload.onload();
      if(mode==='bad'){this.status=422;this.response={error:'无效'};this.onload()}
      else{
        const entry={id,kind:'photo',draft:{title:'同一标题'},live:null,inRelease:false,rev:1};
        if(!flags.missing||writes.length>1)db.push(entry);
        if(mode==='pause'||mode==='stop'){button(mode).onclick();this.onabort()}
        else if(mode==='loss'){this.onerror()}
        else{this.status=201;this.response={entry:structuredClone(entry)};this.onload()}
      }
      this.onloadend();
    }
  });
  openUpload({
    initialDestination:target,destinations:destinationsFor(local),
    seed:embedded?names.map(file):undefined,
    onPhoto:entry=>local.push(entry),canReview:()=>true,canView:()=>true,
    onDone:(...args)=>done.push(args),
    readSection:(id,order)=>readUploadSnapshot(id,order,local),
    place:async (dest,ids,batch,order)=>{
      writes.push({dest,ids,batch,order});
      if(!get(dest))throw Object.assign(Error('已删除'),{status:404});
      for(const id of ids)assign(id,dest);
      if(flags.lostPlacement)throw new TypeError('lost');
      return {order,pendingPreview:true,queuedPhotos:ids};
    }
  });
  const dialog=dialogs[0],form=dialog.querySelector('form'),input=form.elements.files;
  const submit=()=>form.onsubmit({preventDefault(){}});
  const idle=()=>until(()=>!dialog['aria-busy']);
  const focus=async()=>{window.dispatchEvent(new Event('focus'));await idle()};
  form.requestSubmit=submit;
  if(!embedded){input.files=names.map(file);input.onchange()}
  await until(()=>rows.length===names.length&&!input.disabled);
  if(embedded)await idle();
  const receipt=()=>['small','strong','p'].map(k=>form.querySelector('.upload-receipt').querySelector(k).textContent).join(' ');
  const row=(i,s)=>rows[i].querySelector(s);
  const select=(s,k,v)=>form.querySelector(s).onclick({target:{closest:()=>({dataset:{[k]:v}})}});
  return {dialog,db,local,get,flags,assign,erase,writes,reads,done,button,receipt,submit,idle,focus,row,
    action:form.querySelector('[type=submit]'),mode:m=>select('.upload-tabs','mode',m),target:id=>select('.upload-targets','id',id)};
}

test('pause with lost receipt, try removal, then cancel: preserve the record without sending the next file',async t=>{
  const f=await setup(t,['pause','tail'],{target:'a'});
  f.flags.noReceipt=true;await f.submit();
  assert.match(f.receipt(),/已暂停/);
  assert.equal(f.row(0,'[data-remove]').hidden,true);
  await f.row(0,'[data-remove]').onclick();
  assert.match(f.receipt(),/1 张待核对/);
  f.flags.noReceipt=false;
  await f.button('stop').onclick();
  assert.match(f.receipt(),/已保存 1 张.*1 张已取消/);
  assert.doesNotMatch(f.receipt(),/没有照片入库/);
  assert.equal(f.writes.length,1);
  await f.button('view').onclick();
  assert.deepEqual(f.done[0].slice(0,2),[[f.writes[0].id],true]);
});

test('cancel, then check a deleted receipt: a terminal result even without a cached photo',async t=>{
  const f=await setup(t,['stop','tail']);
  f.flags.saving=true;await f.submit();
  assert.equal(f.action.textContent,'核对入库');
  f.flags.saving=false;f.erase(f.writes[0].id);await f.submit();
  assert.match(f.receipt(),/1 张已被删除/);
  assert.doesNotMatch(f.receipt(),/没有照片入库|待核对/);
  assert.equal(f.row(0,'small').textContent,'已被删除');
  assert.ok(f.action.hidden&&f.button('view').hidden);
  await f.focus();await f.submit();
  assert.equal(f.writes.length,1);
});

test('library-only retry reads the current owner and release queue even for the first recovered receipt',async t=>{
  const f=await setup(t,['loss']);
  await f.submit();f.assign(f.writes[0].id,'b');await f.submit();
  assert.match(f.receipt(),/风光 › 溪流.*仍在发布清单/);
  assert.equal(f.button('review').hidden,false);
  assert.equal(f.writes.length,1);
  f.get(f.writes[0].id).inRelease=false;
  await f.button('review').onclick();
  assert.ok(f.button('review').hidden);
  assert.equal(f.done.length,0);
});

for(const intent of ['focus','view']){
  test('partial upload, remote deletion before '+intent+': never count or open the deleted item',async t=>{
    const f=await setup(t,['good','bad'],{target:'a'});
    await f.submit();assert.equal(f.button('view').hidden,false);
    const id=f.writes[0].id;f.erase(id);
    if(intent==='focus')await f.focus();else await f.button('view').onclick();
    assert.match(f.receipt(),/已保存 0 张.*1 张已被删除.*1 张未完成/);
    assert.ok(f.button('view').hidden&&f.button('review').hidden);
    assert.ok(!f.local.find(row=>row.id===id));
    assert.equal(f.done.length,0);
    await f.row(1,'[data-remove]').onclick();
    assert.match(f.receipt(),/本次上传的照片已被删除/);
    assert.equal(f.writes.length,3);
  });
}
test('discarding an invalid file after the section was deleted resets placement, preserving other editors’ choices',async t=>{
  const f=await setup(t,['good','bad'],{target:'a'});
  await f.submit();
  const id=f.writes[0].id;f.erase('a');f.get(id).inRelease=false;
  await f.row(1,'[data-remove]').onclick();
  assert.match(f.receipt(),/重新选择展示位置/);
  assert.ok(f.button('review').hidden&&f.action.disabled);
  f.mode('library');f.assign(id,'b');await f.focus();
  assert.equal(f.action.textContent,'仅存作品库');
  await f.submit();
  assert.match(f.receipt(),/风光 › 溪流.*发布清单/);
  assert.equal(f.writes.length,3);
  assert.equal(f.button('review').hidden,false);
});
test('pause, check, resume: place both photos once in order even after a lost placement response',async t=>{
  const f=await setup(t,['pause','next'],{target:'a'});
  await f.submit();await f.focus();
  assert.equal(f.action.textContent,'继续上传');
  assert.equal(f.writes.length,1);
  f.flags.lostPlacement=true;await f.submit();
  assert.deepEqual(f.writes[2].ids,f.writes.slice(0,2).map(w=>w.id));
  assert.match(f.receipt(),/2 张已加入/);
  assert.equal(f.button('review').hidden,false);
  const id=f.writes[0].id;
  f.get(id).inRelease=false;f.get('a').live.photos=[id];
  await f.focus();
  assert.equal(f.row(0,'small').textContent,'未在预览');
  assert.match(f.receipt(),/1 张仍在子版块草稿/);
  assert.equal(f.writes.length,3);
});
test('offline and incomplete snapshots block stale navigation without losing a saved photo or retrying a write',async t=>{
  const f=await setup(t,['ok'],{target:'a'});
  f.flags.offline=true;await f.submit();
  assert.ok(f.button('review').hidden&&f.button('view').hidden);
  assert.equal(f.action.textContent,'重新核对记录');
  f.flags.offline=false;f.flags.incomplete=true;await f.submit();
  assert.match(f.receipt(),/上次确认已入库 1 张/);
  f.flags.incomplete=false;await f.submit();
  assert.equal(f.button('review').hidden,false);
  assert.equal(f.writes.length,2);
});
test('embedded media picker checks recovered receipts and returns only surviving photos',async t=>{
  const f=await setup(t,['ok','loss'],{embedded:true});
  f.erase(f.writes[0].id);
  await f.submit();
  assert.deepEqual(f.done[0][0],[f.writes[1].id]);
  assert.equal(f.done[0][3],true);
  assert.equal(f.writes.length,2);
});
test('one deleted receipt does not re-upload that file or prevent resuming the rest of the batch',async t=>{
  const f=await setup(t,['pause','tail'],{target:'a'});
  f.flags.noReceipt=true;await f.submit();
  f.erase(f.writes[0].id);f.flags.noReceipt=false;
  await f.submit();
  assert.match(f.receipt(),/已保存 1 张.*1 张已被删除.*1 张已加入/);
  assert.deepEqual(f.writes.map(w=>w.file||w.dest),['pause','tail','a']);
  assert.deepEqual(f.writes[2].ids,[f.writes[1].id]);
  assert.equal(f.writes[2].ids.length,1);
});
test('another editor can put a library upload in a homepage module without queueing it for release',async t=>{
  const f=await setup(t,['loss']);
  await f.submit();
  f.get('folio').draft.modules.push({id:'album',title:'春日',photos:[f.writes[0].id]});
  await f.submit();
  assert.match(f.row(0,'small').textContent,/首页 › 春日/);
  assert.match(f.receipt(),/已保留其他窗口的调整/);
  assert.equal(f.button('review').hidden,true);
  assert.equal(f.writes.length,1);
});
test('if a selected section vanishes, reselecting another moves only saved photos, without uploading again',async t=>{
  const f=await setup(t,['good','bad'],{target:'a'});
  await f.submit();
  const id=f.writes[0].id;f.erase('a');f.get(id).inRelease=false;
  await f.row(1,'[data-remove]').onclick();
  assert.ok(f.action.disabled);
  f.target('b');await f.submit();
  assert.equal(f.writes.length,4);
  assert.equal(f.writes[3].batch,f.writes[2].batch);
  assert.deepEqual(f.writes[3].ids,[id]);
  assert.match(f.receipt(),/已加入「风光 › 溪流」/);
  assert.equal(f.button('review').hidden,false);
});
test('a read-only check cannot submit an uncertain file even after an empty receipt',async t=>{
  const f=await setup(t,['loss']);
  f.flags.missing=true;await f.submit();await f.focus();
  assert.equal(f.writes.length,1);
  assert.match(f.receipt(),/1 张待核对/);
  await f.row(0,'[data-swap]').onclick();
  assert.equal(f.writes.length,1);
  await f.submit();
  assert.equal(f.writes[1].id,f.writes[0].id);
  await f.submit();assert.equal(f.writes.length,2);
});
for(const via of ['focus','receipt','discard']){
  test('a recovered upload still needs explicit placement after '+via,async t=>{
    const f=await setup(t,via==='discard'?['ok','bad','loss']:['ok','loss'],{target:'a'});
    await f.submit();
    const photos=f.writes.filter(w=>w.file&&w.file!=='bad').map(w=>w.id);
    const first=f.writes.at(-1);
    assert.deepEqual(first.ids,[photos[0]]);
    if(via==='focus')await f.focus();
    if(via==='receipt')await f.row(1,'[data-swap]').onclick();
    if(via==='discard')await f.row(1,'[data-remove]').onclick();
    await f.focus();
    assert.equal(f.writes.at(-1),first);
    assert.match(f.receipt(),/1 张已入库，待归入/);
    assert.equal(f.action.textContent,'继续归入 1 张');
    assert.ok(f.button('review').hidden&&f.button('finish').hidden&&f.button('view').hidden);
    await f.button('review').onclick();
    assert.equal(f.done.length,0);
    await f.submit();
    assert.deepEqual(f.writes.at(-1),{dest:'a',ids:[photos[1]],batch:first.batch,order:photos});
    assert.deepEqual(f.get('a').draft.photos,photos);
    assert.equal(f.button('review').hidden,false);
    await f.focus();
    assert.equal(f.writes.filter(w=>w.dest).length,2);
    assert.equal(f.writes.filter(w=>w.file).length,via==='discard'?3:2);
  });
}

test('a new owner between verification and continuation is respected',async t=>{
  const f=await setup(t,['loss'],{target:'a'});
  await f.submit();await f.focus();
  f.assign(f.writes[0].id,'b');
  await f.submit();
  assert.equal(f.writes.length,1);
  assert.match(f.receipt(),/保留|溪流/);
  assert.deepEqual(f.get('a').draft.photos,[]);
});

for(const via of ['focus','resume','resume before first receipt']){
  test('a paused target disappears before '+via+' and no bytes leave until a new choice',async t=>{
    const f=await setup(t,['pause','tail'],{target:'a'});
    f.flags.noReceipt=via.includes('before');
    await f.submit();
    f.erase('a');
    if(via==='focus')await f.focus();else await f.submit();
    assert.match(f.receipt(),/重新选择展示位置/);
    assert.equal(f.action.disabled,true);
    assert.equal(f.writes.length,1);
    f.flags.noReceipt=false;
    f.target('b');
    await f.focus();
    assert.equal(f.action.disabled,false);
    await f.submit();
    assert.deepEqual(f.writes.map(w=>w.file||w.dest),['pause','tail','b']);
    assert.deepEqual(f.get('b').draft.photos,f.writes.slice(0,2).map(w=>w.id));
  });
}

test('cancel after losing the paused destination never places anything',async t=>{
  const f=await setup(t,['pause','tail'],{target:'a'});
  await f.submit();f.erase('a');await f.focus();
  f.target('b');await f.button('stop').onclick();
  assert.match(f.receipt(),/已停止后续上传/);
  assert.ok(f.action.hidden);
  assert.equal(f.writes.length,1);
});

test('cancelled negative receipts stop prompting, but a late save still wins',async t=>{
  const f=await setup(t,['stop','tail']);
  f.flags.missing=true;await f.submit();
  assert.equal(f.action.textContent,'核对入库');
  f.flags.saving=true;await f.submit();
  assert.match(f.receipt(),/待核对/);
  f.flags.saving=false;await f.submit();await f.submit();
  assert.match(f.receipt(),/暂未查到记录/);
  assert.doesNotMatch(f.receipt(),/没有照片入库|待核对/);
  assert.ok(f.action.hidden&&f.row(0,'[data-swap]').hidden);
  f.db.push({id:f.writes[0].id,kind:'photo',draft:{title:'迟到'},live:null,rev:1});
  await f.focus();
  assert.match(f.receipt(),/已保存 1 张/);
  assert.equal(f.writes.length,1);
});

for(const offline of [true,false]){
  test('embedded close after deletion never preselects stale IDs, offline='+offline,async t=>{
    const f=await setup(t,['good','bad'],{embedded:true});
    f.erase(f.writes[0].id);
    f.flags.offline=offline;
    if(offline)await f.focus();
    await f.dialog.querySelector('[data-close]').onclick();
    assert.equal(f.done.length,1);
    assert.deepEqual(f.done[0][0],[]);
    assert.equal(f.done[0][4],offline);
  });
}

test('a pending arrangement retains its own revision through upload refresh and tab changes',async t=>{
  const {install}=browser(t);
  install('matchMedia',()=>({matches:true}));
  const {mountArrangement}=await import('../public/section-controls.js');
  const entries=records(),layout=entries[0];
  layout.rev=4;
  const remote={...layout,rev:5,live:{collections:['a']},draft:{collections:['a']}};
  const writes=[];
  install('fetch',async(url,opts)=>{
    if(opts.method==='GET')return Response.json({entries:[remote,...entries.slice(1)]});
    const change=JSON.parse(opts.body);
    writes.push(change);
    return Response.json({error:'其他窗口已修改，请刷新。'},{status:409});
  });
  const host=new Control(),nav=host.querySelector('.section-tabs'),bar=host.querySelector('.arrangement'),publish=new Control();
  publish.dataset.arrange='publish';bar.querySelectorAll=()=>[publish];host.querySelectorAll=()=>[];
  host.closest=()=>host;nav.addEventListener=()=>{};
  nav.children=['b','a'].map(id=>{const b=new Control();b.dataset.sectionId=id;return b});
  nav.nodes.set('[aria-pressed=true]',nav.children[1]);
  const mount=pending=>mountArrangement(host,entries,'theme',pending,()=>assert.fail('unexpected save'));
  const first=mount();
  host.querySelector('#section-visibility').onclick();
  await readUploadSnapshot(null,[],entries);
  assert.equal(entries[0].rev,5);
  const next=mount(first.pending());
  await publish.onclick();
  assert.equal(writes[0].rev,4);
  assert.deepEqual(writes[0].value.hidden,['a']);
  assert.ok(next.dirty());
  assert.match(bar.querySelector('[role=status]').textContent,/请刷新/);
  assert.deepEqual(entries[0],remote);
});

test('same titles, photo titles and counts: consistent identity in management, upload, deletion and publication',async t=>{
  const {dialogs}=browser(t);
  const entries=records().slice(0,3);
  const a=section('a','同名',['first']),b=section('b','同名',['second']);
  entries.push(a,b);
  const directory=sectionDirectory(entries),choices=destinationsFor(entries);
  const manager=themeManager({entries,themes:[entries[2]],active:'theme',selected:'b'});
  assert.ok(manager.markup.indexOf('data-section-id="b"')<manager.markup.indexOf('data-section-id="a"'));
  assert.match(manager.markup,/second\/thumb.*02 · <span data-count>1 幅/);
  assert.match(sectionOption(choices[1]),/风光 › 同名 · 02 · 1 幅/);
  assert.match(deletionImpact('second',entries).join(' '),/同名 · 02 · 1 幅/);
  const confirmed=confirmSectionRemoval(b,directory.get('b'));
  const modal=dialogs[0];
  assert.match(modal.innerHTML,/second\/thumb.*同名.*02 · 1 幅/);
  modal.querySelectorAll('button')[1].onclick();
  assert.match(modal.innerHTML,/02 · 1 幅/);
  modal.close();assert.equal(await confirmed,false);
  b.draft.title='新草稿';
  const groups=[b,a].map(r=>({id:r.id,title:'风光 › 同名',photos:[{title:'同一标题'}]}));
  const rows=publicationRows(groups,entries);
  assert.match(rows[0],/second\/thumb.*风光 › 同名.*02 · 1 幅/);
  assert.match(rows[1],/first\/thumb.*风光 › 同名.*01 · 1 幅/);
  assert.doesNotMatch(rows[0],/新草稿/);
  const projected=sectionDirectory(entries,[{id:'b',photos:['visible','new'],cover:'visible'}]);
  const {detail,thumb}=projected.get('b');
  assert.equal(detail,'02 · 2 幅');
  assert.equal(thumb,'visible');
  const [release]=publicationRows([{...groups[0],badge:{detail,thumb}}],[]);
  assert.match(release,/visible\/thumb.*风光 › 同名.*02 · 2 幅/);
});
