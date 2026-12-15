import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';
import {photoStateLabel} from '../public/library.js';
import {applyPlacementReceipt,readUploadSnapshot,resetMissingTarget,sectionReceipt,uploadSummary} from '../public/upload-dialog.js';
import {resolveReceipt,transfer,transferState} from '../public/upload-queue.js';

const root=fileURLToPath(new URL('../',import.meta.url));
test('rechecking a homepage module distinguishes deletion, removal and retained draft photos',()=>{
  const target={id:'module:gallery',kind:'module',name:'相册'};
  const order=['gone','outside','kept'];
  const items=order.map(id=>({photo:{id},state:{},li:{dataset:{}}}));
  const rows=[{id:'folio',draft:{modules:[{id:'gallery',photos:['kept']}] }},
    ...order.slice(1).map(id=>({id,kind:'photo',draft:{},live:null,inRelease:false}))];
  applyPlacementReceipt(items,target,sectionReceipt(target.id,order,rows,[target]));
  assert.deepEqual(items.map(i=>i.state.textContent),['已被删除','已移出所选位置 · 仅草稿','已加入草稿']);
  assert.equal(uploadSummary(items).saved.length,2);
  assert.throws(()=>sectionReceipt(target.id,order,rows,[]),err=>err.status===404&&err.facts.size===2);
});

