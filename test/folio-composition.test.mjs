import test from 'node:test';
import assert from 'node:assert/strict';
import {initialFolio,cleanFolio} from '../lib/folio.mjs';
import {orderedModules,photoRefs} from '../public/composition.js';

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
