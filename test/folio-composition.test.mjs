import test from 'node:test';
import assert from 'node:assert/strict';
import {initialFolio,cleanFolio} from '../lib/folio.mjs';
import * as local from '../public/carousel.js';
import * as packaged from '../cloudflare/assets/carousel.js';
import catalog from '../cloudflare/assets/data/catalog.json' with {type:'json'};
import {studioCatalog,studioCarousel,appendToCarousel,heroTextContext} from '../public/studio-preview.js';
import {orderedModules,photoRefs,newPhotoRefs,roleMap} from '../public/composition.js';

const {heroSelection,setHeroSelection,replaceHeroPhoto,carouselSlides}=local;
const str=(x,max,required=false)=>{assert.equal(typeof x,'string');assert(x.length<=max);if(required)assert(x.trim());return x.trim()};
const fixture=()=>({ ...initialFolio(),modules:[{id:'m-snow',title:'雪山',intro:'',layout:'grid',photos:['draft-photo']}],textStyles:{'m-snow':{title:{font:'song',desktop:52,mobile:24,visible:false}}}});
const clean=f=>cleanFolio(f,{str,get:id=>id==='draft-photo'?{kind:'photo',draft:{demo:false}}:undefined,fail:(status,msg)=>{throw new Error(msg)}});
test('saving a legacy cover drops the removed link style and preserves the series link',()=>{
 const f=initialFolio();
 f.textStyles={hero:{enter:{visible:true},series:{visible:false}}};
 assert.deepEqual(clean(f).textStyles.hero,{series:{visible:false}});
});
test('vertical groups share text controls while keeping their own titles, styles and legacy lettering',()=>{
 const f=initialFolio();
 f.textStyles={plates:{cardTitle:{desktop:47}},details:{symbol:{mobile:25},cardTitle:{desktop:33}}};
 f.details[2].textStyles={translation:{font:'kai'},caption:{visible:false}};
 const saved=clean(f);
 assert.deepEqual(roleMap.plates,roleMap.details);
 assert.deepEqual(saved.textStyles,f.textStyles);
 assert.deepEqual(saved.details,f.details);
 assert.deepEqual([saved.plateTitle,saved.detailTitle],[f.plateTitle,f.detailTitle]);
});

test('renaming either vertical series preserves the other group, card destinations and layout on save',()=>{
 const f=clean({...initialFolio(),moduleOrder:['details','plates']});
 for(const key of ['plateTitle','detailTitle']){
   const renamed=clean({...f,[key]:'  山河四季  '});
   assert.deepEqual(renamed,{...f,[key]:'山河四季'});
   assert.throws(()=>clean({...f,[key]:'   '}));
 }
});

test('the text inspector follows the displayed photo, distinguishes inherited text from empty and isolates sections',()=>{
 const f=initialFolio();
 setHeroSelection(f,['a','b','c','d']);
 f.sectionCaptions={mountain:{subtitle:'山水'},birds:{subtitle:'飞羽'}};
 const entries=[
   {kind:'layout',live:{collections:['mountain','birds']}},
   {kind:'collection',id:'mountain',live:{title:'山景',photos:['a']}},
   {kind:'collection',id:'birds',live:{title:'鸟类',photos:['b','c']}},
   ...['a','b','c','d'].map(id=>({id,kind:'photo',live:{title:id,demo:false}}))
 ];
 const inspect=id=>heroTextContext(f,entries,id);
 const c=inspect('c');
 assert.equal(c.section,'birds');
 assert.equal(c.banner.inscription,'c');
 assert.equal(c.groups.size,3);
 assert.equal(c.groups.get('birds').count,2);
 assert.equal(c.groups.get('mountain').count,1);
 c.copy.subtitle='同枝';
 c.copy.inscription='';
 assert.equal(inspect('b').banner.subtitle,'同枝');
 assert.equal(inspect('c').banner.inscription,'');
 assert.equal(inspect('a').banner.subtitle,'山水');
 assert.equal(inspect('d').copy,null);
 assert.equal(inspect('d').banner.title,'d');
 assert.equal(inspect('missing').slide.id,'a');
 assert.equal(heroTextContext(f,[],'').copy,f);
});

