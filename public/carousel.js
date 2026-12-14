const legacySlots=['heroImage','secondHeroImage','thirdHeroImage'];

export function heroSelection(folio){
  return [...new Set([...legacySlots.map(key=>folio[key]),...(folio.extraHeroImages||[])].filter(Boolean))];
}

export function setHeroSelection(folio,selection){
  const ids=[...new Set(selection.filter(Boolean))];
  if(folio.heroOrder){
    const old=new Set(heroSelection(folio)),keep=new Set(ids);
    folio.heroOrder=folio.heroOrder.filter(key=>!old.has(key)||keep.has(key));
  }
  legacySlots.forEach((key,index)=>{folio[key]=ids[index]||''});
  folio.extraHeroImages=ids.slice(legacySlots.length);
}

export function replaceHeroPhoto(folio,index,id){
  const ids=heroSelection(folio);
  if(!id)ids.splice(index,1);
  else{
    const previous=ids.indexOf(id);
    const old=ids[index];
    if(folio.heroOrder)folio.heroOrder=folio.heroOrder.map(key=>key===old?id:key===id?old:key);
    if(previous!==-1)ids[previous]=ids[index];
    ids[index]=id;
  }
  setHeroSelection(folio,ids);
}

// Old homepages had one set of captions. Only carry it over to a single
// matching section. Photo membership, never the old title, identifies a slide.
export function sectionCaptions(folio,collections){
  if(folio.sectionCaptions)return folio.sectionCaptions;
  const matches=collections.filter(c=>c.title&&c.title===folio.title);
  if(matches.length!==1)return {};
  const {eyebrow='',subtitle='',inscription=''}=folio;
  return {[matches[0].id]:{eyebrow,subtitle,inscription}};
}

export function bannerFor(slide,folio,captions){
  const {series,photo}=slide||{};
  const copy=series?captions[series.id]:photo?null:folio;
  // Missing fields use the current work. An explicitly cleared field stays empty.
  const work=series&&photo?.title!==series.title?photo?.title||'':'';
  const subtitle=copy?.subtitle??work;
  return {
    title:series?.title||photo?.title||folio.title,
    count:series?.photos.length||0,
    eyebrow:copy?.eyebrow??(series?'摄影作品':''),
    subtitle,
    inscription:copy?.inscription??(subtitle&&subtitle!==work?work:'')
  };
}

// Manual photos and linked covers share a single order. A linked slot follows
// its collection even when the photographer changes that collection's cover.
const slotKey=row=>row.automatic?row.series.id:row.id;

export function setCarouselOrder(folio,rows){
  setHeroSelection(folio,rows.filter(row=>!row.automatic).map(row=>row.id));
  folio.heroOrder=rows.map(slotKey);
}

export function carouselRows(folio,photos,collections){
  const eligible=new Map(photos.filter(p=>p.demo===false).map(p=>[p.id,p]));
  const firstSeries=new Map();
  const covers=collections.some(c=>c.coverRank!=null)
    ?[...collections].sort((a,b)=>(a.coverRank??Infinity)-(b.coverRank??Infinity)):collections;
  for(const series of covers){
    for(const id of series.photos)if(!firstSeries.has(id))firstSeries.set(id,series);
  }
  const rows=new Map();
  for(const [selectionIndex,id] of heroSelection(folio).entries()){
    rows.set(id,{id,photo:eligible.get(id),series:firstSeries.get(id),automatic:false,selectionIndex});
  }
  for(const series of covers){
    const id=series.photos.includes(series.cover)?series.cover:series.photos[0];
    if(eligible.has(id)&&!rows.has(id))rows.set(id,{id,photo:eligible.get(id),series,automatic:true});
  }
  const ordered=[...rows.values()];
  if(folio.heroOrder){
    const rank=new Map(folio.heroOrder.map((key,i)=>[key,i]));
    const position=row=>rank.get(slotKey(row))??rank.size;
    ordered.sort((a,b)=>position(a)-position(b));
  }
  return ordered;
}

export function carouselSlides(folio,photos,collections){
  return carouselRows(folio,photos,collections).filter(row=>row.photo)
    .map(({photo,series,automatic})=>({photo,series,automatic}));
}