test('photo upload, retry and draft placement through the HTTP service',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'lsxbio-upload-test-'));
  const socket=net.createServer();
  socket.listen(0,'127.0.0.1');
  await once(socket,'listening');
  const port=socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  const origin='http://127.0.0.1:'+port;
  let child,exited,cookie,firstId;
  async function stop(){if(child){child.kill();await exited;child=null}}
  t.after(async()=>{await stop();await rm(dir,{recursive:true,force:true})});
  async function start(){
    child=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...process.env,PORT:String(port),PORTFOLIO_DATA:dir,REMOTE_ADMIN_PORT:'0'},windowsHide:true,stdio:'ignore'});
    exited=once(child,'exit');
    let ready=false;
    for(let i=0;i<400&&!ready;i++){
      if(child.exitCode!==null)throw Error('Test server stopped during startup');
      try{ready=(await fetch(origin+'/api/catalog')).ok}catch{}
      if(!ready)await delay(100);
    }
    assert(ready);
    const password=(await readFile(path.join(dir,'admin-password.txt'),'utf8')).trim();
    const res=await fetch(origin+'/api/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({password})});
    assert.equal(res.status,200);cookie=res.headers.get('set-cookie').split(';')[0];
  }
  const upload=(bytes,id=randomUUID(),title='新作品')=>fetch(origin+'/api/admin/upload?title='+encodeURIComponent(title),
    {method:'POST',headers:{Cookie:cookie,Origin:origin,'X-Upload-Id':id},body:bytes});
  const entries=async()=>(await (await fetch(origin+'/api/admin?messages=none',{headers:{Cookie:cookie}})).json()).entries;
  const post=(route,value)=>fetch(origin+route,{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(value)});
  const media=path.join(dir,'media');
  const source=sharp({create:{width:96,height:64,channels:4,background:'#66995500'}});
  const png=await source.clone().png().toBuffer(),webp=await source.clone().webp().toBuffer();
  const rotated=await source.clone().jpeg().withMetadata({orientation:6}).toBuffer();
  await start();
  const sectionId=randomUUID();
  await t.test('collection creation reuses a request ID across simultaneous retries',async()=>{
    assert.equal((await entries()).some(r=>r.kind==='collection'),false);
    const value={creationId:sectionId,title:'新系列',photos:[],intro:'',cover:''};
    const results=await Promise.all([post('/api/admin/collections',value),post('/api/admin/collections',value)]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,201]);
    for(const result of results)assert.equal((await result.json()).id,value.creationId);
    assert.equal((await entries()).filter(r=>r.id===value.creationId).length,1);
  });
  await t.test('simultaneous retries share one original and draft, conflicting bytes are rejected',async()=>{
    firstId=randomUUID();const before=(await entries()).length;
    const responses=await Promise.all([upload(png,firstId),upload(png,firstId)]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,201]);
    for(const res of responses)assert.equal((await res.json()).entry.live,null);
    assert.equal((await entries()).length,before+1);
    assert.deepEqual(await readFile(path.join(media,firstId,'original')),png);
    assert.equal((await upload(webp,firstId)).status,409);
    const {data}=await sharp(path.join(media,firstId,'thumb.jpg')).raw().toBuffer({resolveWithObject:true});
    assert(data[0]>245&&data[1]>245&&data[2]>245,'transparent pixels are flattened onto white');
    assert.equal((await fetch(origin+'/media/'+firstId+'/thumb')).status,404);
    assert.equal((await fetch(origin+'/media/'+firstId+'/thumb',{headers:{Cookie:cookie}})).status,200);
  });
  await t.test('WebP and EXIF-rotated JPEG keep the original and correct viewing dimensions',async()=>{
    for(const [bytes,width,height] of [[webp,96,64],[rotated,64,96]]){
      const res=await upload(bytes);assert.equal(res.status,201);
      const {entry}=await res.json();assert.equal(entry.draft.width,width);assert.equal(entry.draft.height,height);
      assert.deepEqual(await readFile(path.join(media,entry.id,'original')),bytes);
      for(const size of ['thumb','cover','full']){
        const meta=await sharp(path.join(media,entry.id,size+'.jpg')).metadata();
        assert.equal(meta.width,width);assert.equal(meta.height,height);assert.equal(meta.format,'jpeg');
      }
    }
  });
  await t.test('empty, corrupt, truncated, GIF, animated WebP and 63 px files leave no drafts or partial originals',async()=>{
    const frameSize=64*64*3;
    const animated=await sharp(Buffer.concat([Buffer.alloc(frameSize,0),Buffer.alloc(frameSize,255)]),
      {raw:{width:64,height:128,channels:3,pageHeight:64}}).webp({delay:[100,100]}).toBuffer();
    assert.equal((await sharp(animated).metadata()).pages,2);
    const before=(await entries()).length,dirs=(await readdir(media)).sort();
    for(const bytes of [Buffer.alloc(0),Buffer.from('invalid'),rotated.subarray(0,Math.floor(rotated.length/2)),await source.clone().gif().toBuffer(),animated,await source.clone().resize(100,63).png().toBuffer()]){
      assert.equal((await upload(bytes)).status,422);
    }
    assert.equal((await entries()).length,before);assert.deepEqual((await readdir(media)).sort(),dirs);
  });
  await t.test('collection appends merge across tabs, preserve live content and tolerate retries',async()=>{
    const place=photos=>post('/api/admin/upload-placement',{destination:sectionId,photos});
    const {entry:cover}=await (await upload(png)).json();
    assert.equal((await post('/api/admin/entries/'+cover.id,{action:'publish',rev:cover.rev,value:cover.draft})).status,200);
    const {entry:initial}=await (await place([cover.id])).json();
    assert.equal(initial.draft.cover,cover.id);
    assert.equal((await post('/api/admin/entries/'+sectionId,{action:'publish',rev:initial.rev,value:initial.draft})).status,200);
    const collection=(await entries()).find(r=>r.id===sectionId);
    assert.deepEqual(collection.live.photos,[cover.id]);
    const secondId=(await (await upload(webp)).json()).id;
    const responses=await Promise.all([place([firstId]),place([secondId])]);
    assert.deepEqual(responses.map(r=>r.status),[200,200]);
    const saved=(await entries()).find(r=>r.id===collection.id);
    assert.deepEqual(saved.live,collection.live);assert.equal(saved.draft.cover,collection.draft.cover);
    assert.deepEqual(saved.draft.photos.slice(0,-2),collection.draft.photos);
    assert.deepEqual(new Set(saved.draft.photos.slice(-2)),new Set([firstId,secondId]));
    assert.equal((await (await place([firstId])).json()).entry.rev,saved.rev);
    const recoveredId=(await (await upload(png)).json()).id;
    const retry=(await (await place([recoveredId,secondId])).json()).entry;
    const anchor=retry.draft.photos.indexOf(secondId);
    assert.equal(retry.draft.photos[anchor-1],recoveredId);
    assert.deepEqual(retry.draft.photos.filter(id=>id!==recoveredId),saved.draft.photos);
    assert.equal((await place([randomUUID()])).status,400);
    assert.equal((await post('/api/admin/upload-placement',{destination:'module:m-removed',photos:[firstId]})).status,404);
  });
  await t.test('batch retries use existing selections only as anchors and respect moves and removals',async()=>{
    const batch=randomUUID();
    const place=(photos,order)=>post('/api/admin/upload-placement',{destination:sectionId,batch,photos,order});
    const [a,b,c,d,other]=await Promise.all([1,2,3,4,5].map(async()=> (await (await upload(webp)).json()).id));
    const {entry}=await (await place([a,c],[a,c])).json();
    const remove=await post('/api/admin/entries/'+sectionId,{action:'draft',rev:entry.rev,
      value:{...entry.draft,photos:entry.draft.photos.filter(id=>id!==a)}});
    assert.equal(remove.status,200);
    const retry=await (await place([b],[a,b,c])).json();
    assert.deepEqual(retry.order,[b,c]);
    assert.deepEqual(retry.entry.draft.photos.slice(-2),[b,c]);
    assert.ok(!retry.entry.draft.photos.includes(a));
    const next=await (await post('/api/admin/collections',{title:'移动目标',intro:'',photos:[],cover:''})).json();
    assert.equal((await post('/api/admin/upload-placement',{destination:next.id,photos:[a]})).status,200);
    const moved=await (await place([d],[a,b,c,d,other])).json();
    assert.deepEqual(moved.order,[b,c,d]);
    assert.deepEqual(moved.entry.draft.photos.slice(-3),[b,c,d]);
    assert.equal((await place([other],[b,c])).status,400);
    assert.equal((await place([other],[other,other])).status,400);
    // Simulate a missing first receipt, a second editor and a restarted server.
    await stop();await start();
    const replay=await (await place([a,c],[a,c])).json();
    assert.equal(replay.entry.rev,moved.entry.rev);
    assert.deepEqual(replay.order,[c]);
    assert.deepEqual(replay.entry.draft.photos,moved.entry.draft.photos);
    const owner=(await entries()).find(row=>row.id===next.id);
    assert.deepEqual(owner.draft.photos,[a]);
  });
  await t.test('lost upload responses can be checked without sending bytes or creating drafts',async()=>{
    const url=origin+'/api/admin/upload?id=';
    const check=id=>fetch(url+id,{headers:{Cookie:cookie}});
    const before=(await entries()).length;
    assert.equal((await fetch(url+firstId)).status,401);
    assert.equal((await check('bad')).status,400);
    assert.deepEqual(await (await check(randomUUID())).json(),{saving:false});
    const {entry}=await (await check(firstId)).json();
    assert.equal(entry.id,firstId);
    assert.equal((await entries()).length,before);
  });
  const uploadedItem=async()=>({photo:(await (await upload(png)).json()).entry,state:{},li:{dataset:{}}});
  await t.test('recover the same upload across placement and deletion using the actual read-only endpoints',async t=>{
    const request=globalThis.fetch;
    const submit=value=>request(origin+'/api/admin/upload-placement',{method:'POST',headers:{
      Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(value)});
    const local=await entries(),item=await uploadedItem(),key=item.photo.id;
    const lost=()=>({key,uncertain:true,li:{dataset:{}},state:{}});
    const reads=[];
    t.mock.method(globalThis,'fetch',(url,opts={})=>{
      assert.equal(opts.method||'GET','GET');
      reads.push(url);
      return request(origin+url,{...opts,headers:{Cookie:cookie}});
    });
    const pending=lost();
    await resolveReceipt(pending);
    assert.equal(transferState(pending),'saved');
    assert.equal((await submit({destination:sectionId,photos:[key]})).status,200);
    applyPlacementReceipt([pending],null,await readUploadSnapshot(null,[key],local));
    assert.ok(pending.owner&&pending.queued);
    assert.equal(local.find(r=>r.id===key).inRelease,true);
    const release=await (await request(origin+'/api/admin/publication',{headers:{Cookie:cookie}})).json();
    assert.ok(release.selection.groups.some(g=>g.id===sectionId&&g.photos.some(p=>p.id===key)));
    const url=origin+'/api/admin/publication/preview?'+new URLSearchParams({
      selectionVersion:release.selection.version,catalogVersion:release.selection.catalogVersion});
    const preview=()=>request(url,{headers:{Cookie:cookie}});
    assert.equal((await request(url)).status,401);
    assert.equal((await request(origin+'/api/admin/publication/preview',{headers:{Cookie:cookie}})).status,400);
    const projected=await (await preview()).json();
    assert.equal(projected.photos.length,release.selection.photos);
    assert.ok(projected.collections.find(c=>c.id===sectionId).photos.includes(key));
    assert.ok(!projected.photos.some(p=>local.some(r=>r.kind==='photo'&&r.id===p.id&&!r.live&&!r.inRelease)));
    const submitted=await (await request(origin+'/api/catalog')).json();
    assert.ok(!submitted.photos.some(p=>p.id===key));
    const fresh=await (await request(origin+'/api/admin?messages=none',{headers:{Cookie:cookie}})).json();
    assert.deepEqual(fresh.entries,local);
    const deletion=await request(origin+'/api/admin/entries/'+key,{method:'DELETE',
      headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({rev:pending.photo.rev})});
    assert.equal(deletion.status,200);
    assert.equal((await preview()).status,409);
    const interrupted=lost();
    await resolveReceipt(interrupted);
    assert.equal(transferState(interrupted),'deleted');
    applyPlacementReceipt([pending],null,await readUploadSnapshot(null,[key],local));
    assert.equal(transferState(pending),'deleted');
    assert.ok(!local.some(r=>r.id===key));
    assert.equal(reads.length,4);
  });
  await t.test('library-only recheck preserves another editor’s pick after the initial section disappeared',async()=>{
    const moved=await uploadedItem(),draft=await uploadedItem(),items=[moved,draft];
    const order=items.map(i=>i.photo.id),missing=randomUUID();
    const other={id:sectionId,kind:'section',name:'山水 › 山谷',pendingPreview:true};
    moved.placed=missing;
    const before=await entries();
    assert.throws(()=>sectionReceipt(missing,order,before,[other]),error=>{
      resetMissingTarget(items,missing,error.facts);
      return error.status===404;
    });
    assert.equal(moved.state.textContent,'已入库');
    assert.equal((await post('/api/admin/upload-placement',{destination:sectionId,photos:[order[0]]})).status,200);
    const snapshot=await entries();
    applyPlacementReceipt(items,null,sectionReceipt(null,order,snapshot,[other]));
    assert.equal(moved.state.textContent,'保留在「山水 › 山谷」 · 待发布');
    assert.ok(moved.skipped&&moved.queued);
    assert.ok(!draft.queued&&!draft.skipped);
    const {selection}=await (await fetch(origin+'/api/admin/publication',{headers:{Cookie:cookie}})).json();
    assert.ok(selection.groups.some(g=>g.id===sectionId&&g.photos.some(p=>p.id===order[0])));
    assert.deepEqual(await entries(),snapshot);
  });
  await t.test('a removed photo is neither saved nor retryable, including a partly deleted batch',async()=>{
    const items=[await uploadedItem(),await uploadedItem()],order=items.map(i=>i.photo.id);
    const target={id:sectionId,kind:'section',name:'山谷',pendingPreview:true};
    const placement=await (await post('/api/admin/upload-placement',{destination:sectionId,photos:order})).json();
    applyPlacementReceipt(items,target,placement);
    for(const [index,id] of order.entries()){
      const {rev}=(await entries()).find(row=>row.id===id);
      const result=await fetch(origin+'/api/admin/entries/'+id,{method:'DELETE',
        headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({rev})});
      assert.equal(result.status,200);
      const receipt=sectionReceipt(sectionId,order,await entries(),[target]);
      applyPlacementReceipt(items,target,receipt);
      const summary=uploadSummary(items);
      assert.deepEqual(summary.saved.map(i=>i.photo.id),order.slice(index+1));
      assert.equal(summary.deleted,index+1);
      assert.equal(summary.remaining,0);
      assert.equal(items[index].state.textContent,'已被删除');
      assert.ok(!items[index].queued&&!items[index].placed);
      await transfer(items,{signal:new AbortController().signal,send:()=>assert.fail('re-upload'),failed:()=>assert.fail('retry')});
    }
  });
  await t.test('finishing a partial upload by removing a bad file detects a deleted section without writing again',async()=>{
    const themeId=(await entries()).find(r=>r.kind==='theme').id;
    const value={title:'中途删除',intro:'',themeId,photos:[],cover:''};
    const {id}=await (await post('/api/admin/collections',value)).json();
    const row=(await entries()).find(r=>r.id===id);
    assert.equal((await post('/api/admin/entries/'+id,{action:'publish',rev:row.rev,value})).status,200);
    const item=await uploadedItem(),photos=[item.photo.id];
    assert.equal((await upload(Buffer.from('bad image'))).status,422);
    const placed=await (await post('/api/admin/upload-placement',{destination:id,batch:randomUUID(),photos,order:photos})).json();
    applyPlacementReceipt([item],{id},placed);
    assert.equal(item.state.textContent,'待发布');
    const removed=await fetch(origin+'/api/admin/collections/'+id,{method:'DELETE',
      headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({rev:placed.entry.rev})});
    assert.equal(removed.status,200);
    const snapshot=await entries(),options=[{id:sectionId,kind:'section',pendingPreview:true}];
    assert.throws(()=>sectionReceipt(id,photos,snapshot,options),err=>err.status===404&&err.destinations===options);
    resetMissingTarget([item],id);
    assert.equal(item.state.textContent,'已入库');
    assert.equal(item.queued,false);
    const saved=snapshot.find(r=>r.id===item.photo.id);
    assert.equal(saved.live,null);assert.equal(saved.inRelease,false);
    assert.deepEqual(await entries(),snapshot);
  });
  await t.test('a retry distinguishes a hidden photo, a visible photo and a new pending photo in the same section',async()=>{
    const themeId=(await entries()).find(r=>r.kind==='theme').id;
    const value={title:'核对状态',intro:'',themeId,photos:[],cover:''};
    const {id}=await (await post('/api/admin/collections',value)).json();
    const items=[await uploadedItem(),await uploadedItem(),await uploadedItem()];
    const order=items.map(i=>i.photo.id),batch=randomUUID();
    const place=async(photos,order)=> (await post('/api/admin/upload-placement',{destination:id,batch,photos,order})).json();
    const first=await place(order.slice(0,2),order.slice(0,2));
    const publishPhotos=items.slice(0,2).map(({photo})=>({id:photo.id,rev:photo.rev}));
    assert.equal((await post('/api/admin/entries/'+id,{action:'publish',rev:first.entry.rev,value:first.entry.draft,publishPhotos})).status,200);
    const a=(await entries()).find(r=>r.id===order[0]);
    assert.equal((await post('/api/admin/entries/'+a.id,{action:'hide',value:a.draft,rev:a.rev})).status,200);
    const retry=await place([order[2]],order);
    assert.deepEqual(retry.entry.live.photos,order.slice(0,2));
    const target={id,kind:'section',pendingPreview:true};
    applyPlacementReceipt(items,target,retry);
    assert.ok(items[0].offPreview);
    const snapshot=await entries();
    const receipt=sectionReceipt(id,order,snapshot,[target]);
    applyPlacementReceipt(items,target,receipt);
    assert.deepEqual(items.map(i=>i.state.textContent),['未在预览','已在预览','待发布']);
    assert.deepEqual(items.map(i=>i.queued),[false,false,true]);
    const catalog=await (await fetch(origin+'/api/catalog')).json();
    assert.deepEqual(catalog.collections.find(c=>c.id===id).photos,[order[1]]);
    const {selection}=await (await fetch(origin+'/api/admin/publication',{headers:{Cookie:cookie}})).json();
    assert.deepEqual(selection.groups.find(g=>g.id===id).photos.map(p=>p.id),[order[2]]);
  });
  await t.test('a deleted destination resets the full upload and both photos enter the replacement release',async()=>{
    const themeId=(await entries()).find(r=>r.kind==='theme').id;
    const initial={title:'临时目标',intro:'',themeId,photos:[],cover:''};
    const {id}=await (await post('/api/admin/collections',initial)).json();
    const row=(await entries()).find(r=>r.id===id);
    assert.equal((await post('/api/admin/entries/'+id,{rev:row.rev,action:'publish',value:initial})).status,200);
    const saved=[await uploadedItem(),await uploadedItem()],batch=randomUUID();
    const place=(destination,items)=>post('/api/admin/upload-placement',{batch,destination,
      photos:items.filter(i=>!i.placed&&!i.skipped).map(i=>i.photo.id),order:items.map(i=>i.photo.id)});
    const first=await (await place(id,[saved[0]])).json();
    applyPlacementReceipt([saved[0]],{id},first);
    assert.equal(saved[0].state.textContent,'待发布');
    assert.equal((await fetch(origin+'/api/admin/collections/'+id,{method:'DELETE',
      headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({rev:first.entry.rev})})).status,200);
    assert.equal((await place(id,saved)).status,404);
    resetMissingTarget(saved,id);
    assert.ok(saved.every(i=>!i.queued&&!i.placed&&i.state.textContent==='已入库'));
    const result=await (await place(sectionId,saved)).json();
    applyPlacementReceipt(saved,{id:sectionId},result);
    assert.ok(saved.every(i=>i.queued&&i.state.textContent==='待发布'));
    const {selection}=await (await fetch(origin+'/api/admin/publication',{headers:{Cookie:cookie}})).json();
    const queue=selection.groups.find(g=>g.id===sectionId).photos.map(p=>p.id);
    assert.deepEqual(queue.slice(-2),saved.map(i=>i.photo.id));
    assert.equal(selection.groups.some(g=>g.id===id),false);
  });
  await t.test('a competing editor keeps their pick and does not block the rest of the batch',async()=>{
    const items=[await uploadedItem(),await uploadedItem(),await uploadedItem()];
    const [a,b,c]=items.map(i=>i.photo.id);
    const other=await (await post('/api/admin/collections',{title:'其他位置',intro:'',photos:[b],cover:b})).json();
    const request={destination:sectionId,photos:[a,b,c]};
    assert.equal((await post('/api/admin/upload-placement',request)).status,409);
    const batch={...request,batch:randomUUID(),order:[a,b,c]};
    const result=await (await post('/api/admin/upload-placement',batch)).json();
    assert.deepEqual(result.order,[a,c]);
    assert.deepEqual(result.entry.draft.photos.slice(-2),[a,c]);
    assert.equal(result.conflicts[b],'其他位置');
    assert.ok(!result.entry.draft.photos.includes(b));
    applyPlacementReceipt(items,{id:sectionId},result);
    assert.deepEqual(items.map(i=>i.state.textContent),['待发布','保留在「其他位置」','待发布']);
    const owner=(await entries()).find(r=>r.id===other.id);
    assert.deepEqual(owner.draft.photos,[b]);
    assert.equal((await post('/api/admin/entries/'+other.id,{rev:owner.rev,action:'draft',
      value:{...owner.draft,photos:[],cover:''}})).status,200);
    const replay=await (await post('/api/admin/upload-placement',batch)).json();
    assert.equal(replay.entry.rev,result.entry.rev);
    assert.deepEqual(replay.order,[a,c]);
  });
  await t.test('guest access to all three renditions follows publish and hide actions',async()=>{
    const res=await upload(png);let {entry}=await res.json();
    for(const action of ['draft','publish','hide']){
      const edit=await post('/api/admin/entries/'+entry.id,{action,rev:entry.rev,value:entry.draft});
      assert.equal(edit.status,200);entry=(await edit.json()).entries[0];
      for(const variant of ['thumb','cover','full']){
        const guest=await fetch(origin+'/media/'+entry.id+'/'+variant,{method:'HEAD'});
        assert.equal(guest.status,action==='publish'?200:404);
      }
    }
    assert.deepEqual(await readFile(path.join(media,entry.id,'original')),png);
  });
  await t.test('saved drafts and upload receipts survive a server restart',async()=>{
    await stop();await start();const before=(await entries()).length;
    assert.equal((await upload(png,firstId)).status,200);assert.equal((await entries()).length,before);
    assert.deepEqual(await readFile(path.join(media,firstId,'original')),png);
    assert.equal((await fetch(origin+'/api/admin/upload',{method:'POST',headers:{Origin:origin},body:png})).status,401);
  });
  await t.test('checked uploads detect renamed originals after restart and simultaneous copies, but allow explicit copies',async()=>{
    const checked=(body,id)=>fetch(origin+'/api/admin/upload?title=renamed',{
      method:'POST',headers:{Cookie:cookie,Origin:origin,'X-Upload-Id':id,'X-Check-Duplicate':'1'},body});
    const id=randomUUID();
    const earlier=await checked(png,id);
    assert.equal(earlier.status,409);assert.equal((await earlier.json()).code,'duplicate');
    assert.ok(!(await entries()).some(e=>e.id===id));
    assert.equal((await upload(png,id)).status,201);
    assert.equal((await checked(png,id)).status,200);
    const bytes=await source.clone().resize(105,87).png().toBuffer();
    const before=(await entries()).length;
    const both=await Promise.all([checked(bytes,randomUUID()),checked(bytes,randomUUID())]);
    assert.deepEqual(both.map(r=>r.status).sort(),[201,409]);
    assert.equal((await entries()).length,before+1);
  });
  await t.test('section deletion checks revision, preserves photos and clears layout, picks and captions',async()=>{
    const read=async id=>(await entries()).find(row=>row.id===id);
    const remove=(id,rev,session=cookie)=>fetch(origin+'/api/admin/collections/'+id,{
      method:'DELETE',headers:{Cookie:session,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({rev})
    });
    const create=async()=> (await (await post('/api/admin/collections',{title:'删除测试',intro:'',photos:[],cover:''})).json()).id;
    const empty=await create();
    assert.equal((await remove(empty,1,'')).status,401);
    assert.equal((await remove(empty,1)).status,200);
    assert.equal(await read(empty),undefined);
    const id=await create();
    const photo=(await (await upload(png)).json()).entry;
    const section=await read(id);
    assert.equal((await post('/api/admin/entries/'+id,{action:'publish',rev:section.rev,
      value:{...section.draft,photos:[photo.id]},publishPhotos:[{id:photo.id,rev:photo.rev}]})).status,200);
    const folio=await read('folio');
    const value={...folio.draft,heroOrder:[id],sectionCaptions:{[id]:{subtitle:'子版块配文'}}};
    assert.equal((await post('/api/admin/entries/folio',{action:'draft',rev:folio.rev,value})).status,200);
    const other=(await (await upload(png)).json()).entry;
    assert.equal((await post('/api/admin/upload-placement',{destination:id,photos:[other.id]})).status,200);
    assert.equal((await remove(photo.id,1)).status,404);
    assert.equal((await remove(id,section.rev)).status,409);
    const comment=await post('/api/comments?photo='+photo.id,{body:'删除子版块后保留此留言'});
    assert.equal(comment.status,201);
    const snapshot=await read(photo.id);
    assert.equal(snapshot.siteStatus,'preview');
    assert.equal((await remove(id,(await read(id)).rev)).status,200);
    assert.equal(await read(id),undefined);
    assert.equal(JSON.stringify([await read('layout'),await read('folio')]).includes(id),false);
    assert.deepEqual(await read(photo.id),snapshot);
    const pending=await (await fetch(origin+'/api/admin/messages?status=pending',{headers:{Cookie:cookie}})).json();
    assert.ok(pending.messages.some(m=>m.photo===photo.id&&m.body==='删除子版块后保留此留言'));
    assert.deepEqual(await readFile(path.join(media,photo.id,'original')),png);
    assert.equal((await post('/api/admin/upload-placement',{destination:sectionId,photos:[other.id]})).status,200);
  });
  await t.test('deletion cleans only the selected photo from storage, published and draft references',async()=>{
    const {entry}=await (await upload(png)).json(),id=entry.id;
    const route='/api/admin/entries/'+id;
    const del=(target,rev,session=cookie)=>fetch(origin+'/api/admin/entries/'+target,{
      method:'DELETE',headers:{Cookie:session,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({rev})
    });
    assert.equal((await del(id,entry.rev,'')).status,401);
    assert.equal((await del('folio',1)).status,400);
    assert.equal((await post(route,{action:'publish',rev:entry.rev,value:entry.draft})).status,200);
    const current=await entries(),photo=current.find(r=>r.id===id),folio=current.find(r=>r.id==='folio');
    const other=(await (await upload(png)).json()).entry;
    assert.equal((await post('/api/admin/entries/'+other.id,{action:'publish',rev:other.rev,value:other.draft})).status,200);
    const series=(await (await post('/api/admin/collections',{title:'删除测试',intro:'',photos:[id,other.id],cover:id})).json()).id;
    const seriesRow=(await entries()).find(r=>r.id===series);
    assert.equal((await post('/api/admin/entries/'+series,{rev:seriesRow.rev,value:seriesRow.draft,action:'publish'})).status,200);
    const module={id:'m-delete-test',layout:'grid',intro:'',title:'测试模块',photos:[other.id,id]};
    const value={...folio.draft,heroImage:id,modules:[module],moduleOrder:[module.id]};
    value.plates[0]={...value.plates[0],image:id};
    assert.equal((await post('/api/admin/entries/folio',{action:'publish',rev:folio.rev,value})).status,200);
    const saved=(await entries()).find(r=>r.id==='folio');
    assert.equal((await post('/api/admin/entries/folio',{action:'draft',rev:saved.rev,value:{...value,removedModules:['hero'],modules:[],moduleOrder:[]}})).status,200);
    const thumb=origin+'/media/'+id+'/thumb',tag=(await fetch(thumb,{method:'HEAD'})).headers.get('etag');
    assert.ok(tag);assert.equal((await fetch(thumb,{headers:{'If-None-Match':tag}})).status,304);
    assert.equal((await del(id,entry.rev)).status,409);
    assert.equal((await del(id,photo.rev)).status,200);
    assert.equal((await del(id,photo.rev)).status,200);
    assert.equal((await fetch(thumb,{headers:{'If-None-Match':tag}})).status,404);
    assert.ok(!(await readdir(media)).includes(id));
    assert.ok((await readdir(media)).includes(other.id));
    const after=await entries(),changed=after.find(r=>r.id==='folio'),collection=after.find(r=>r.id===series);
    assert.ok(!after.some(r=>r.id===id));
    assert.ok(!JSON.stringify([changed,collection]).includes(id));
    assert.deepEqual(collection.live.photos,[other.id]);assert.equal(collection.draft.cover,other.id);
    assert.deepEqual(changed.live.modules[0].photos,[other.id]);assert.deepEqual(changed.draft.modules,[]);
    assert.deepEqual(changed.draft.removedModules,['hero']);assert.equal(changed.live.plates[0].visible,false);
    assert.equal((await post('/api/admin/entries/folio',{rev:changed.rev,action:'draft',value:{...changed.draft,removedModules:[]}})).status,200);
    await stop();await start();
    assert.equal((await upload(png,id)).status,409);
  });
  await t.test('dense homepage saves and publishes with one confirmation per distinct draft photo',async()=>{
    const photos=[];
    for(let i=0;i<85;i++){
      const response=await upload(png);
      assert.equal(response.status,201);
      photos.push((await response.json()).entry);
    }
    const ids=photos.map(p=>p.id);
    const modules=Array.from({length:60},(_,i)=>({id:'m-test-'+i,title:'相册 '+i,intro:'',layout:'grid',photos:ids}));
    const current=(await entries()).find(r=>r.id==='folio');
    const value={...current.draft,heroImage:'',secondHeroImage:'',thirdHeroImage:'',modules,moduleOrder:modules.map(m=>m.id),hiddenModules:[],textStyles:{}};
    const route='/api/admin/entries/folio';
    const draft={action:'draft',rev:current.rev,value};
    assert(Buffer.byteLength(JSON.stringify(draft))>196608);
    assert.equal((await post(route,draft)).status,200);
    const saved=(await entries()).find(r=>r.id==='folio');
    assert.deepEqual(saved.draft.modules,modules);
    const publish={action:'publish',rev:saved.rev,value,publishPhotos:photos.map(p=>({id:p.id,rev:p.rev}))};
    assert.equal((await post(route,{...publish,publishPhotos:publish.publishPhotos.slice(1)})).status,409);
    assert.equal((await post(route,publish)).status,200);
    const catalog=await (await fetch(origin+'/api/catalog')).json();
    assert.deepEqual(catalog.folio.modules,modules);
  });
  await t.test('linked rename only changes the chosen title, with draft isolation and version checks',async()=>{
    const read=async id=>(await entries()).find(r=>r.id===id);
    const rename=(entry,title,stage)=>post('/api/admin/entries/'+entry.id,{rev:entry.rev,action:'rename',title,stage});
    const home=await read('folio'),theme=await read(home.live.plates.find(card=>card.visible).target);
    const section=await read(sectionId);
    assert.equal((await rename(home,'错目标','draft')).status,400);
    assert.equal((await rename(theme,'   ','draft')).status,400);
    assert.equal((await rename(theme,'长'.repeat(33),'publish')).status,400);
    assert.equal((await rename(theme,'新主题','draft')).status,200);
    assert.equal((await rename(theme,'过期的修改','publish')).status,409);
    const saved=await read(theme.id);
    assert.equal(saved.draft.title,'新主题');
    assert.deepEqual(saved.live,theme.live);
    assert.equal((await rename(saved,'新主题','publish')).status,200);
    assert.deepEqual(await read(sectionId),section);
    const {entry:pending}=await (await upload(png)).json();
    assert.equal((await post('/api/admin/upload-placement',{destination:sectionId,photos:[pending.id]})).status,200);
    const withPending=await read(sectionId);
    assert.ok(!withPending.live.photos.includes(pending.id));
    assert.equal((await rename(withPending,'新子版块名','publish')).status,200);
    const renamed=await read(sectionId);
    assert.deepEqual(renamed.draft,{...withPending.draft,title:'新子版块名'});
    assert.deepEqual(renamed.live,{...withPending.live,title:'新子版块名'});
    assert.equal((await read(pending.id)).live,null);
    const catalog=await (await fetch(origin+'/api/catalog')).json();
    assert.equal(catalog.themes.find(t=>t.id===theme.id).title,'新主题');
    assert.equal(catalog.collections.find(c=>c.id===sectionId).title,'新子版块名');
    assert.deepEqual(await read('folio'),home);
    const created=await (await post('/api/admin/collections',{title:'仅草稿',intro:'',photos:[],cover:'',themeId:theme.id})).json();
    const unpublished=await read(created.id);
    assert.equal((await rename(unpublished,'仍是草稿','publish')).status,409);
    assert.equal((await rename(unpublished,'仍是草稿','draft')).status,200);
    assert.equal((await read(created.id)).live,null);
  });
  await t.test('theme order and visibility have scoped draft and preview saves independent of content',async()=>{
    const read=async id=>(await entries()).find(r=>r.id===id);
    const catalog=async()=>(await (await fetch(origin+'/api/catalog')).json()).collections;
    const themes=(await entries()).filter(r=>r.kind==='theme').slice(-2).map(t=>t.id);
    const [themeId,other]=themes;
    const save=async(id,action,patch={})=>{
      const row=await read(id);
      return post('/api/admin/entries/'+id,{rev:row.rev,action,value:{...row.draft,...patch}});
    };
    const create=async(themeId,title)=>{
      const r=await post('/api/admin/collections',{themeId,title,intro:'',photos:[],cover:''});
      const {id}=await r.json();
      assert.equal((await save(id,'publish')).status,200);
      return id;
    };
    const a=await create(themeId,'甲'),x=await create(other,'丙'),b=await create(themeId,'乙');
    const arrange=async(themeId,order,hidden,stage='publish',rev)=>post('/api/admin/entries/layout',{
      action:'arrange',stage,rev:rev??(await read('layout')).rev,themeId,value:{order,hidden}
    });
    const {entry:pending}=await (await upload(png)).json();
    const placement=await (await post('/api/admin/upload-placement',{destination:a,photos:[pending.id]})).json();
    assert.ok(placement.queuedPhotos.includes(pending.id));
    assert.equal(photoStateLabel(await read(pending.id)),'待发布');
    const original=await read(a);
    const stale=(await read('layout')).rev;
    assert.equal((await arrange(other,[x],[x],'draft')).status,200);
    assert.equal((await arrange(themeId,[b,a],[],'publish',stale)).status,409);
    for(const order of [[a,x],[b,b],[b],[a,b,x]]){
      assert.equal((await arrange(themeId,order,[])).status,409);
    }
    assert.equal((await arrange(themeId,[a,b],[x])).status,409);
    const shown=async()=>(await catalog()).map(c=>c.id).filter(id=>[a,b,x].includes(id));
    assert.equal((await arrange(themeId,[b,a],[a],'draft')).status,200);
    assert.equal(photoStateLabel(await read(pending.id)),'待发布');
    assert.deepEqual(await shown(),[a,x,b]);
    assert.equal((await arrange(themeId,[b,a],[a])).status,200);
    assert.deepEqual(await shown(),[b,x]);
    assert.ok(!(await read('layout')).draft.collections.includes(x));
    const queued=async()=>(await (await fetch(origin+'/api/admin/publication',{headers:{Cookie:cookie}})).json()).selection.groups.some(g=>g.id===a);
    assert.equal(await queued(),false);
    assert.equal(photoStateLabel(await read(pending.id)),'仅草稿');
    const restored=await arrange(themeId,[b,a],[]);
    assert.equal(restored.status,200);
    assert.ok((await restored.json()).queuedPhotos.includes(pending.id));
    assert.equal(photoStateLabel(await read(pending.id)),'待发布');
    assert.deepEqual(await shown(),[b,x,a]);
    assert.equal(await queued(),true);
    assert.equal((await read(pending.id)).live,null);
    assert.deepEqual(await read(a),original);
    assert.equal((await save(b,'draft',{themeId:other})).status,200);
    assert.equal((await arrange(themeId,[b,a],[])).status,409);
    assert.equal((await arrange(other,[x,b],[])).status,409);
    assert.equal((await save(b,'publish')).status,200);
    assert.equal((await arrange(other,[x,b],[])).status,200);
    assert.deepEqual(await shown(),[x,b,a]);
  });
  await t.test('home cards reject target-only swaps, move intact and allow an unassigned theme with its own cover',async()=>{
    const route='/api/admin/entries/folio';
    const home=async()=>(await entries()).find(r=>r.id==='folio');
    const original=await home();
    const save=(rev,value)=>post(route,{rev,action:'draft',value});
    for(const group of ['plates','details']){
      const value=structuredClone(original.draft);
      const a=value.plates[0],b=value[group][1];
      [a.target,b.target]=[b.target,a.target];
      assert.equal((await save(original.rev,value)).status,409);
    }
    assert.deepEqual(await home(),original);
    const plates=original.draft.plates.toReversed();
    assert.equal((await save(original.rev,{plates})).status,200);
    const moved=await home();
    assert.deepEqual(moved.draft.plates,plates);
    assert.deepEqual(moved.draft.details,original.draft.details);
    const target=randomUUID(),title='山间晨光与傍晚的河谷风景摄影作品系列';
    assert.equal((await post('/api/admin/themes',{creationId:target,title,intro:''})).status,201);
    const details=structuredClone(moved.draft.details);
    details[0].target=target;
    assert.equal((await save(moved.rev,{details})).status,409);
    const {entry:cover}=await (await upload(png,randomUUID(),'新主题配图')).json();
    const image=cover.id;
    Object.assign(details[0],{title,image,caption:''});
    assert.equal((await save(moved.rev,{details})).status,200);
    const updated=await home();
    assert.deepEqual(updated.draft.details,details);
    assert.deepEqual(updated.draft.plates,plates);
    assert.deepEqual(updated.live,original.live);
  });
});
