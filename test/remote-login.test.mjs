import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {request,createServer} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createEmailChallenges,remoteHost} from '../lib/remote-login.mjs';
import {DatabaseSync} from 'node:sqlite';

test('only approved emails receive codes and can verify within the expiry and attempt limits',async()=>{
  const email='editor@example.org';
  let clock=10000,sentCode,sends=0;
  const login=createEmailChallenges([email],{now:()=>clock,send:async(to,code)=>{
    assert.equal(to,email);sentCode=code;sends++;
  }});
  const other='other@example.org';
  const decoy=await login.request(other);
  assert.equal(sends,0);
  const {challenge:id}=await login.request(email.toUpperCase());
  assert.equal(sends,1);
  assert.throws(()=>login.verify(other,decoy.challenge,sentCode),{status:401});
  const incorrect=sentCode==='000000'?'111111':'000000';
  for(let i=0;i<5;i++)assert.throws(()=>login.verify(email,id,incorrect),{status:401});
  assert.throws(()=>login.verify(email,id,sentCode),{status:401});
  clock+=60001;
  const next=await login.request(email);
  clock+=600000;
  assert.throws(()=>login.verify(email,next.challenge,sentCode),{status:401});
  let failed=true;
  const retry=createEmailChallenges([email],{send:async()=>{if(failed)throw Error('delivery unavailable')}});
  await assert.rejects(retry.request(email));
  failed=false;assert.ok((await retry.request(email)).challenge);
});

async function temporaryPort(){
  const server=createServer().listen(0,'127.0.0.1');
  await once(server,'listening');const {port}=server.address();
  await new Promise(resolve=>server.close(resolve));return port;
}

