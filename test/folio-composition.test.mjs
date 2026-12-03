import test from 'node:test';
import assert from 'node:assert/strict';
import {initialFolio,cleanFolio} from '../lib/folio.mjs';
import {heroSelection,setHeroSelection,replaceHeroPhoto,carouselSlides} from '../public/carousel.js';
import {carouselSlides as publicCarousel} from '../cloudflare/assets/carousel.js';
import {orderedModules,photoRefs,newPhotoRefs} from '../public/composition.js';

const str=(x,max,required=false)=>{assert.equal(typeof x,'string');assert(x.length<=max);if(required)assert(x.trim());return x.trim()};
const fixture=()=>({ ...initialFolio(),modules:[{id:'m-snow',title:'雪山',intro:'',layout:'grid',photos:['draft-photo']}],textStyles:{'m-snow':{title:{font:'song',desktop:52,mobile:24,visible:false}}}});
const clean=f=>cleanFolio(f,{str,get:id=>id==='draft-photo'?{kind:'photo',draft:{demo:false}}:undefined,fail:(status,msg)=>{throw new Error(msg)}});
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
 assert.deepEqual(publicCarousel(saved,photos,series),playlist);
 replaceHeroPhoto(saved,0,'five');assert.deepEqual(heroSelection(saved),['five','two','three','four','one']);
 replaceHeroPhoto(saved,2,'');replaceHeroPhoto(saved,3,'');assert.deepEqual(saved.extraHeroImages,[]);
 assert.deepEqual(heroSelection(saved),['five','two','four']);
 assert.throws(()=>cleanFolio({...f,extraHeroImages:['demo']},{str,get,fail:()=>{throw Error()}}));
 assert.throws(()=>cleanFolio({...f,extraHeroImages:['one']},{str,get,fail:()=>{throw Error()}}));
 assert.deepEqual(carouselSlides(initialFolio(),[],[]),[]);
});
