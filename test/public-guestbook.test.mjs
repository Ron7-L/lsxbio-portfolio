import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer,request} from 'node:http';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import worker from '../cloudflare/worker.mjs';
import {staticFiles} from '../lib/publication-plan.mjs';

const site='https://lsxbio.com';
const api=(route,body,headers={})=>worker.fetch(new Request(site+'/api/'+route,{
  method:body?'POST':'GET',headers:{Origin:site,'Content-Type':'application/json',Cookie:'not-forwarded',...headers},
  body:body?JSON.stringify(body):undefined
}),{});

test('Cloudflare ships the studio guestbook and remains usable with the previous studio or a stopped tunnel',async t=>{
  for(const file of ['guestbook.js','guestbook.css']){
    assert(staticFiles.includes(file));
    assert.equal((await readFile('public/'+file,'utf8')).replaceAll('\r',''),(await readFile('cloudflare/assets/'+file,'utf8')).replaceAll('\r',''));
  }
  const offline={enabled:false,messages:[],available:false};
  const upstream=t.mock.method(globalThis,'fetch',async()=>new Response('login',{status:401}));
  assert.deepEqual(await (await api('comments')).json(),offline);
  assert.equal((await api('comments',{body:'test'})).status,503);
  upstream.mock.mockImplementation(async()=>{throw Error('offline')});
  assert.deepEqual(await (await api('comments')).json(),offline);
  assert.equal((await api('comments',{body:'test'},{Origin:'https://example.org'})).status,403);
  assert.equal((await api('comments?photo=../admin')).status,404);
  assert.equal((await api('report')).status,405);
  assert.equal(upstream.mock.callCount(),3);
  const page=await worker.fetch(new Request(site+'/'),{ASSETS:{fetch:async()=>new Response('home')}});
  assert.equal(await page.text(),'home');
});

test('public requests go through the worker and remote studio, with moderation and no access to preview-only works',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'lsx-guest-'));
  const local=createServer().listen(0,'127.0.0.1'),remote=createServer().listen(0,'127.0.0.1');
  await Promise.all([once(local,'listening'),once(remote,'listening')]);
  const a=local.address().port,b=remote.address().port;
  await Promise.all([local,remote].map(s=>new Promise(resolve=>s.close(resolve))));
  const mock=path.join(dir,'public-feed.mjs');
  await writeFile(mock,`import {readFile} from 'node:fs/promises';
    globalThis.fetch=async url=>{
      if(url!=='https://lsxbio.com/data/catalog.json')throw Error('unexpected request');
      return new Response(await readFile(new URL('./catalog.json',import.meta.url)));
    };`);
  const server=spawn(process.execPath,['--import',pathToFileURL(mock).href,'server.mjs'],{windowsHide:true,stdio:'ignore',
    env:{...process.env,PORTFOLIO_DATA:dir,PORT:String(a),REMOTE_ADMIN_PORT:String(b),
      REMOTE_ADMIN_EMAILS:'fixture@example.invalid',RESEND_API_KEY:'fixture'}});
  const exit=once(server,'close');
  t.after(async()=>{
    if(server.exitCode===null)server.kill();
    await exit;
    await rm(dir,{recursive:true,force:true,maxRetries:3});
  });
  const base='http://127.0.0.1:'+a;
  const send=globalThis.fetch;
  let catalog;
  for(let i=0;i<200&&!catalog;i++){
    if(server.exitCode!==null)throw Error('studio did not start');
    try{catalog=await (await send(base+'/api/catalog')).json()}catch{await delay(100)}
  }
  const [one,two]=catalog.photos;
  await writeFile(path.join(dir,'catalog.json'),JSON.stringify({photos:[one]}));
  const localPost=(url,data,cookie='')=>send(base+'/api/'+url,{method:'POST',
    headers:{Origin:base,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(data)});
  const auth=await localPost('login',{password:(await readFile(path.join(dir,'admin-password.txt'),'utf8')).trim()});
  const cookie=auth.headers.get('set-cookie').split(';')[0];
  const relay=(route,method,headers,body)=>new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port:b,path:route,method,
      headers:{Host:'admin.lsxbio.com','X-Forwarded-Proto':'https',...headers}},res=>{
      let text='';res.setEncoding('utf8');res.on('data',s=>text+=s);
      res.on('end',()=>resolve(new Response(text,{status:res.statusCode,headers:res.headers})));
    });
    req.on('error',reject);req.end(body);
  });
  assert.equal((await relay('/api/admin','GET',{Origin:site})).status,401);
  assert.equal((await relay('/api/comments','GET',{Origin:site})).status,401);
  assert.equal((await relay('/api/public/comments','GET',{})).status,403);
  assert.equal((await relay('/api/public/comments','POST',{Origin:site})).status,415);
  t.mock.method(globalThis,'fetch',async (endpoint,options)=>{
    const url=new URL(endpoint);
    assert.equal(url.origin,'https://admin.lsxbio.com');
    assert.match(url.pathname,/^\/api\/public\/(comments|report)$/);
    assert(!new Headers(options.headers).has('cookie'));
    const body=options.body?Buffer.from(await new Response(options.body).arrayBuffer()):undefined;
    return relay(url.pathname+url.search,options.method,options.headers,body);
  });
  const home='comments',photo='comments?photo='+one.id,hidden='comments?photo='+two.id;
  const read=async route=>(await api(route)).json();
  assert.equal((await api(hidden)).status,404);
  assert.equal((await api(hidden,{body:'不可见'})).status,404);
  assert.equal((await api(home,{body:'你好'})).status,201);
  assert.equal((await api(photo,{body:'云海'})).status,201);
  assert.equal((await localPost(hidden,{body:'只在预览'})).status,201);
  assert.deepEqual(await read(home),{enabled:true,messages:[]});
  const inbox=await (await send(base+'/api/admin/messages?status=pending',{headers:{Cookie:cookie}})).json();
  assert.equal(inbox.messages.length,3);
  for(const {id} of inbox.messages)assert.equal((await localPost('admin/moderate',{id,expectedStatus:'pending',status:'approved'},cookie)).status,200);
  assert.deepEqual((await read(home)).messages.map(m=>m.body).sort(),['云海','你好'].sort());
  const messages=(await read(photo)).messages;
  assert.deepEqual(messages.map(m=>m.body),['云海']);
  assert.equal((await api('report',{id:messages[0].id})).status,200);
  assert.deepEqual((await read(photo)).messages,[]);
  await localPost('admin/discussion',{enabled:false},cookie);
  assert.equal((await read(home)).enabled,false);
  assert.equal((await api(home,{body:'关闭后'})).status,403);
});
