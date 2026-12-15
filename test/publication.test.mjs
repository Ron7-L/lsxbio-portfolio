import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, writeFile, readFile, readdir, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {openStore} from '../lib/store.mjs';
import {createPublisher, stagePublication, uploadedFiles, verifyRelease, wranglerEnvironment} from '../lib/publication.mjs';
import {recordSelection} from '../lib/section-release.mjs';
import {describeChanges} from '../public/publication-dialog.js';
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

test('a publisher with only a token is configured and inherited settings cannot redirect a release',async t=>{
  const {store}=await setup(t);
  const values={CLOUDFLARE_API_TOKEN:process.env.CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID:process.env.CLOUDFLARE_ACCOUNT_ID};
  t.after(()=>{
    for(const [key,value] of Object.entries(values)){
      if(value===undefined) delete process.env[key]; else process.env[key]=value;
    }
  });
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.CLOUDFLARE_API_TOKEN;
  const publisher=createPublisher(store);
  assert.equal(publisher.status().configured,false);
  process.env.CLOUDFLARE_API_TOKEN='test-only';
  assert.equal(publisher.status().configured,true);
  const env=wranglerEnvironment('output.jsonl',{
    CLOUDFLARE_API_TOKEN:'test-only', cloudflare_account_id:'other', CF_ACCOUNT_ID:'other',
    CLOUDFLARE_ENV:'staging', WRANGLER_CI_OVERRIDE_NAME:'another-worker'
  });
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID,'f0cb04ed8fabbf1809b553b9e9bee515');
  assert.equal(env.CLOUDFLARE_API_TOKEN,'test-only');
  for(const key of ['cloudflare_account_id','CF_ACCOUNT_ID','CLOUDFLARE_ENV','WRANGLER_CI_OVERRIDE_NAME']) assert.equal(env[key],undefined);
});

test('release contains only live data and renditions; oversize panorama is byte-exact including partial reads',async t=>{
  const {base,store} = await setup(t);
  const staged = path.join(base,'release');
  const input = Buffer.alloc(25*1024*1024+1,0x55);
  input.fill(0xaa,16*1024*1024);
  await writeFile(path.join(store.media,'public-one/full.jpg'),input);
  const digest = await stagePublication(staged,store.media,store.catalog(),'snapshot-id');
  const config = JSON.parse(await readFile(path.join(staged,'wrangler.json'),'utf8'));
  assert.equal(config.account_id,wranglerEnvironment('output.jsonl').CLOUDFLARE_ACCOUNT_ID);
  assert.equal(config.name,'lsxbio-site');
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

  const cached=path.join(store.media,'public-one/.release-full/0.bin');
  const stamp=(await stat(cached)).mtimeMs;
  await stagePublication(path.join(base,'again'),store.media,store.catalog(),'next');
  assert.equal((await stat(cached)).mtimeMs,stamp);
  await writeFile(cached,'incomplete');
  await stagePublication(path.join(base,'repaired'),store.media,store.catalog(),'repaired');
  assert.deepEqual(await readFile(path.join(base,'repaired/assets/media/public-one/full-parts/0.bin')),input.subarray(0,16*1024*1024));
});

async function finished(publisher) {
  for(let i=0;i<600 && publisher.status().busy;i++) await delay(10);
  const state = publisher.status();
  assert.equal(state.busy,false);
  return state;
}

