import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, writeFile, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {openStore} from '../lib/store.mjs';
import {createPublisher, stagePublication, verifyRelease} from '../lib/publication.mjs';
import worker from '../cloudflare/worker.mjs';

async function setup(t) {
  const base = await mkdtemp(path.join(tmpdir(),'lsxbio-publication-test-'));
  await mkdir(path.join(base,'fixtures'));
  await writeFile(path.join(base,'fixtures/catalog.json'),'[]');
  const store = await openStore(base,path.join(base,'private'));
  t.after(async () => { store.db.close(); await rm(base,{recursive:true,force:true}); });
  store.add('public-one','photo',{title:'公开作品'},true);
  store.add('draft-one','photo',{title:'私人草稿'});
  for (const id of ['public-one','draft-one']) {
    const folder = path.join(store.media,id);
    await mkdir(folder,{recursive:true});
    for (const name of ['original','thumb.jpg','cover.jpg','full.jpg']) await writeFile(path.join(folder,name),id + name);
  }
  store.db.prepare('UPDATE entries SET draft=? WHERE id=?').run(JSON.stringify({title:'未公开的改名'}),'public-one');
  return {base,store};
}

test('release contains only live data and renditions; oversize panorama is byte-exact including partial reads',async t=>{
  const {base,store} = await setup(t);
  const staged = path.join(base,'release');
  const input = Buffer.alloc(25*1024*1024+1,0x55);
  input.fill(0xaa,16*1024*1024);
  await writeFile(path.join(store.media,'public-one/full.jpg'),input);
  const digest = await stagePublication(staged,store.media,store.catalog(),'snapshot-id');
  const assets = path.join(staged,'assets');
  const bytes = await readFile(path.join(assets,'data/catalog.json'));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),digest);
  assert.deepEqual(JSON.parse(await readFile(path.join(assets,'data/publication.json'))),{release:'snapshot-id',digest});
  assert.deepEqual(JSON.parse(bytes).photos.map(p=>p.title),['公开作品']);
  assert.deepEqual(await readdir(path.join(assets,'media')),['public-one']);
  assert.deepEqual((await readdir(path.join(assets,'media/public-one'))).sort(),['cover.jpg','full-parts','thumb.jpg']);
  assert(!(await readdir(assets,{recursive:true})).some(p=>/original|sqlite|password|^admin/.test(p)));

  const env = {ASSETS:{async fetch(request){
    try {return new Response(await readFile(path.join(assets,new URL(request.url).pathname)));}
    catch {return new Response(null,{status:404});}
  }}};
  const url = 'https://example.org/media/public-one/full.jpg';
  const request = (opts={})=>worker.fetch(new Request(url,opts),env);
  const full = await request();
  assert.equal(full.headers.get('Content-Type'),'image/jpeg');
  assert.deepEqual(Buffer.from(await full.arrayBuffer()),input);
  const range = await request({headers:{Range:'bytes=16777214-16777217'}});
  assert.equal(range.status,206);
  assert.deepEqual([...new Uint8Array(await range.arrayBuffer())],[0x55,0x55,0xaa,0xaa]);
  const tail = await request({method:'HEAD',headers:{Range:'bytes=-2'}});
  assert.equal(tail.headers.get('Content-Length'),'2');
  assert.equal(await tail.text(),'');
  assert.equal((await request({headers:{Range:'bytes=999999999-'}})).status,416);
  assert.equal((await worker.fetch(new Request(url.replace('public-one','draft-one')),env)).status,404);
});

async function finished(publisher) {
  for(let i=0;i<600 && publisher.status().busy;i++) await delay(10);
  const state = publisher.status();
  assert.equal(state.busy,false);
  return state;
}
test('duplicate clicks, upload failure, lost deployment reply and domain reconciliation',async t=>{
  const {store} = await setup(t);
  let uploads=0, promotions=0, failUpload=true, lostReply=true, visible=false;
  const provider = {configured:()=>true, async upload(){uploads++; if(failUpload)throw Error('上传失败'); return 'v1';},
    async promote(){promotions++;if(lostReply)throw Error('应答中断');}, async verify(){return visible;}};
  const publisher=createPublisher(store,provider,{checks:1});
  const peer=createPublisher(store,provider,{checks:1});
  const first=publisher.start();
  assert.equal(publisher.start().release,first.release);
  assert.equal(peer.start().release,first.release);
  assert.equal((await finished(publisher)).phase,'failed');
  assert.equal(uploads,1); assert.equal(promotions,0);
  failUpload=false;
  publisher.start();
  assert.equal((await finished(publisher)).phase,'unconfirmed');
  peer.start('verify');
  assert.equal((await finished(peer)).phase,'unconfirmed');
  visible=true;
  peer.start('verify');
  assert.equal((await finished(peer)).phase,'confirmed');
  assert.equal(uploads,2); assert.equal(promotions,1);
  lostReply=false;
  publisher.start();
  assert.equal((await finished(publisher)).phase,'confirmed');
  assert.ok(peer.status().lastConfirmed);
  const offline=createPublisher(store,{...provider,configured:()=>false});
  assert.throws(()=>offline.start(),err=>err.status===503);
  store.setPref('cloudflare-publication',{...peer.status(),phase:'checking',ownerPid:0});
  assert.equal(peer.status().phase,'unconfirmed');
  offline.start('verify');
  assert.equal((await finished(offline)).phase,'confirmed');
});

test('missing rendition fails before cloud upload and keeps private originals out of the fallback',async t=>{
  const {store}=await setup(t);
  await rm(path.join(store.media,'public-one/full.jpg'));
  let contacted=false;
  const publisher=createPublisher(store,{configured:()=>true,async upload(){contacted=true;}});
  publisher.start();
  const result=await finished(publisher);
  assert.equal(result.phase,'failed'); assert.match(result.error,/full\.jpg/);
  assert.equal(contacted,false);
});


test('domain verification requires the same release and the actual public catalog digest',async()=>{
  const bytes='{"photos":[]}';
  const snapshot={release:'current',digest:createHash('sha256').update(bytes).digest('hex')};
  async function check(marker,catalog){
    return verifyRelease(snapshot,async url=>{
      assert.equal(new URL(url).hostname,'lsxbio.com');
      return new Response(url.includes('publication.json')?JSON.stringify(marker):catalog);
    });
  }
  assert.equal(await check(snapshot,bytes),true);
  assert.equal(await check({...snapshot,release:'previous'},bytes),false);
  assert.equal(await check(snapshot,'{}'),false);
});
