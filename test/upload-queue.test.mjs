import test from 'node:test';
import assert from 'node:assert/strict';
import {checkFiles,transfer,uploadPhoto} from '../public/upload-queue.js';

const file=(data,name=data+'.jpg')=>new File([data],name,{type:'image/jpeg'});
const callbacks=()=>({signal:new AbortController().signal,progress(){},saved(){},failed(){}});

test('equal bytes are skipped across additions, different same-name files remain selectable',async()=>{
  const a=file('abcd','a.jpg'),b=file('abce','a.jpg'),c=file('abcd','copy.jpg');
  const {accepted,duplicates}=await checkFiles([a,b,c,a]);
  assert.deepEqual(accepted.map(item=>item.file),[a,b]);
  assert.deepEqual(duplicates,[c,a]);
  assert.equal((await checkFiles([c],[a])).accepted.length,0);
  assert.equal((await checkFiles([c],[])).accepted.length,1);
});

test('pause during transfer resumes the interrupted file with the same id and skips completed photos',async()=>{
  const {accepted:items}=await checkFiles([file('1'),file('2'),file('3')]);
  const pause=new AbortController(),sent=[];
  const send=async(f,id,report,signal)=>{
    sent.push(id);
    if(sent.length===2){pause.abort();signal.throwIfAborted()}
    return {id};
  };
  await transfer(items,{...callbacks(),signal:pause.signal,send});
  assert.deepEqual(sent,items.slice(0,2).map(i=>i.key));
  assert.equal(items[0].photo.id,items[0].key);
  assert.equal(items[1].photo,undefined);
  await transfer(items,{...callbacks(),send});
  assert.deepEqual(sent,[items[0].key,items[1].key,items[1].key,items[2].key]);
});

test('cancelling during server processing keeps its receipt and does not start further uploads',async()=>{
  const {accepted:items}=await checkFiles([file('1'),file('2')]);
  const stop=new AbortController(),saved=[];
  await transfer(items,{...callbacks(),signal:stop.signal,saved:item=>saved.push(item.photo.id),
    send:async(f,id)=>{stop.abort();return {id}}});
  assert.deepEqual(saved,[items[0].key]);
  assert.equal(items[1].photo,undefined);
});

test('a stop after the last byte waits briefly for the receipt and resumes without duplicating the original',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let req,aborts=0;
  const original=globalThis.XMLHttpRequest;
  t.after(()=>{if(original)globalThis.XMLHttpRequest=original;else delete globalThis.XMLHttpRequest});
  globalThis.XMLHttpRequest=class {
    constructor(){this.upload={};req=this}
    open(){}
    setRequestHeader(){}
    send(f){this.upload.onprogress({loaded:f.size});this.upload.onload()}
    abort(){aborts++;this.onabort();this.onloadend()}
    finish(id){this.status=201;this.response={entry:{id}};this.onload();this.onloadend()}
  };
  const stop=new AbortController();
  const quick=uploadPhoto(file('1'),'immediate',()=>{},stop.signal);
  stop.abort();t.mock.timers.tick(300);req.finish('immediate');
  assert.deepEqual(await quick,{id:'immediate'});
  t.mock.timers.tick(2000);assert.equal(aborts,0);
  const {accepted:items}=await checkFiles([file('a'),file('b')]);
  const pause=new AbortController();
  const stalled=transfer(items,{...callbacks(),signal:pause.signal});
  pause.abort();t.mock.timers.tick(1499);assert.equal(aborts,0);
  t.mock.timers.tick(1);await stalled;
  assert.equal(aborts,1);assert.equal(items[0].uncertain,true);
  assert.equal(items[1].photo,undefined);
  const sent=[],checked=[];
  await transfer(items,{...callbacks(),lookup:async id=>{checked.push(id);return {id}},
    send:async(f,id)=>{sent.push(id);return {id}}});
  assert.deepEqual(checked,[items[0].key]);assert.deepEqual(sent,[items[1].key]);
  assert.ok(items.every(i=>i.photo.id===i.key&&!i.uncertain));
  const timed=uploadPhoto(file('c'),'timeout',()=>{},new AbortController().signal);
  t.mock.timers.tick(90000);
  await assert.rejects(timed,{uncertain:true});assert.equal(aborts,2);
});

test('a failed receipt check never sends another copy and a missing receipt reuses the original key',async()=>{
  const {accepted:items}=await checkFiles([file('a')]);
  items[0].uncertain=true;
  const sent=[];
  const send=async(f,id)=>{sent.push(id);return {id}};
  await transfer(items,{...callbacks(),send,lookup:async()=>{throw Error('offline')}});
  assert.ok(items[0].uncertain);assert.deepEqual(sent,[]);
  await transfer(items,{...callbacks(),send,lookup:async()=>undefined});
  assert.deepEqual(sent,[items[0].key]);
});

test('only a replacement is sent after a corrupt file is rejected, retaining its batch position',async()=>{
  const {accepted:items}=await checkFiles([file('a'),file('bad'),file('b')]);
  const sent=[];
  const send=async(f,id)=>{
    sent.push(f.name);
    if(f.name==='bad.jpg')throw Object.assign(Error('bad'),{status:422});
    return {id};
  };
  await transfer(items,{...callbacks(),send});
  assert.equal(items[1].problem,'图片无效');
  await transfer(items,{...callbacks(),send});assert.equal(sent.length,3);
  const key=items[1].key;
  items[1]=(await checkFiles([file('fixed')])).accepted[0];
  assert.notEqual(items[1].key,key);
  await transfer(items,{...callbacks(),send});
  assert.deepEqual(sent,['a.jpg','bad.jpg','b.jpg','fixed.jpg']);
  assert.deepEqual(items.map(item=>item.photo.id),items.map(item=>item.key));
});

test('a library duplicate is excluded from automatic retries unless a copy is explicitly chosen',async()=>{
  const {accepted:items}=await checkFiles([file('copy')]);
  let attempts=0;
  const send=async(f,id,report,signal,allowCopy)=>{
    attempts++;
    if(!allowCopy)throw Object.assign(Error('已有原件'),{status:409,code:'duplicate'});
    return {id};
  };
  await transfer(items,{...callbacks(),send});
  assert.equal(items[0].duplicate,'已有原件');
  await transfer(items,{...callbacks(),send});assert.equal(attempts,1);
  Object.assign(items[0],{problem:'',duplicate:'',allowCopy:true});
  await transfer(items,{...callbacks(),send});assert.equal(attempts,2);
  assert.equal(items[0].photo.id,items[0].key);
});

test('offline or expired login stops the queue, leaving remaining files ready to retry',async()=>{
  for(const status of [undefined,401,429]){
    const {accepted:items}=await checkFiles([file('a'),file('b')]);
    let failed=0;
    await transfer(items,{...callbacks(),failed:()=>failed++,send:async()=>{throw Object.assign(Error(),{status})}});
    assert.equal(failed,1);
    assert.ok(items.every(i=>!i.problem&&!i.photo));
  }
});
