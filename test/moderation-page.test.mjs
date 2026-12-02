import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openStore} from '../lib/store.mjs';

test('older messages remain reachable through pagination and moderation filters',async()=>{
  const root=await mkdtemp(path.join(tmpdir(),'lsxbio-moderation-'));
  let store;
  try {
    await mkdir(path.join(root,'fixtures'));
    await writeFile(path.join(root,'fixtures','catalog.json'),'[]');
    store=await openStore(root,path.join(root,'storage'));
    store.add('photo','photo',{title:'Photo'},true);
    const insert=store.db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?)');
    insert.run('old','photo','A','old message','pending',1);
    for(let i=0;i<500;i++)insert.run(String(i),'photo','B','reviewed','approved',2);
    const seen=new Set();
    for(let page=1;page<=11;page++){
      const result=store.messagePage('all',page);
      assert.equal(result.total,501);
      assert.equal(result.pages,11);
      for(const message of result.messages)seen.add(message.id);
    }
    assert.equal(seen.size,501);
    assert.equal(store.messagePage('all',99).messages[0].id,'old');
    assert.deepEqual(store.messagePage('pending',1).messages.map(m=>m.id),['old']);
    assert.deepEqual(store.messagePage('reported',1),{messages:[],page:1,pages:1,total:0});
  } finally {
    store?.db.close();
    await rm(root,{recursive:true,force:true});
  }
});
