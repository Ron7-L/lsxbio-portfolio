import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openStore} from '../lib/store.mjs';

test('private previews use only the selected draft and never change the public catalog', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'lsxbio-catalog-'));
  let store;
  try {
    const fixtures = path.join(root, 'fixtures');
    await mkdir(fixtures);
    await writeFile(path.join(fixtures, 'catalog.json'), '[]');
    store = await openStore(root, path.join(root,'storage'));
    store.add('mountain','photo',{title:'已发布山景'},true);
    store.add('river','photo',{title:'待发布河流'});
    const collection = {title:'系列草稿',photos:['river','mountain'],cover:'river'};
    store.add('series','collection',collection);
    store.db.prepare('UPDATE entries SET draft=? WHERE id=?').run(JSON.stringify({title:'修改后的山景'}),'mountain');

    const before = store.catalog();
    const series = store.catalog(store.get('series'));
    assert.deepEqual(series.collections.find(c=>c.id==='series').photos, collection.photos);
    assert.equal(series.photos.find(p=>p.id==='mountain').title,'已发布山景');
    assert.equal(series.photos.find(p=>p.id==='river').title,'待发布河流');
    const single = store.catalog(store.get('mountain'));
    assert.equal(single.photos.find(p=>p.id==='mountain').title,'修改后的山景');
    assert.equal(single.photos.some(p=>p.id==='river'),false);
    assert.deepEqual(store.catalog(), before);
    assert.ok(!before.collections.some(c=>c.id==='series'));
    assert.deepEqual(before.collections.map(c=>c.title),['云南风光','太行山风光']);
    assert.equal(before.photos.length,1);
    const folio = structuredClone(before.folio);
    folio.title = '山间的清晨';
    folio.plates.reverse();
    folio.details[2].visible = false;
    store.db.prepare('UPDATE entries SET draft=? WHERE id=?').run(JSON.stringify(folio),'folio');
    assert.deepEqual(store.catalog(store.get('folio')).folio, folio);
    assert.deepEqual(store.catalog().folio, before.folio);
    assert.deepEqual(store.catalog(store.get('folio')).photos.map(p=>p.id), ['mountain']);

    // A retained reference to a photo taken offline must not publish it again.
    const liveFolio={...folio,heroImage:'mountain'};
    const draftFolio={...liveFolio,secondHeroImage:'river'};
    store.db.prepare('UPDATE entries SET live=?,draft=? WHERE id=?')
      .run(JSON.stringify(liveFolio),JSON.stringify(draftFolio),'folio');
    store.db.prepare('UPDATE entries SET live=NULL WHERE id=?').run('mountain');
    const upcoming=store.catalog(store.get('folio'));
    assert.deepEqual(upcoming.photos.map(p=>p.id),['river']);
    assert.equal(store.catalog().photos.length,0);
  } finally {
    store?.db.close();
    await rm(root,{recursive:true,force:true});
  }
});