test('new galleries preserve exact typography and photo order, including old folios without galleries',()=>{
 const f=clean(fixture());assert.deepEqual(f.modules,fixture().modules);assert.deepEqual(f.textStyles,fixture().textStyles);assert.deepEqual(orderedModules(f),['plates','details','m-snow']);
 assert(photoRefs(f).includes('draft-photo'));f.hiddenModules=['m-snow'];assert(!photoRefs(f).includes('draft-photo'));assert.deepEqual(clean(initialFolio()).modules,[]);
});
test('invalid module membership and type settings cannot be published',()=>{
 const f=fixture();assert.throws(()=>clean({...f,modules:[...f.modules,...f.modules]}));assert.throws(()=>clean({...f,moduleOrder:['missing']}));
 f.textStyles['m-snow'].title.mobile=3;assert.throws(()=>clean(f));f.textStyles['m-snow'].title.mobile=24;f.modules[0].photos=['missing'];assert.throws(()=>clean(f));
});

test('manual carousel survives editing past three and uses the same deduplicated playlist on both sites',()=>{
 const f=initialFolio(),ids=['one','two','three','four','five'];
 setHeroSelection(f,ids);
 const get=id=>ids.includes(id)?{kind:'photo',draft:{demo:false}}:undefined;
 const saved=cleanFolio(f,{str,get,fail:(status,msg)=>{throw Error(msg)}});
 assert.deepEqual(heroSelection(saved),ids);
 assert.deepEqual(newPhotoRefs(saved,{...saved,extraHeroImages:[]}),['four','five']);
 const photos=[...ids,'cover','shared','demo'].filter(id=>id!=='two').map(id=>({id,demo:id==='demo'}));
 const series=[{id:'a',photos:['one','cover','shared'],cover:'one'},{id:'b',photos:['shared','cover'],cover:'cover'},{id:'c',photos:['shared'],cover:'missing'},{id:'d',photos:['demo'],cover:'demo'}];
 const playlist=carouselSlides(saved,photos,series);
 assert.deepEqual(playlist.map(({photo,series,automatic})=>[photo.id,series?.id,automatic]),[
   ['one','a',false],['three',undefined,false],['four',undefined,false],['five',undefined,false],['cover','b',true],['shared','c',true]
 ]);
 assert.deepEqual(packaged.carouselSlides(saved,photos,series),playlist);
 replaceHeroPhoto(saved,0,'five');assert.deepEqual(heroSelection(saved),['five','two','three','four','one']);
 replaceHeroPhoto(saved,2,'');replaceHeroPhoto(saved,3,'');assert.deepEqual(saved.extraHeroImages,[]);
 assert.deepEqual(heroSelection(saved),['five','two','four']);
 assert.throws(()=>cleanFolio({...f,extraHeroImages:['demo']},{str,get,fail:()=>{throw Error()}}));
 assert.throws(()=>cleanFolio({...f,extraHeroImages:['one']},{str,get,fail:()=>{throw Error()}}));
 assert.deepEqual(carouselSlides(initialFolio(),[],[]),[]);
});