test('incremental release distinguishes photos, metadata, placement, website code and removed media',async t=>{
  const {store}=await setup(t);
  const versions=[];
  let visible,checks=0;
  const provider={configured:()=>true,async upload(dir,release){
    const ids=await readdir(path.join(dir,'assets/media'));
    const catalog=JSON.parse(await readFile(path.join(dir,'assets/data/catalog.json')));
    assert.deepEqual(ids.sort(),catalog.photos.map(p=>p.id).sort());
    assert.ok(!ids.includes('draft-one'));
    versions.push({release,catalog});
    return {version:release,files:2};
  },async promote(dir,version){visible=version},async verify({release}){checks++;return visible===release}};
  let publisher=createPublisher(store,provider,{checks:1});
  const publish=async()=>{
    const {selection}=await publisher.inspect();
    publisher.start('publish',selection.version,selection.catalogVersion);
    const result=await finished(publisher);
    assert.equal(result.phase,'confirmed',result.error);
    assert.deepEqual(result.changes,selection.changes);
    return result;
  };
  const first=await publish();
  assert.equal(first.changes.initial,true);
  publisher=createPublisher(store,provider,{checks:1});
  const noop=await publish();
  assert.equal(noop.skipped,true);
  assert.equal(noop.release,first.release);
  assert.equal(noop.files,0);
  assert.equal(versions.length,1);
  assert.equal(checks,2);
  const set=store.db.prepare('UPDATE entries SET live=? WHERE id=?');
  const stale=(await publisher.inspect()).selection;
  set.run(JSON.stringify({title:'改过的标题'}),'public-one');
  assert.throws(()=>publisher.start('publish',stale.version,stale.catalogVersion),{status:409});
  const renamed=await publish();
  assert.equal(renamed.changes.metadata,1);
  assert.equal(renamed.changes.replaced,0);
  assert.equal(renamed.files,2);
  assert.match(describeChanges(renamed.changes).join(''),/修改作品资料 1 张/);
  const replacement=path.join(store.media,'public-one/cover.jpg');
  await writeFile(replacement,'changed-cover');
  assert.equal((await publish()).changes.replaced,1);
  await writeFile(replacement,'changed-cover');
  assert.equal((await publish()).skipped,true);
  set.run(JSON.stringify({...store.get('site').live,name:'站名'}),'site');
  assert.equal((await publish()).changes.layout,true);
  const baseline=store.pref('cloudflare-publication-confirmed');
  store.setPref('cloudflare-publication-confirmed',{...baseline,site:'previous-assets'});
  assert.equal((await publish()).changes.site,true);
  set.run(null,'public-one');
  assert.equal((await publish()).changes.removed,1);
  assert.deepEqual(versions.at(-1).catalog.photos,[]);
  visible='another-version';
  const repaired=await publish();
  assert.equal(repaired.skipped,false);
  assert.equal(visible,repaired.release);
});

test('pending selections are previewed without writes and compared only against verified releases',async t=>{
  const {store}=await setup(t);
  let visible=true;
  const provider={configured:()=>true,async upload(){return 'v1'},async promote(){},async verify(){return visible}};
  const publisher=createPublisher(store,provider,{checks:1});
  publisher.start();await finished(publisher);
  const section={title:'入选',photos:[],cover:'',themeId:store.get('folio').live.plates[0].target};
  store.add('album','collection',section,true);
  store.db.prepare('UPDATE entries SET live=? WHERE id=?').run(JSON.stringify({collections:['album']}),'layout');
  store.db.prepare('UPDATE entries SET draft=? WHERE id=?').run(JSON.stringify({...section,photos:['draft-one']}),'album');
  store.db.prepare('UPDATE entries SET draft=? WHERE id=?').run(JSON.stringify({title:'新作品',demo:false}),'draft-one');
  recordSelection(store,store.get('album'),['draft-one']);
  const {selection}=await publisher.inspect();
  assert.equal(selection.changes.added,1);
  assert.equal(selection.photos,2);
  assert.equal(store.get('draft-one').live,null);
  assert.deepEqual(store.get('album').live.photos,[]);
  assert.throws(()=>publisher.start('publish',selection.version,'stale'),{status:409});
  assert.equal(store.get('draft-one').live,null);
  visible=false;
  publisher.start('publish',selection.version,selection.catalogVersion);
  const result=await finished(publisher);
  assert.equal(result.phase,'unconfirmed');
  assert.equal(result.digest,selection.catalogVersion);
  const peer=createPublisher(store,provider,{checks:1});
  assert.equal((await peer.inspect()).selection.changes.added,1);
  visible=true;
  peer.start('verify');
  assert.equal((await finished(peer)).phase,'confirmed');
  assert.equal((await peer.inspect()).selection.changes.unchanged,true);
});

test('transfer totals are static files from Wrangler, never the catalog count',()=>{
  assert.equal(uploadedFiles('✨ Success! Uploaded 2 files (167 already uploaded) (0.2 sec)'),2);
  assert.equal(uploadedFiles('Success! Uploaded 1 file'),1);
  assert.equal(uploadedFiles('No updated asset files to upload. Proceeding with deployment...'),0);
  assert.equal(uploadedFiles('Found 29 new or modified static assets to upload'),null);
});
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
