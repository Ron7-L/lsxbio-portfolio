import test from 'node:test';
import assert from 'node:assert/strict';
import {homeCard,linkedNames,sectionsFor,themeManager,sectionFields} from '../public/section-manager.js';
import {sectionLibraryRows,deletionImpact,photoFieldsValue,sectionChoices,sectionOption,sectionChoiceContent,sectionLabel} from '../public/library.js';
import {uploadRoute} from '../public/upload-dialog.js';
import {fileProblem} from '../public/media-picker.js';
import {studioCatalog} from '../public/studio-preview.js';
import {initialFolio} from '../lib/folio.mjs';
import {arrangeSections,includeSection,sectionPlan} from '../public/section-order.js';
import {carouselRows} from '../public/carousel.js';

const entry=(kind,id,draft,live=draft)=>({kind,id,draft,live});
test('same-path choices keep distinct IDs, stable numbers, counts and safe cover thumbnails',()=>{
  const section=(id,theme,photos=[],cover='')=>entry('collection',id,{theme,title:'<山谷>',photos,cover});
  const data=[section('a','山野'),section('b','水色'),section('c','山野',['p','q'],'q'),section('d','山野'),section('e','山野',['r'],'removed')];
  const choices=sectionChoices(data,c=>c.draft.theme+' › '+c.draft.title);
  const [a,b,c,d,e]=choices;
  assert.deepEqual(choices.map(o=>o.detail),['01 · 0 幅',undefined,'02 · 2 幅','03 · 0 幅','04 · 1 幅']);
  assert.notEqual(sectionLabel(a),sectionLabel(d));
  assert.equal(sectionLabel(b),'水色 › <山谷>');
  assert.equal(e.thumb,'r');
  assert.match(sectionOption(c),/value="c".*data-thumb="q".*02 · 2 幅/);
  assert.doesNotMatch(sectionOption(b),/data-thumb|<山谷>/);
  assert.doesNotMatch(sectionChoiceContent(a),/<img|<山谷>/);
  assert.match(sectionChoiceContent(c),/\/media\/q\/thumb.*&lt;山谷&gt;.*02 · 2 幅/);
  assert.equal(uploadRoute({...c,submittedName:c.name,pendingPreview:true}).path,sectionLabel(c));
  assert.doesNotMatch(uploadRoute({...c,submittedName:c.name,pendingPreview:true}).hint,/改名/);
});
test('upload receipts distinguish library drafts, section visibility and home modules',()=>{
  const library=uploadRoute();
  assert.equal(library.path,'作品库 › 仅草稿');
  assert.ok(library.hint.includes(library.path));
  assert.match(library.hint,/不会自动发布/);
  const section={kind:'section',name:'山水风光 › 云南风光',pendingPreview:true};
  assert.equal(uploadRoute(section).path,section.name);
  assert.match(uploadRoute(section).hint,/核对新增作品/);
  assert.match(uploadRoute(section).hint,/确认后才会公开/);
  assert.match(uploadRoute({...section,submittedName:'山水风光 › 旧名称'}).hint,/山水风光 › 旧名称.*改名/);
  assert.match(uploadRoute(section,false).hint,/主题与子版块.*提交到预览/);
  assert.match(uploadRoute({...section,hidden:true},false).hint,/恢复展示/);
  const home={kind:'module',name:'精选'};
  assert.equal(uploadRoute(home).path,'首页编排 › 精选');
  assert.match(uploadRoute(home).hint,/提交到预览/);
  assert.match(uploadRoute({...home,hidden:true}).hint,/恢复展示/);
});

test('queue catches empty, incompatible and oversized files before upload without lowering the panorama limit',()=>{
  const image={name:'test.jpg',type:'image/jpeg',size:36*1024*1024};
  assert.equal(fileProblem(image),'');
  assert.equal(fileProblem({...image,type:''}),'');
  assert.match(fileProblem({...image,size:image.size+1}),/36 MiB/);
  assert.match(fileProblem({...image,size:0}),/为空/);
  assert.match(fileProblem({...image,name:'sample.gif',type:'image/gif'}),/WebP/);
});

test('editing a photo keeps a custom description and follows a renamed title by default',()=>{
  const original={title:'DSC_001',alt:'DSC_001',notes:'旧手记'};
  const fields={title:'新标题',alt:'',notes:'手记'};
  assert.deepEqual(photoFieldsValue(fields,original),{...fields,alt:fields.title});
  const custom={...fields,alt:'山顶的一排松树'};
  assert.deepEqual(photoFieldsValue(custom,{...original,alt:custom.alt}),custom);
  assert.equal(photoFieldsValue(fields,custom).alt,fields.title);
  assert.deepEqual(photoFieldsValue(fields,fields),fields);
});