test('linked covers move in both directions, survive saving and follow their section in every preview',()=>{
 const f=initialFolio();
 setHeroSelection(f,['snow','lake','ridge']);
 const sections=[
   {id:'mountains',title:'云南风光',photos:['snow','lake','ridge'],cover:'snow'},
   {id:'birds',title:'枝头有鸟',photos:['bird','nest'],cover:'bird'}
 ];
 const entries=[
   {kind:'layout',live:{collections:sections.map(c=>c.id)}},
   ...sections.map(({id,...live})=>({id,kind:'collection',live})),
   ...['snow','lake','ridge','bird','nest','extra'].map(id=>({id,kind:'photo',live:{title:id,demo:false},draft:{demo:false}}))
 ];
 const save=value=>cleanFolio(JSON.parse(JSON.stringify(value)),{str,get:id=>entries.find(r=>r.id===id),fail:(_,msg)=>{throw Error(msg)}});
 const check=(value,expected)=>{
   const {photos,collections}=studioCatalog(value,entries);
   assert.deepEqual(studioCarousel(value,entries).rows.map(r=>r.id),expected);
   for(const site of [local,packaged])assert.deepEqual(site.carouselSlides(value,photos,collections).map(r=>r.photo.id),expected);
 };
 check(f,['snow','lake','ridge','bird']);
 const rows=studioCarousel(f,entries).rows;
 rows.splice(3,0,rows.splice(2,1)[0]);
 local.setCarouselOrder(f,rows);
 check(save(f),['snow','lake','bird','ridge']);
 rows.unshift(rows.splice(2,1)[0]);
 local.setCarouselOrder(f,rows);
 const saved=save(f);
 check(saved,['bird','snow','lake','ridge']);
 assert.deepEqual(heroSelection(saved),['snow','lake','ridge']);
 entries.find(r=>r.id==='birds').live.cover='nest';
 check(saved,['nest','snow','lake','ridge']);
 const first=studioCarousel(saved,entries).rows[0];
 assert.equal(local.bannerFor(first,saved,{}).title,'枝头有鸟');
 assert.equal(local.bannerFor(first,saved,{}).count,2);
 appendToCarousel(saved,entries,['extra','nest']);
 check(save(saved),['nest','snow','lake','ridge','extra']);
 replaceHeroPhoto(saved,studioCarousel(saved,entries).rows[2].selectionIndex,'ridge');
 check(save(saved),['nest','snow','ridge','lake','extra']);
 replaceHeroPhoto(saved,studioCarousel(saved,entries).rows[3].selectionIndex,'');
 check(save(saved),['nest','snow','ridge','extra']);
 assert.throws(()=>save({...saved,heroOrder:['birds','birds']}));
 assert.throws(()=>save({...saved,heroOrder:['unknown']}));
});

test('studio projects queued additions for manual and automatic slides without submitting other drafts',()=>{
 const folio=initialFolio();
 setHeroSelection(folio,['first']);
 const entries=[
   {id:'layout',kind:'layout',live:{collections:['a','b']}},
   {id:'a',kind:'collection',draft:{photos:['first','draft','old']},live:{title:'青山湖',photos:['old'],cover:'old'}},
   {id:'b',kind:'collection',draft:{photos:['bird']},live:{title:'枝头有鸟',photos:[],cover:''}},
   ...['first','bird','draft','old'].map(id=>({id,kind:'photo',inRelease:['first','bird'].includes(id),
     draft:{title:id,demo:false},live:id==='old'?{title:'已提交',demo:false}:null}))
 ];
 const original=structuredClone(entries);
 const {collections,photos}=studioCatalog(folio,entries);
 assert.deepEqual(collections.map(c=>c.photos),[['first','old'],['bird']]);
 assert.deepEqual(photos.map(p=>p.title),['first','bird','已提交']);
 assert.deepEqual(studioCarousel(folio,entries).rows.map(row=>row.id),['first','old','bird']);
 assert.equal(heroTextContext(folio,entries,'first').banner.title,'青山湖');
 assert.equal(heroTextContext(folio,entries,'first').banner.count,2);
 assert.equal(heroTextContext(folio,entries,'bird').banner.title,'枝头有鸟');
 assert.deepEqual(studioCarousel(folio,entries,{includeQueued:false}).collections.map(c=>c.photos),[['old']]);
 assert.deepEqual(entries,original);
});

