import test from 'node:test';
import assert from 'node:assert/strict';
import {homeCard,linkedNames,sectionsFor,themeManager} from '../public/section-manager.js';
import {sectionLibraryRows} from '../public/library.js';
import {studioCatalog} from '../public/studio-preview.js';
import {initialFolio} from '../lib/folio.mjs';

const entry=(kind,id,draft,live=draft)=>({kind,id,draft,live});
test('cards, the section manager and the studio follow IDs, including duplicate names and multiple children',()=>{
  const f=initialFolio();
  f.plates.forEach((c,i)=>c.target='t'+i);
  const theme=entry('theme','t2',{title:'新名称'},{title:'旧名称'});
  const other=entry('theme','t1',{title:'新名称'});
  const group={themeId:'t2',title:'同名',photos:['p']};
  const a=entry('collection','a',{...group,title:'改过的名字'},group);
  const b=entry('collection','b',{...group,photos:[]},null);
  const entries=[entry('folio','folio',f),theme,other,a,b,entry('collection','c',{...group,themeId:'t1'}),
    entry('photo','p',{title:'作品',demo:false}),entry('layout','layout',{collections:['b','a']})];
  assert.deepEqual(sectionsFor(entries,theme.id),[b,a]);
  assert.equal(homeCard(f,theme.id).card,f.plates[2]);
  f.plates.reverse();
  assert.equal(homeCard(f,theme.id).card,f.plates[1]);
  const linked=linkedNames(entries,'t2');
  assert.match(linked,/改过的名字/);assert.match(linked,/data-entry="b"/);
  assert.doesNotMatch(linked,/data-entry="c"/);
  const result=themeManager({entries,themes:[theme,other],active:'t2',selected:'a'});
  assert.equal(result.current,a);assert.doesNotMatch(result.markup,/待归类/);
  const studio=studioCatalog(f,entries);
  assert.equal(studio.themes.find(t=>t.id==='t2').title,'新名称');
  assert.equal(studio.collections[0].title,'改过的名字');
  assert.equal(studio.collections.length,1);
  assert.equal(a.live.title,'同名');
  assert.equal(theme.live.title,'旧名称');
});

test('embedded library excludes samples, reserves both stages, and keeps new choices in place',()=>{
  const photos=['first','new','held','draft','free','demo'].map(id=>entry('photo',id,{title:id,demo:id==='demo'}));
  const entries=[...photos,entry('collection','here',{photos:['first']}),
    entry('collection','away',{title:'别处',photos:['draft']},{title:'原版块',photos:['held']})];
  const rows=sectionLibraryRows(entries,'here',['first']);
  assert.deepEqual(rows.map(r=>r.row.id),['free','new','first','draft','held']);
  assert.equal(rows[2].here,true);assert.equal(rows[3].owner,'别处');assert.equal(rows[4].owner,'原版块');
  const next=sectionLibraryRows(entries,'here',['first','free'],new Set(['free']));
  assert.deepEqual(next.map(r=>r.row.id),rows.map(r=>r.row.id));
  assert.equal(next[0].here,true);
});