test('photo deletion shows only matching locations across drafts, submitted versions and hidden modules',()=>{
  const draft=initialFolio(),live=initialFolio();
  draft.heroImage='target';
  draft.modules=[{id:'m',title:'选片',photos:['target']}];
  draft.hiddenModules=['m'];
  live.plates[0]={...live.plates[0],image:'target',title:'测试入口'};
  const child={title:'测试子版块',photos:['target','other'],cover:'target'};
  const entries=[entry('collection','c',child),entry('folio','folio',draft,live),
    entry('collection','old',{title:'草稿',photos:[]},{title:'已提交',photos:['target']})];
  const before=structuredClone(entries);
  const notes=deletionImpact('target',entries);
  assert.equal(notes.length,6);
  for(const text of ['测试子版块','封面','轮播','选片」','测试入口','已提交']){
    assert.ok(notes.some(note=>note.includes(text)),text);
  }
  assert.deepEqual(deletionImpact('unrelated',entries),[]);
  assert.deepEqual(entries,before);
});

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
  const tabs=result.markup.split('aria-label="子版块">')[1].split('</nav>')[0];
  assert.match(tabs,/data-section-id="a"/);
  assert.match(tabs,/data-section-id="b"/);
  assert.equal(tabs.match(/draggable="true"/g).length,2);
  assert.match(result.markup,/后移当前子版块/);
  assert.doesNotMatch(tabs,/编辑主题|data-section-id="t2"/);
  assert.match(result.markup,/class="edit-theme" data-section-id="t2"/);
  const studio=studioCatalog(f,entries);
  assert.equal(studio.themes.find(t=>t.id==='t2').title,'新名称');
  assert.equal(studio.collections[0].title,'改过的名字');
  assert.equal(studio.collections.length,1);
  assert.equal(a.live.title,'同名');
  assert.equal(theme.live.title,'旧名称');
});

test('section name and intro stay visible and the original theme is carried without a selector',()=>{
  const markup=sectionFields({themeId:'chosen-theme',title:'名称 "春"',intro:'简介</textarea>与换行\n第二行'});
  assert.match(markup,/name="title"[^>]+value="名称 &quot;春&quot;"/);
  assert.match(markup,/<textarea name="intro"[^>]*>简介&lt;\/textarea&gt;与换行\n第二行<\/textarea>/);
  assert.match(markup,/<input type="hidden" name="themeId" value="chosen-theme">/);
  assert.doesNotMatch(markup,/<details|<select|所属主题|简介与归属/);
  assert.match(markup,/id="section-options" hidden[\s\S]*移动到其他主题/);
  assert.match(markup,/id="section-visibility">隐藏子版块/);
  assert.match(sectionFields({title:'未归类'}),/name="themeId" value=""/);
});

test('an empty theme has its own editor and no placeholder tabs',()=>{
  const f=initialFolio();
  f.plates[0].target='empty';
  const theme=entry('theme','empty',{title:'空主题'});
  const result=themeManager({entries:[entry('folio','folio',f),theme],themes:[theme],active:'empty'});
  assert.equal(result.current,theme);
  assert.match(result.markup,/新增子版块/);
  assert.doesNotMatch(result.markup,/class="section-tabs"/);
  const only=entry('collection','one',{title:'唯一',themeId:'empty',photos:[]});
  const single=themeManager({entries:[entry('folio','folio',f),theme,only],themes:[theme],active:'empty'});
  assert.doesNotMatch(single.markup,/draggable=|class="section-arrows"/);
});

test('sorting one theme preserves other slots and keeps hidden siblings in place',()=>{
  const children=['a','b','c'].map(id=>entry('collection',id,{themeId:'t',title:id,photos:[]}));
  const old={collections:['a','x','b','y','c']};
  const changed=arrangeSections(old,{order:['c','b','a'],hidden:['b']},children);
  assert.deepEqual(changed.collections,['c','x','y','a']);
  assert.deepEqual(changed.coverOrder,old.collections);
  assert.deepEqual(sectionPlan(changed,children),{order:['c','b','a'],hidden:['b']});
  assert.deepEqual(sectionsFor([...children,entry('layout','layout',changed)],'t').map(c=>c.id),['c','b','a']);
  const restored=arrangeSections(changed,{order:['c','b','a'],hidden:[]},children);
  assert.deepEqual(restored.collections,['c','x','b','y','a']);
  assert.deepEqual(includeSection(changed,'b'),changed);
  assert.deepEqual(includeSection(changed,'d').collections,['c','x','y','a','d']);
  const photoRows=children.map(c=>entry('photo','p'+c.id,{demo:false}));
  const rows=children.map(c=>entry('collection',c.id,{...c.draft,photos:['p'+c.id]}));
  const studio=studioCatalog(initialFolio(),[...rows,...photoRows,entry('layout','layout',restored)]);
  assert.deepEqual(studio.collections.map(c=>c.id),['c','b','a']);
  assert.deepEqual(carouselRows({},studio.photos,studio.collections).map(s=>s.id),['pa','pb','pc']);
});

test('legacy unlisted sections stay hidden and new drafts default to visible on first submission',()=>{
  const children=[{id:'old',live:{}},{id:'new',live:null}];
  assert.deepEqual(sectionPlan({collections:[]},children),{order:['old','new'],hidden:['old']});
  const hidden=arrangeSections({collections:[]},{order:['new','old'],hidden:['new']},children);
  assert.deepEqual(sectionPlan(hidden,children),{order:['new','old'],hidden:['new']});
  assert.deepEqual(includeSection(hidden,'new').collections,['old']);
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
