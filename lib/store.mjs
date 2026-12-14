import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { readFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { createFiles } from './media.mjs';
import { initialFolio } from './folio.mjs';
import {migrateThemes,migrateBirdCaptions} from './themes.mjs';
import {heroSelection,setHeroSelection} from '../public/carousel.js';
import {newPhotoRefs} from '../public/composition.js';

export const siteDefaults = {name:'LSXBIO',about:'这里收录山野、林间与水岸的影像。每个系列保留独立的选片顺序和拍摄笔记。',contact:'',signature:'LSXBIO',copyright:'LSXBIO'};
export const adDefaults = {enabled:false, publisher:'',slot:'',collection:''};
export async function openStore(root, storage) {
  await mkdir(storage,{recursive:true});
  const media = path.join(storage,'media');
  const db = new DatabaseSync(path.join(storage,'portfolio.sqlite'));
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
    const photos=[], groups=new Map();
    for (const f of catalog) {
      const id=randomUUID();
      const sizes=await createFiles(media,id,await readFile(path.join(root,'fixtures',f.file)), 'DEMO  /  '+(f.credit||'Landscape').slice(0,38));
      photos.push([id,{...sizes,title:f.title,location:f.location||'',notes:f.notes||'',alt:f.title,credit:f.credit||'',source:f.source||'',license:f.license||'',demo:true}]);
      const key=f.series||'山野'; if(!groups.has(key))groups.set(key,[]);groups.get(key).push(id);
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      add('site','site',siteDefaults,true);
      photos.forEach(([id,p])=>add(id,'photo',p,true));
      const ids=[]; const descriptions={'山野':'峰岭、山谷与高处的光。','水岸':'沿水面与海岸寻找开阔的风景。','林间':'树林里的层次、阴影与晨光。'};
      for(const [title,photoIds] of groups){const id=randomUUID();ids.push(id);add(id,'collection',{title,intro:descriptions[title]||'',photos:photoIds,cover:photoIds[0]},true)}
      add('layout','layout',{collections:ids},true); add('ads','ads',adDefaults,true);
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
  function catalog(preview = null) {
    const entries = rows();
    const draftPhotos = new Set(preview?.kind === 'collection' ? preview.draft.photos : preview?.kind==='folio' ? newPhotoRefs(preview.draft,preview.live) : []);
    const all = entries.map(entry => {
      if (entry.id === preview?.id || (!entry.live && draftPhotos.has(entry.id))) {
        return {...entry, live: entry.draft};
      }
      return entry;
    }).filter(r => r.live);
    const photos=all.filter(r=>r.kind==='photo').map(r=>({id:r.id,...r.live,commentsOpen:!preview&&pref('discussion',true)&&pref('discussion:'+r.id,true)}));
    const visible=new Set(photos.map(p=>p.id));
    const collections=all.filter(r=>r.kind==='collection').map(r=>({...r.live,id:r.id,photos:r.live.photos.filter(k=>visible.has(k))})).filter(c=>c.photos.length || c.themeId || c.id === preview?.id);
    const order = new Set(all.find(r=>r.kind==='layout')?.live.collections || []);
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
  return {db,media,get,rows,add,pref,setPref,catalog,messagePage,deletePhoto,deletedPhoto};
}