test('banner uses the current child section for manual photos and automatic covers, including the studio preview',()=>{
 const folio={...initialFolio(),title:'云南风光',subtitle:'雪山与湖岸',inscription:'云横雪峰'};
 setHeroSelection(folio,['snow','lake','street','ridge','single']);
 const groups=[
   {id:'a',themeId:'landscape',title:'云南风光',photos:['snow','lake','street','hidden'],cover:'snow'},
   {id:'b',themeId:'landscape',title:'太行山风光',photos:['ridge'],cover:'ridge'},
   {id:'c',themeId:'birds',title:'枝头有鸟',photos:['bird','nest'],cover:'bird'}
 ];
 const entries=[
   {kind:'layout',live:{collections:groups.map(c=>c.id)}},
   ...groups.map(({id,...live})=>({id,kind:'collection',live})),
   ...['snow','lake','street','ridge','single','bird','nest'].map(id=>({id,kind:'photo',live:{title:id,demo:false}})),
   {kind:'photo',id:'hidden',draft:{title:'草稿',demo:false}}
 ];
 const {photos,collections}=studioCatalog(folio,entries);
 for(const {carouselSlides,bannerFor,sectionCaptions} of [local,packaged]){
   const slides=carouselSlides(folio,photos,collections);
   const captions=sectionCaptions(folio,collections);
   const banners=slides.map(s=>bannerFor(s,folio,captions));
   assert.deepEqual(banners.map(b=>[b.title,b.count]),[
     ['云南风光',3],['云南风光',3],['云南风光',3],['太行山风光',1],['single',0],['枝头有鸟',2]
   ]);
   assert.equal(banners[0].subtitle,folio.subtitle);
   assert.deepEqual(banners[3],{title:'太行山风光',count:1,eyebrow:'摄影作品',subtitle:'ridge',inscription:''});
   assert.deepEqual(banners[4],{title:'single',count:0,eyebrow:'',subtitle:'',inscription:''});
   assert.equal(banners[5].subtitle,'bird');
   assert.deepEqual(sectionCaptions(folio,[...groups,{id:'another',title:folio.title}]),{});
   assert.equal(bannerFor(null,folio,captions).title,folio.title);
   const reordered={...folio,sectionCaptions:{...captions,c:{subtitle:'枝头'}}};
   setHeroSelection(reordered,['bird','ridge','snow']);
   const renamed=collections.map(c=>c.id==='c'?{...c,title:'戴胜'}:c);
   const [first]=carouselSlides(reordered,photos,renamed);
   assert.deepEqual(bannerFor(first,reordered,sectionCaptions(reordered,renamed)),
     {title:'戴胜',count:2,eyebrow:'摄影作品',subtitle:'枝头',inscription:'bird'});
 }
});

test('section captions save independently and cannot supply a banner title or count',()=>{
 const get=id=>id==='birds'?{kind:'collection'}:undefined;
 const save=sectionCaptions=>cleanFolio({...initialFolio(),sectionCaptions},{str,get,fail:(_,msg)=>{throw Error(msg)}});
 const saved=save({birds:{title:'错误标题',count:200,subtitle:'飞羽'}});
 assert.deepEqual(saved.sectionCaptions,{birds:{subtitle:'飞羽'}});
 assert.deepEqual(save({birds:{inscription:''}}).sectionCaptions,{birds:{inscription:''}});
 assert.throws(()=>save({unknown:{}}));
 assert.throws(()=>save({birds:{subtitle:'a'.repeat(61)}}));
});

test('bird captions follow the section, while the work title follows each photo across edits and reorderings',()=>{
 const birds={id:'lin-jian-niao-shi',title:'枝头有鸟',photos:['wings','pair'],cover:'pair'};
 const scenery={id:'snow',title:'云南风光',photos:['peak'],cover:'peak'};
 const groups=[scenery,birds];
 const photos=[['peak','雪峰染金'],['wings','舒展飞羽'],['pair','同枝相对']].map(([id,title])=>({id,title,demo:false}));
 const f={...initialFolio(),title:scenery.title,eyebrow:'风光摄影',subtitle:'街巷、雪山与湖岸',inscription:'一道云横在雪峰和树林之间'};
 f.sectionCaptions={...local.sectionCaptions(f,groups),[birds.id]:catalog.folio.sectionCaptions[birds.id]};
 setHeroSelection(f,['wings','peak']);
 for(const {carouselSlides,bannerFor,sectionCaptions} of [local,packaged]){
   const slides=carouselSlides(f,photos,groups);
   const captions=sectionCaptions(f,groups);
   const banners=slides.map(s=>bannerFor(s,f,captions));
   assert.deepEqual(banners.map(b=>[b.eyebrow,b.subtitle,b.inscription]),[
     ['鸟类摄影','停栖、衔虫与展翅','舒展飞羽'],
     [f.eyebrow,f.subtitle,f.inscription],
     ['鸟类摄影','停栖、衔虫与展翅','同枝相对']
   ]);
   const custom={eyebrow:'生态摄影',subtitle:'',inscription:''};
   const edited={...f,sectionCaptions:{...captions,[birds.id]:custom}};
   assert.deepEqual(bannerFor(slides[0],edited,sectionCaptions(edited,groups)),{title:birds.title,count:2,...custom});
 }
});
