import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { createFiles } from './media.mjs';
import { initialFolio } from './folio.mjs';
import {migrateThemes,migrateBirdCaptions} from './themes.mjs';
import {heroSelection,setHeroSelection} from '../public/carousel.js';
import {newPhotoRefs} from '../public/composition.js';

export const siteDefaults = {name:'LSXBIO',about:'每个系列保留独立的选片顺序和拍摄笔记。',contact:'',signature:'LSXBIO',copyright:'LSXBIO'};
export const adDefaults = {enabled:false, publisher:'',slot:'',collection:''};

// Older installations generated random IDs for fixture groups. Only archive
// unchanged defaults, never use the section name alone as evidence.
const starterPlaceholders=new Map([['section-yunnan','云南风光'],['section-taihang','太行山风光']]);
const starterGroups=new Map([
  ['山野',{intro:'峰岭、山谷与高处的光。',count:2}],
  ['林间',{intro:'树林里的层次、阴影与晨光。',count:1}],
  ['水岸',{intro:'沿水面与海岸寻找开阔的风景。',count:2}]
]);
function isStarterSection({id,draft,live,rev},get){
  if(!isDeepStrictEqual(draft,live))return false;
  if(starterPlaceholders.has(id))return rev===1&&isDeepStrictEqual(draft,{
    title:starterPlaceholders.get(id),intro:'',themeId:'theme-plates-1',photos:[],cover:''
  });
  const {title,photos}=draft;
  const sample=starterGroups.get(title);
  if(!sample||rev>2||photos?.length!==sample.count||!isDeepStrictEqual(draft,{title,intro:sample.intro,photos,cover:photos[0]}))return false;
  return photos.every(key=>{
    const photo=get(key);
    return photo?.kind==='photo'&&photo.draft.demo===true&&photo.live?.demo===true;
  });
}

