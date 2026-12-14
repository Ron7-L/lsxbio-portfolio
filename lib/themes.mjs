import {sectionCaptions} from '../public/carousel.js';

// Backfill this portfolio's original bird series once. Keep draft and published
// captions independent, including intentionally empty fields.
export function migrateBirdCaptions({db,get}){
  const birds=get('lin-jian-niao-shi');
  if(birds?.kind!=='collection')return;
  const home=get('folio');
  let sections;
  for(const stage of ['draft','live']){
    const f=home[stage];
    if(!f||birds[stage]?.title!=='枝头有鸟'||f.sectionCaptions?.[birds.id])continue;
    sections??=db.prepare("SELECT id, json_extract(draft,'$.title') AS draft, json_extract(live,'$.title') AS live FROM entries WHERE kind='collection'").all();
    const captions=sectionCaptions(f,sections.map(row=>({id:row.id,title:row[stage]})));
    captions[birds.id]??={eyebrow:'鸟类摄影',subtitle:'停栖、衔虫与展翅'};
    f.sectionCaptions=captions;
  }
  if(sections)db.prepare("UPDATE entries SET draft=?, live=?, rev=rev+1 WHERE id='folio' AND rev=?")
    .run(JSON.stringify(home.draft),home.live?JSON.stringify(home.live):null,home.rev);
}

// Upgrade the two four-card rows without deriving relationships from photo order.
export function migrateThemes({db,get,add,rows,pref,setPref}) {
  if(pref('theme-pages',false))return;
  db.exec('BEGIN IMMEDIATE');
  try {
    if(!pref('theme-pages',false)){
      const folio=get('folio'),layout=get('layout');
      const collections=rows().filter(row=>row.kind==='collection');
      const save=db.prepare('UPDATE entries SET draft=?,live=?,rev=rev+1 WHERE id=?');
      const pairs=new Map();
      for(const key of ['plates','details']){
        const liveCards=folio.live[key], draftCards=folio.draft[key];
        const available=new Set(liveCards);
        // Match identifiable cards before pairing any edited titles by position.
        for(const card of draftCards){
          const found=[...available].find(c=>c.title===card.title||(card.target&&card.target===c.target));
          if(found){pairs.set(found,card);available.delete(found)}
        }
        const remaining=draftCards.filter(c=>![...pairs.values()].includes(c));
        for(const card of available)pairs.set(card,remaining.shift());
      }
      for(const key of ['plates','details']){
        for(const [index,live] of folio.live[key].entries()){
          const draft=pairs.get(live),id='theme-'+key+'-'+(index+1);
          const scenic=key==='plates'&&index===0&&['云南风光','传世东方','山水风光'].includes(live.title);
          const name=title=>scenic&&['云南风光','传世东方'].includes(title)?'山水风光':title;
          const title=name(live.title);
          add(id,'theme',{title,intro:''},true);
          for(const [stage,card] of [['live',live],['draft',draft]]){
            const section=collections.find(c=>c.id===card.target);
            if(section?.[stage]&&!section[stage].themeId)section[stage].themeId=id;
            card.target=id;card.title=name(card.title);
          }
          if(draft.title!==title)save.run(JSON.stringify({title:draft.title,intro:''}),JSON.stringify({title,intro:''}),id);
          if(scenic){
            for(const [slug,label] of [['yunnan','云南风光'],['taihang','太行山风光']]){
              if(collections.some(c=>c.live?.title===label||c.draft.title===label))continue;
              const sectionId='section-'+slug;
              add(sectionId,'collection',{title:label,intro:'',themeId:id,photos:[],cover:''},true);
              for(const stage of ['live','draft'])layout[stage].collections.push(sectionId);
            }
          }
        }
      }
      for(const r of [...collections,layout,folio])save.run(JSON.stringify(r.draft),r.live?JSON.stringify(r.live):null,r.id);
      setPref('theme-pages',true);
    }
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error}
}

export function validateSectionAdditions(store,sectionId,added){
  if(!added.length)return;
  const selected=new Set(added);
  if(added.some(id=>store.get(id)?.draft.demo!==false))throw Object.assign(Error('只能选入作品库中已上传的照片。'),{status:400});
  for(const row of store.db.prepare("SELECT draft,live FROM entries WHERE kind='collection' AND id!=?").all(sectionId)){
    for(const value of [JSON.parse(row.draft),JSON.parse(row.live)]){
      const id=value?.photos.find(photo=>selected.has(photo));
      if(id)throw Object.assign(Error('「'+store.get(id).draft.title+'」已归入「'+value.title+'」。请先在原子版块移出并提交。'),{status:409});
    }
  }
}
