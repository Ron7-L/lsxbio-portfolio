import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';

test('homepage and individual photo feeds respect publication, moderation, reporting and posting switches',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'lsx-guestbook-'));
  const listener=createServer().listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port=listener.address().port,origin='http://127.0.0.1:'+port;
  await new Promise(resolve=>listener.close(resolve));
  const child=spawn(process.execPath,['server.mjs'],{
    cwd:fileURLToPath(new URL('../',import.meta.url)),windowsHide:true,stdio:'ignore',
    env:{...process.env,PORT:String(port),PORTFOLIO_DATA:dir,REMOTE_ADMIN_PORT:'0'}
  });
  const exited=once(child,'exit');
  t.after(async()=>{
    if(child.exitCode===null)child.kill();
    await exited;
    await rm(dir,{recursive:true,force:true,maxRetries:3});
  });
  const get=route=>fetch(origin+route).then(r=>r.json());
  const post=(route,body,cookie='')=>fetch(origin+route,{method:'POST',
    headers:{'Content-Type':'application/json',Origin:origin,Cookie:cookie},body:JSON.stringify(body)});
  let catalog;
  for(let i=0;i<250&&!catalog;i++){
    if(child.exitCode!==null)throw Error('Server stopped during startup');
    try{catalog=await get('/api/catalog')}catch{await delay(100)}
  }
  const [one,two]=catalog.photos;
  const home='/api/comments',single=home+'?photo='+one.id,legacy='/api/photos/'+one.id+'/comments';
  const password=(await readFile(path.join(dir,'admin-password.txt'),'utf8')).trim();
  const auth=await post('/api/login',{password});
  const cookie=auth.headers.get('set-cookie').split(';')[0];
  const admin=(command,value)=>post('/api/admin/'+command,value,cookie);
  assert.equal((await post(home,{body:'首页测试'})).status,201);
  assert.equal((await post(legacy,{name:'甲',body:'作品测试'})).status,201);
  assert.equal((await post(single,{name:'乙',body:'作品测试'})).status,409);
  assert.deepEqual((await get(home)).messages,[]);
  assert.deepEqual(await get(legacy),[]);
  const pending=await (await fetch(origin+'/api/admin/messages?status=pending',{headers:{Cookie:cookie}})).json();
  assert.deepEqual(pending.messages.map(m=>m.photo).sort(),['site',one.id].sort());
  for(const {id,status} of pending.messages)assert.equal((await admin('moderate',{id,status:'approved',expectedStatus:status})).status,200);
  const site=(await get(home)).messages;
  assert.equal(site.length,2);
  assert.equal(site.find(m=>m.photo==='site').name,'访客');
  assert.equal((await get(single)).messages[0].body,'作品测试');
  assert.deepEqual((await get(single)).messages,await get(legacy));
  assert.deepEqual((await get(home+'?photo='+two.id)).messages,[]);
  assert.equal((await fetch(origin+home+'?photo=site')).status,404);
  await admin('discussion',{id:one.id,enabled:false});
  assert.equal((await get(single)).enabled,false);
  assert.equal((await post(single,{body:'关闭期间'})).status,403);
  assert.equal((await get(home)).enabled,true);
  await admin('discussion',{enabled:false});
  assert.equal((await get(home)).enabled,false);
  assert.equal((await post(home,{body:'关闭期间'})).status,403);
  assert.equal((await get(home)).messages.length,2);
  const db=new DatabaseSync(path.join(dir,'portfolio.sqlite'));
  try{db.prepare('UPDATE entries SET live=NULL WHERE id=?').run(one.id)}finally{db.close()}
  assert.equal((await fetch(origin+single)).status,404);
  assert.deepEqual((await get(home)).messages.map(m=>m.photo),['site']);
  const id=site.find(m=>m.photo==='site').id;
  await post('/api/report',{id});
  for(const expectedStatus of [undefined,'pending','approved']){
    assert.equal((await admin('moderate',{id,status:'approved',expectedStatus})).status,409);
  }
  assert.equal((await admin('moderate',{id,status:'rejected',expectedStatus:'approved'})).status,409);
  const reports=await (await fetch(origin+'/api/admin/messages?status=reported',{headers:{Cookie:cookie}})).json();
  assert.deepEqual(reports.messages.map(m=>m.id),[id]);
  assert.deepEqual((await get(home)).messages,[]);
  const pair=await Promise.all(['rejected','approved'].map(status=>admin('moderate',{id,status,expectedStatus:'reported'})));
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
  if(pair[1].ok)assert.equal((await admin('moderate',{id,status:'rejected',expectedStatus:'approved'})).status,200);
  assert.deepEqual((await get(home)).messages,[]);
});
