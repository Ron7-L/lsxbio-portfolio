const legacySlots=['heroImage','secondHeroImage','thirdHeroImage'];

export function heroSelection(folio){
  return [...new Set([...legacySlots.map(key=>folio[key]),...(folio.extraHeroImages||[])].filter(Boolean))];
}

export function setHeroSelection(folio,selection){
  const ids=[...new Set(selection.filter(Boolean))];
  legacySlots.forEach((key,index)=>{folio[key]=ids[index]||''});
  folio.extraHeroImages=ids.slice(legacySlots.length);
}

export function replaceHeroPhoto(folio,index,id){
  const ids=heroSelection(folio);
  if(!id)ids.splice(index,1);
  else{
    const previous=ids.indexOf(id);
    if(previous!==-1)ids[previous]=ids[index];
    ids[index]=id;
  }
  setHeroSelection(folio,ids);
}

export function carouselSlides(folio,photos,collections){
  const eligible=new Map(photos.filter(p=>p.demo===false).map(p=>[p.id,p]));
  const firstSeries=new Map();
  for(const series of collections){
    for(const id of series.photos)if(!firstSeries.has(id))firstSeries.set(id,series);
  }
  const slides=new Map();
  function add(id,series,automatic){
    if(eligible.has(id)&&!slides.has(id))slides.set(id,{photo:eligible.get(id),series,automatic});
  }
  for(const id of heroSelection(folio))add(id,firstSeries.get(id),false);
  for(const series of collections){
    const cover=series.photos.includes(series.cover)?series.cover:series.photos[0];
    add(cover,series,true);
  }
  return [...slides.values()];
}