function archiveStarterSections({db,get,pref,setPref}){
  const key='archived-starter-sections-v1';
  if(pref(key,null))return;
  db.exec('BEGIN IMMEDIATE');
  try{
    if(pref(key,null)){db.exec('COMMIT');return}
    const ads=get('ads'),home=get('folio'),layout=get('layout'),site=get('site');
    const stages=['draft','live'];
    const pending=db.prepare('SELECT 1 FROM section_selection WHERE section=?');
    const sections=db.prepare("SELECT id FROM entries WHERE kind='collection'").all().map(r=>get(r.id))
      .filter(r=>isStarterSection(r,get)&&!pending.get(r.id)&&!stages.some(stage=>
        ads[stage]?.collection===r.id||home[stage]?.sectionCaptions?.[r.id]||home[stage]?.heroOrder?.includes(r.id)));
    const ids=new Set(sections.map(r=>r.id));
    const oldAbout='这里收录山野、林间与水岸的影像。每个系列保留独立的选片顺序和拍摄笔记。';
    const update=db.prepare('UPDATE entries SET draft=?,live=?,rev=rev+1 WHERE id=?');
    const archive={sections};
    for(const entry of [layout,site]){
      const next=structuredClone(entry);
      for(const stage of stages){
        const value=next[stage];
        if(!value)continue;
        if(entry===layout)value.collections=value.collections.filter(id=>!ids.has(id));
        else if(value.about===oldAbout)value.about=siteDefaults.about;
      }
      if(isDeepStrictEqual(entry,next))continue;
      archive[entry.id]=entry;
      update.run(JSON.stringify(next.draft),next.live?JSON.stringify(next.live):null,entry.id);
    }
    setPref(key,archive);
    const remove=db.prepare("DELETE FROM entries WHERE id=? AND kind='collection'");
    for(const id of ids)remove.run(id);
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error}
}
export async function openStore(root, storage, {preserveSections=false}={}) {
  await mkdir(storage,{recursive:true});
  const media = path.join(storage,'media');
  const db = new DatabaseSync(path.join(storage,'portfolio.sqlite'));
  try {
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS entries(id TEXT PRIMARY KEY, kind TEXT NOT NULL, draft TEXT NOT NULL, live TEXT, rev INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, photo TEXT NOT NULL REFERENCES entries(id), name TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS message_by_status ON messages(status,created DESC,id DESC);
    CREATE INDEX IF NOT EXISTS message_by_date ON messages(created DESC,id DESC);
    CREATE INDEX IF NOT EXISTS message_by_photo ON messages(photo,status,created);
    CREATE TABLE IF NOT EXISTS prefs(id TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS deleted_photos(id TEXT PRIMARY KEY, pending INTEGER NOT NULL);`);
  const rows=()=>db.prepare('SELECT * FROM entries ORDER BY rowid').all().map(r=>({...r,draft:JSON.parse(r.draft),live:JSON.parse(r.live)}));
  const get=id=>{const r=db.prepare('SELECT * FROM entries WHERE id=?').get(id);return r&&{...r,draft:JSON.parse(r.draft),live:JSON.parse(r.live)}};
  const add=(id,kind,obj,live=false)=>db.prepare('INSERT INTO entries(id,kind,draft,live) VALUES(?,?,?,?)').run(id,kind,JSON.stringify(obj),live?JSON.stringify(obj):null);
  const pref=(id,fallback)=>{const r=db.prepare('SELECT value FROM prefs WHERE id=?').get(id);return r?JSON.parse(r.value):fallback};
  const setPref=(id,v)=>db.prepare('INSERT INTO prefs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value').run(id,JSON.stringify(v));
  if(!get('site')){
    const catalog = JSON.parse(await readFile(path.join(root,'fixtures','catalog.json'),'utf8'));
    const photos=[];
    for (const f of catalog) {
      const id=randomUUID();
      const sizes=await createFiles(media,id,await readFile(path.join(root,'fixtures',f.file)), 'DEMO  /  '+(f.credit||'Landscape').slice(0,38));
      photos.push([id,{...sizes,title:f.title,location:f.location||'',notes:f.notes||'',alt:f.title,credit:f.credit||'',source:f.source||'',license:f.license||'',demo:true}]);
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      add('site','site',siteDefaults,true);
      photos.forEach(([id,p])=>add(id,'photo',p,true));
      add('layout','layout',{collections:[]},true); add('ads','ads',adDefaults,true);
      db.exec('COMMIT');
    } catch(e){db.exec('ROLLBACK');throw e;}
  }
  if (!get('folio')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!get('folio')) add('folio','folio',initialFolio(),true);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  migrateThemes({db,get,add,rows,pref,setPref});
  migrateBirdCaptions({db,get});
  db.exec('CREATE TABLE IF NOT EXISTS section_selection(section TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,photo TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,PRIMARY KEY(section,photo))');
  db.exec('CREATE TABLE IF NOT EXISTS upload_placements(photo TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,batch TEXT NOT NULL,destination TEXT NOT NULL)');
  if(preserveSections)setPref('archived-starter-sections-v1',{sections:[],preserved:true});
  else archiveStarterSections({db,get,pref,setPref});
  const deletedPhoto=id=>Boolean(db.prepare('SELECT 1 FROM deleted_photos WHERE id=?').get(id));
  async function clearPhotoFiles(id){
    const directory=path.resolve(media,id);
    if(!/^[a-zA-Z0-9_-]+$/.test(id)||path.dirname(directory)!==path.resolve(media))throw Error('无效的照片目录。');
    await rm(directory,{recursive:true,force:true,maxRetries:3});
    db.prepare('UPDATE deleted_photos SET pending=0 WHERE id=?').run(id);
  }
  for(const {id} of db.prepare('SELECT id FROM deleted_photos WHERE pending=1').all()){
    try{await clearPhotoFiles(id)}catch(error){console.error('照片文件清理待重试',id,error.code)}
  }
  function unlinkPhoto(kind,value,id){
    if(kind==='collection'){
      value.photos=value.photos.filter(key=>key!==id);
      if(value.cover===id)value.cover=value.photos[0]||'';
      return;
    }
    const selected=heroSelection(value);
    if(selected.includes(id))setHeroSelection(value,selected.filter(photo=>photo!==id));
    for(const card of [...value.plates,...value.details]){
      if(card.image===id){card.image='';card.visible=false}
      if(card.target===id)card.target='';
    }
    for(const module of value.modules||[])module.photos=module.photos.filter(key=>key!==id);
  }
  function deleteSection(id,rev){
    db.exec('BEGIN IMMEDIATE');
    try{
      const section=get(id);
      if(section?.kind!=='collection')throw Object.assign(Error('子版块不存在，请刷新列表。'),{status:404});
      if(section.rev!==rev)throw Object.assign(Error('子版块已在其他窗口更新，请刷新后再删除。'),{status:409});
      // Remove references in both stages, without submitting other draft changes.
      const update=db.prepare('UPDATE entries SET draft=?,live=?,rev=rev+1 WHERE id=?');
      for(const key of ['layout','folio','ads']){
        const entry=get(key);
        if(!entry)continue;
        const next=structuredClone(entry);
        for(const value of [next.draft,next.live]){
          if(!value)continue;
          if(key==='layout'){
            for(const field of ['collections','order','coverOrder']){
              if(value[field])value[field]=value[field].filter(item=>item!==id);
            }
          }else if(key==='folio'){
            if(value.sectionCaptions)delete value.sectionCaptions[id];
            if(value.heroOrder)value.heroOrder=value.heroOrder.filter(item=>item!==id);
          }else if(value.collection===id){
            value.collection='';value.enabled=false;
          }
        }
        if(!isDeepStrictEqual(entry,next))update.run(JSON.stringify(next.draft),next.live?JSON.stringify(next.live):null,key);
      }
      db.prepare('DELETE FROM section_selection WHERE section=?').run(id);
      db.prepare("DELETE FROM entries WHERE id=? AND kind='collection'").run(id);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  async function deletePhoto(id,rev){
    db.exec('BEGIN IMMEDIATE');
    try{
      const photo=get(id);
      if(!photo&&!deletedPhoto(id))throw Object.assign(Error('照片不存在。'),{status:404});
      if(photo){
        if(photo.kind!=='photo')throw Object.assign(Error('请选择作品库中的照片。'),{status:400});
        if(photo.rev!==rev)throw Object.assign(Error('照片已在其他窗口更新，请刷新后再删除。'),{status:409});
        const update=db.prepare('UPDATE entries SET draft=?,live=?,rev=rev+1 WHERE id=?');
        for(const entry of db.prepare("SELECT id,kind,draft,live FROM entries WHERE kind IN ('collection','folio')").all()){
          const strip=raw=>{
            if(raw===null)return null;
            const value=JSON.parse(raw);
            unlinkPhoto(entry.kind,value,id);
            return JSON.stringify(value);
          };
          const draft=strip(entry.draft),live=strip(entry.live);
          if(draft!==entry.draft||live!==entry.live)update.run(draft,live,entry.id);
        }
        db.prepare('DELETE FROM messages WHERE photo=?').run(id);
        db.prepare('DELETE FROM prefs WHERE id=?').run('discussion:'+id);
        db.prepare('DELETE FROM entries WHERE id=?').run(id);
        db.prepare('INSERT INTO deleted_photos VALUES (?,1)').run(id);
      }
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error}
    try{await clearPhotoFiles(id)}catch{
      throw Object.assign(Error('作品已从图库移除，磁盘文件清理未完成，请重试删除。'),{status:503});
    }
  }
  function messagePage(status,requestedPage){
    const where=status==='all'?'':' WHERE status=?';
    const args=status==='all'?[]:[status];
    const total=db.prepare('SELECT COUNT(*) AS total FROM messages'+where).get(...args).total;
    const pageSize=50,pages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(requestedPage,pages);
    const messages=db.prepare('SELECT * FROM messages'+where+' ORDER BY created DESC,id DESC LIMIT ? OFFSET ?')
      .all(...args,pageSize,(page-1)*pageSize);
    return {messages,page,pages,total};
  }
  function catalog(preview = null, pending) {
    const entries = rows();
    const draftPhotos = new Set(preview?.kind === 'collection' ? preview.draft.photos : preview?.kind==='folio' ? newPhotoRefs(preview.draft,preview.live) : []);
    const all = entries.map(entry => {
      if(pending?.has(entry.id))return {...entry,live:pending.get(entry.id)};
      if (entry.id === preview?.id || (!entry.live && draftPhotos.has(entry.id))) {
        return {...entry, live: entry.draft};
      }
      return entry;
    }).filter(r => r.live);
    const photos=all.filter(r=>r.kind==='photo').map(r=>({id:r.id,...r.live,commentsOpen:!preview&&pref('discussion',true)&&pref('discussion:'+r.id,true)}));
    const visible=new Set(photos.map(p=>p.id));
    const collections=all.filter(r=>r.kind==='collection').map(r=>({...r.live,id:r.id,photos:r.live.photos.filter(k=>visible.has(k))})).filter(c=>c.photos.length || c.themeId || c.id === preview?.id);
    const layout=all.find(r=>r.kind==='layout')?.live;
    const order = new Set(layout?.collections || []);
    if(layout?.coverOrder){
      const ranks=new Map(layout.coverOrder.map((id,i)=>[id,i]));
      for(const c of collections)if(ranks.has(c.id))c.coverRank=ranks.get(c.id);
    }
    if (preview?.kind === 'collection') order.add(preview.id);
    let folio=all.find(r=>r.kind==='folio')?.live;
    if(folio.sectionCaptions||folio.heroOrder){
      const listed=new Set(collections.filter(c=>order.has(c.id)&&c.photos.length).map(c=>c.id));
      folio={...folio};
      if(folio.sectionCaptions)folio.sectionCaptions=Object.fromEntries(Object.entries(folio.sectionCaptions).filter(([id])=>listed.has(id)));
      if(folio.heroOrder)folio.heroOrder=folio.heroOrder.filter(id=>visible.has(id)||listed.has(id));
    }
    if(!preview&&folio?.modules){
      const hidden=new Set(folio.hiddenModules||[]);
      const modules=folio.modules.filter(m=>!hidden.has(m.id)).map(m=>({...m,photos:m.photos.filter(id=>visible.has(id))}));
      folio={...folio,modules,moduleOrder:folio.moduleOrder.filter(id=>!hidden.has(id))};
    }
    const homeIds=new Set(['plates','details'].filter(k=>!folio.hiddenModules?.includes(k)&&!folio.removedModules?.includes(k)).flatMap(k=>folio[k].filter(c=>c.visible).map(c=>c.target)));
    const themes=all.filter(r=>r.kind==='theme'&&(homeIds.has(r.id)||r.id===preview?.id)).map(r=>({id:r.id,...r.live}));
    return {site:get('site').live,folio,themes,photos,collections:[...order].map(id=>collections.find(c=>c.id===id)).filter(Boolean),ads:get('ads').live};
  }
  return {db,media,get,rows,add,pref,setPref,catalog,messagePage,deleteSection,deletePhoto,deletedPhoto};
  }catch(error){db.close();throw error}
}
