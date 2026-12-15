import * as sqlite from 'node:sqlite';
import {copyFile,link,lstat,mkdir,mkdtemp,rename,rm} from 'node:fs/promises';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {openStore} from './store.mjs';

const database='portfolio.sqlite';
const renditions=['original','thumb.jpg','cover.jpg','full.jpg'];
const inspect=file=>lstat(file).catch(error=>{if(error.code!=='ENOENT')throw error});
const current=db=>db.prepare("SELECT value FROM prefs WHERE id='theme-pages'").get()?.value==='true';

// Config, authentication and the tunnel stay at the original storage root.
// Never initialize an empty library over a partial restore.
export async function studioStorage(storage){
  const next=path.join(storage,'studio-v2');
  if(!await inspect(next))return storage;
  const file=path.join(next,database);
  if(!(await inspect(file))?.size)throw Error('新版数据库不完整，请恢复 studio-v2 备份。');
  const db=new sqlite.DatabaseSync(file,{readOnly:true});
  try{
    if(!current(db)||!db.prepare("SELECT 1 FROM entries WHERE id='site'").get())
      throw Error('新版数据库缺少必要记录，请检查备份。');
  }finally{db.close()}
  return next;
}

async function duplicateMedia(storage,temp,photos){
  // The uploader creates immutable files under a fresh ID. Each version gets
  // its own directory entries so unpublishing/deleting cannot break rollback.
  for(const {id} of photos){
    if(!/^[\w-]+$/.test(id))throw Error('无效的照片编号。');
    const dir=path.join(temp,'media',id);
    await mkdir(dir,{recursive:true});
    for(const name of renditions){
      const from=path.join(storage,'media',id,name),to=path.join(dir,name);
      const info=await inspect(from);
      if(!info?.isFile()||!info.size)throw Error('升级中止，缺少照片文件 '+id+'/'+name);
      try{await link(from,to)}catch(error){
        if(!['EPERM','EACCES','EXDEV','EMLINK','ENOTSUP','ENOSYS'].includes(error.code))throw error;
        await copyFile(from,to);
      }
    }
  }
}

function validate(db){
  if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok'||db.prepare('PRAGMA foreign_key_check').get())
    throw Error('数据库完整性检查未通过。');
  for(const id of ['site','folio','layout','ads']){
    if(!db.prepare('SELECT 1 FROM entries WHERE id=? AND live IS NOT NULL').get(id))
      throw Error('数据库缺少已发布记录 '+id);
  }
}

function verifyCopy(source,copy){
  // The only adapted entries are the two home card rows and their theme links.
  // Fail before switching if a draft, publication or selection would be lost.
  const read=copy.db.prepare('SELECT kind,draft,live FROM entries WHERE id=?');
  for(const row of source.prepare('SELECT * FROM entries').iterate()){
    const next=read.get(row.id);
    if(next?.kind!==row.kind)throw Error('升级检查发现记录丢失。');
    for(const stage of ['draft','live']){
      if(row[stage]===next[stage])continue;
      const old=JSON.parse(row[stage]),value=JSON.parse(next[stage]);
      if(row.kind==='collection'&&value&&old&&!old.themeId){
        delete old.themeId;
        delete value.themeId;
      }
      if(row.kind==='folio'&&value&&old){
        for(const group of ['plates','details']){
          for(const [i,card] of value[group].entries()){
            if(copy.get(card.target)?.kind!=='theme')throw Error('首页主题关联不完整。');
            for(const key of ['target','title']){
              delete card[key];
              delete old[group][i][key];
            }
          }
        }
        for(const id of Object.keys(value.sectionCaptions||{})){
          if(!Object.hasOwn(old.sectionCaptions||{},id))delete value.sectionCaptions[id];
        }
        if(!old.sectionCaptions)delete value.sectionCaptions;
      }
      if(!isDeepStrictEqual(value,old))throw Error('升级检查发现原有资料发生变化，请检查旧库。');
    }
  }
}

export async function openStudio(root,storage){
  const active=await studioStorage(storage);
  const file=path.join(active,database);
  if(active!==storage||!await inspect(file))return openStore(root,active);
  const source=new sqlite.DatabaseSync(file,{readOnly:true});
  let temp;
  try{
    if(current(source))return openStore(root,storage);
    if(!sqlite.backup)throw Error('旧库升级需要 Node.js 22.16 或更高的 22.x 版本。');
    const version=()=>source.prepare('PRAGMA data_version').get().data_version;
    const before=version();
    validate(source);
    temp=await mkdtemp(path.join(storage,'.upgrade-v2-'));
    await sqlite.backup(source,path.join(temp,database));
    const photos=source.prepare("SELECT id FROM entries WHERE kind='photo'").all();
    await duplicateMedia(storage,temp,photos);
    const copy=await openStore(root,temp,{preserveSections:true});
    try{
      validate(copy.db);
      verifyCopy(source,copy);
      copy.catalog();
      copy.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    }finally{copy.db.close()}
    if(version()!==before)throw Error('旧库仍在写入，请先停止旧版后台再升级。');
    const next=path.join(storage,'studio-v2');
    await rename(temp,next);
    temp=undefined;
    return openStore(root,next);
  }finally{
    source.close();
    if(temp)await rm(temp,{recursive:true,force:true,maxRetries:3});
  }
}
