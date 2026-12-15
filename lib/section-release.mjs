import {createHash} from 'node:crypto';
import {mergeUploadOrder} from '../public/composition.js';
import {validateSectionAdditions} from './themes.mjs';

export function recordSelection(store,section,photos){
  const live=new Set(section.live?.photos);
  const insert=store.db.prepare('INSERT OR IGNORE INTO section_selection(section,photo) VALUES(?,?)');
  for(const id of photos)if(!live.has(id))insert.run(section.id,id);
}

export function releaseSelection(store){
  const entries=new Map(store.rows().map(r=>[r.id,r]));
  const receipts=new Map();
  for(const {section,photo} of store.db.prepare('SELECT section,photo FROM section_selection').all()){
    if(!receipts.has(section))receipts.set(section,new Set());
    receipts.get(section).add(photo);
  }
  const groups=[];
  for(const id of entries.get('layout').live.collections){
    const entry=entries.get(id),picked=receipts.get(id);
    if(!entry?.live||!picked)continue;
    const live=new Set(entry.live.photos);
    const photos=entry.draft.photos.filter(p=>picked.has(p)&&!live.has(p)).map(p=>{
      const row=entries.get(p);return {id:p,rev:row.rev,title:(row.live||row.draft).title};
    });
    if(photos.length)groups.push({id,rev:entry.rev,title:[entries.get(entry.live.themeId)?.live?.title,entry.live.title].filter(Boolean).join(' › '),photos});
  }
  return {groups,version:createHash('sha256').update(JSON.stringify(groups)).digest('hex')};
}

// The confirmation screen and the commit must include exactly the same selections.
// Project them in memory so opening the dialog never submits a draft.
export function projectSelection(store,selection){
  const pending=new Map();
  for(const group of selection.groups){
    const r=store.get(group.id),ids=group.photos.map(p=>p.id);
    const selected=new Set([...r.live.photos,...ids]);
    r.live.photos=mergeUploadOrder(r.live.photos,r.draft.photos.filter(id=>selected.has(id)));
    r.live.cover||=r.live.photos[0];
    pending.set(r.id,r.live);
    for(const id of ids){
      const photo=store.get(id);
      if(!photo.live)pending.set(id,photo.draft);
    }
  }
  return pending;
}

export function applySelection(store,version){
  const selection=releaseSelection(store);
  if((selection.groups.length||version!==undefined)&&selection.version!==version)throw Object.assign(Error('选片已变化，请重新核对发布清单。'),{status:409});
  const publish=store.db.prepare('UPDATE entries SET live=draft,rev=rev+1 WHERE id=? AND live IS NULL');
  const save=store.db.prepare('UPDATE entries SET live=?,rev=rev+1 WHERE id=?');
  const clear=store.db.prepare('DELETE FROM section_selection WHERE section=? AND photo=?');
  const pending=projectSelection(store,selection);
  for(const group of selection.groups){
    const live=pending.get(group.id),ids=group.photos.map(p=>p.id);
    validateSectionAdditions(store,group.id,ids);
    if(live.photos.length>3000)throw Object.assign(Error('子版块已满，请先提交移出操作。'),{status:409});
    for(const id of ids){publish.run(id);clear.run(group.id,id)}
    save.run(JSON.stringify(live),group.id);
  }
}