test('remote login needs only an approved email and its code, while local login requires a password',async t=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const dir=await mkdtemp(path.join(os.tmpdir(),'lsxbio-remote-login-'));
  const [local,remote]=await Promise.all([temporaryPort(),temporaryPort()]);
  const mailFile=path.join(dir,'test-mail.json'),mock=path.join(dir,'mock-mail.mjs');
  await writeFile(mock,`import {writeFile} from 'node:fs/promises';
globalThis.fetch=async (url,options)=>{
  if(url!=='https://api.resend.com/emails')throw Error('unexpected test request');
  const mail=JSON.parse(options.body);
  await writeFile(process.env.TEST_MAIL_FILE,JSON.stringify(mail));
  return Response.json({id:'test-mail'});
};`);
  const email='editor@example.org',origin='https://'+remoteHost;
  let child,exit;
  function start(){
    child=spawn(process.execPath,['--import',pathToFileURL(mock).href,'server.mjs'],{cwd:root,windowsHide:true,stdio:'ignore',
      env:{...process.env,PORT:String(local),REMOTE_ADMIN_PORT:String(remote),REMOTE_ADMIN_EMAILS:email,RESEND_API_KEY:'test-only',TEST_MAIL_FILE:mailFile,PORTFOLIO_DATA:dir}});
    exit=once(child,'exit');
  }
  start();
  t.after(async()=>{if(child.exitCode===null)child.kill();await exit;await rm(dir,{recursive:true,force:true})});
  const call=(port,url,{method='GET',headers={},body}={})=>new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port,path:url,method,headers:{
      ...(port===remote?{Host:remoteHost,Origin:origin,'X-Forwarded-Proto':'https'}:{Origin:'http://127.0.0.1:'+local}),
      ...(body?{'Content-Type':'application/json'}:{}),...headers
    }},res=>{let text='';res.setEncoding('utf8');res.on('data',s=>text+=s);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text}))});
    req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
  });
  async function waitForStart(){
    for(let i=0;i<200;i++){
      if(child.exitCode!==null)throw Error('test server exited early');
      try{if((await call(remote,'/admin')).status===200)return}catch{}
      await delay(100);
    }
    throw Error('test server did not start');
  }
  await waitForStart();
  assert.equal((await call(remote,'/')).headers.location,'/admin');
  assert.equal((await call(remote,'/api/catalog')).status,401);
  assert.equal((await call(remote,'/api/admin?messages=none')).status,401);
  assert.equal((await call(remote,'/admin',{headers:{Host:'127.0.0.1:'+local}})).status,403);
  assert.equal((await call(local,'/admin',{headers:{Host:remoteHost}})).status,403);
  assert.equal((await call(remote,'/admin',{headers:{'X-Forwarded-Proto':'http'}})).status,308);
  const password=(await readFile(path.join(dir,'admin-password.txt'),'utf8')).trim();
  const post=(port,url,body,headers)=>call(port,url,{method:'POST',body,headers});
  assert.equal((await post(remote,'/api/login',{email},{Origin:'https://lsxbio.com'})).status,403);
  assert.equal((await post(remote,'/api/login',{password})).status,400);
  const unknown=await post(remote,'/api/login',{email:'other@example.org'});
  assert.equal(unknown.status,200);assert.equal(unknown.headers['set-cookie'],undefined);
  await assert.rejects(readFile(mailFile),{code:'ENOENT'});
  assert.equal((await post(remote,'/api/login',{email:'other@example.org'})).status,429);
  assert.equal((await post(local,'/api/login',{email})).status,401);
  const localLogin=await post(local,'/api/login',{password});
  const localCookie=localLogin.headers['set-cookie'][0].split(';')[0];
  assert.equal((await call(remote,'/api/admin',{headers:{Cookie:localCookie.replace('lsx_session','__Host-lsx_remote')}})).status,401);
  const requests=await Promise.all([post(remote,'/api/login',{email}),post(remote,'/api/login',{email:email.toUpperCase()})]);
  assert.deepEqual(requests.map(r=>r.status).sort(),[200,429]);
  const first=requests.find(r=>r.status===200);
  assert.equal(first.status,200);assert.equal(first.headers['set-cookie'],undefined);
  const {challenge}=JSON.parse(first.text),mail=JSON.parse(await readFile(mailFile,'utf8'));
  assert.deepEqual(mail.to,[email]);const code=mail.text.match(/\d{6}/)[0];
  const unapproved=await post(remote,'/api/login/verify',{email:'other@example.org',challenge:JSON.parse(unknown.text).challenge,code});
  assert.equal(unapproved.status,401);assert.equal(unapproved.headers['set-cookie'],undefined);
  const second=await post(remote,'/api/login/verify',{email,challenge,code});
  assert.equal(second.status,200);
  const raw=second.headers['set-cookie'][0];assert.match(raw,/^__Host-lsx_remote=/);assert.match(raw,/; Secure/);assert.match(raw,/; HttpOnly/);
  assert.match(raw,/; Max-Age=259200(?:;|$)/);
  assert.match(localLogin.headers['set-cookie'][0],/; Max-Age=259200(?:;|$)/);
  const cookie=raw.split(';')[0];
  assert.equal((await post(remote,'/api/login/verify',{email,challenge,code})).status,401);
  assert.equal((await call(remote,'/preview',{headers:{Cookie:cookie}})).status,200);
  assert.equal((await call(remote,'/api/admin?messages=none',{headers:{Cookie:cookie}})).status,200);
  assert.equal((await call(local,'/api/admin',{headers:{Cookie:cookie.replace('__Host-lsx_remote','lsx_session')}})).status,401);
  child.kill();await exit;start();await waitForStart();
  assert.equal((await call(remote,'/api/admin',{headers:{Cookie:cookie}})).status,200);
  assert.equal((await call(local,'/api/admin',{headers:{Cookie:localCookie}})).status,200);
  const db=new DatabaseSync(path.join(dir,'portfolio.sqlite'));
  try{
    const row=db.prepare('SELECT digest,expires FROM admin_sessions WHERE remote=1').get();
    assert.notEqual(row.digest,cookie.split('=')[1]);
    assert.ok(row.expires>Date.now()+71*3600000&&row.expires<=Date.now()+72*3600000);
    db.prepare('UPDATE admin_sessions SET expires=? WHERE remote=0').run(Date.now()-1);
  }finally{db.close()}
  assert.equal((await call(local,'/api/admin',{headers:{Cookie:localCookie}})).status,401);
  assert.equal((await post(remote,'/api/logout',{}, {Cookie:cookie})).status,200);
  assert.equal((await call(remote,'/api/admin',{headers:{Cookie:cookie}})).status,401);
});
