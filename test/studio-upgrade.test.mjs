import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {initialFolio} from '../lib/folio.mjs';
import {openStore} from '../lib/store.mjs';
import {openStudio,studioStorage} from '../lib/studio-upgrade.mjs';
import {compatibleCatalog} from '../cloudflare/assets/catalog-compat.js';
import {carouselSlides} from '../cloudflare/assets/carousel.js';

async function legacy(t){
  const root=await mkdtemp(path.join(tmpdir(),'lsx-v1-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
  const dbfile=path.join(root,'portfolio.sqlite');
  await mkdir(path.join(root,'fixtures'));
  await writeFile(path.join(root,'fixtures/catalog.json'),'[]');
  const s=await openStore(root,root);
  const folio=initialFolio();
  Object.assign(folio.plates[0],{title:'云南风光',target:'a'});
  Object.assign(folio.plates[3],{title:'枝头有鸟',target:'lin-jian-niao-shi'});
  Object.assign(folio,{heroImage:'one',secondHeroImage:'',thirdHeroImage:'',extraHeroImages:[]});
  const draft=structuredClone(folio);
  draft.plates.reverse();
  const set=(id,d,l)=>s.db.prepare('UPDATE entries SET draft=?,live=? WHERE id=?').run(JSON.stringify(d),JSON.stringify(l),id);
  s.db.exec("DELETE FROM entries WHERE kind='theme'; DELETE FROM prefs; DROP TABLE section_selection");
  set('folio',draft,folio);
  for(const id of ['one','two','unassigned','pending']){
    s.add(id,'photo',{title:id,demo:false,legacyField:42},id!=='pending');
    const dir=path.join(root,'media',id);
    await mkdir(dir,{recursive:true});
    for(const file of ['original','cover.jpg','thumb.jpg','full.jpg'])await writeFile(path.join(dir,file),id);
  }
  s.add('a','collection',{title:'云南风光',cover:'one',photos:['one'],intro:'简介'},true);
  const a=s.get('a').live;
  set('a',{...a,photos:['pending','one'],intro:'修改中'},a);
  s.add('lin-jian-niao-shi','collection',{title:'枝头有鸟',cover:'two',photos:['two']},true);
  s.add('section-taihang','collection',{title:'太行山风光',cover:'',photos:[],intro:''},true);
  set('layout',{collections:['lin-jian-niao-shi','a']},{collections:['a','lin-jian-niao-shi']});
  s.db.exec("INSERT INTO messages VALUES('message','one','n','text','approved',123)");
  s.setPref('discussion:one',false);
  s.db.close();
  return {root,dbfile,folio};
}

test('v1 upgrade uses a separate copy, matches public routes and preserves old media on rollback',async t=>{
  const {root,dbfile,folio}=await legacy(t);
  const original=await readFile(dbfile);
  const s=await openStudio(root,root);
  try{
    assert.equal(await studioStorage(root),path.join(root,'studio-v2'));
    assert.equal(s.get('one').live.legacyField,42);
    assert.equal(s.get('pending').live,null);
    assert.deepEqual(s.get('a').draft.photos,['pending','one']);
    assert.deepEqual(s.get('a').live.photos,['one']);
    assert.equal(s.get('a').draft.intro,'修改中');
    assert.equal(s.get('section-taihang').live.title,'太行山风光');
    assert.equal(s.get('folio').draft.plates.at(-1).target,s.get('a').live.themeId);
    assert.equal(s.pref('discussion:one'),false);
    assert.equal(s.db.prepare('SELECT body FROM messages').get().body,'text');
    const catalog=s.catalog();
    const old={...catalog,folio,collections:catalog.collections.map(({themeId,...c})=>c)};
    delete old.themes;
    const bytes=JSON.stringify(old);
    const mapped=compatibleCatalog(old);
    assert.equal(JSON.stringify(old),bytes);
    assert.deepEqual(mapped,catalog);
    assert.equal(compatibleCatalog(catalog),catalog);
    assert.deepEqual(carouselSlides(mapped.folio,mapped.photos,mapped.collections).map(r=>r.series.title),['云南风光','枝头有鸟']);
    await s.deletePhoto('unassigned',s.get('unassigned').rev);
    s.setPref('new-setting',true);
  }finally{s.db.close()}
  const next=await openStudio(root,root);
  try{
    assert.equal(next.pref('new-setting'),true);
    assert.equal(next.get('unassigned'),undefined);
  }finally{next.db.close()}
  assert.equal(await readFile(path.join(root,'media/unassigned/original'),'utf8'),'unassigned');
  assert.deepEqual(await readFile(dbfile),original);
  const old=new DatabaseSync(dbfile,{readOnly:true});
  try{
    assert.equal(old.prepare("SELECT COUNT(*) n FROM entries WHERE kind='photo'").get().n,4);
    assert.deepEqual(JSON.parse(old.prepare("SELECT live FROM entries WHERE id='folio'").get().live),folio);
  }finally{old.close()}
});

test('incomplete upgrade or restore never replaces the old database or silently seeds a new one',async t=>{
  const {root,dbfile}=await legacy(t);
  const original=await readFile(dbfile);
  await rm(path.join(root,'media/one/original'));
  await assert.rejects(openStudio(root,root),/one\/original/);
  assert.deepEqual(await readFile(dbfile),original);
  assert.equal((await readdir(root)).some(p=>p.startsWith('.upgrade-v2-')||p==='studio-v2'),false);
  await mkdir(path.join(root,'studio-v2'));
  await assert.rejects(openStudio(root,root),/数据库不完整/);
});

test('fresh and already upgraded workspaces use their existing data root',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'lsx-current-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(path.join(root,'fixtures'));
  await writeFile(path.join(root,'fixtures/catalog.json'),'[]');
  for(let i=0;i<2;i++){
    const s=await openStudio(root,root);
    try{assert.equal(s.media,path.join(root,'media'))}finally{s.db.close()}
  }
});
