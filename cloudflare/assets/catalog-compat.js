import {sectionCaptions} from './carousel.js';

// One stable key per legacy homepage card, shared with the SQLite upgrade.
export function legacyTheme(group,index,title){
  const scenic=group==='plates'&&index===0&&['云南风光','传世东方'].includes(title);
  return {id:'theme-'+group+'-'+(index+1),title:scenic?'山水风光':title,intro:''};
}

export function birdCaptions(folio,sections){
  const id='lin-jian-niao-shi';
  if(!sections.some(c=>c.id===id&&c.title==='枝头有鸟')||folio.sectionCaptions?.[id])return folio.sectionCaptions;
  return {...sectionCaptions(folio,sections),[id]:{eyebrow:'鸟类摄影',subtitle:'停栖、衔虫与展翅'}};
}

// The independently deployed frontend can still receive a v1 catalog. Keep all
// original photo and series IDs (including deep links) and only use explicit links.
export function compatibleCatalog(catalog){
  if(Array.isArray(catalog.themes))return catalog;
  const themes=[],folio={...catalog.folio};
  const collections=catalog.collections.map(c=>({...c}));
  for(const group of ['plates','details']){
    folio[group]=(folio[group]||[]).map((card,index)=>{
      const theme=legacyTheme(group,index,card.title);
      themes.push(theme);
      const section=collections.find(c=>c.id===card.target);
      if(section&&!section.themeId)section.themeId=theme.id;
      return {...card,title:theme.title,target:theme.id};
    });
  }
  folio.sectionCaptions=birdCaptions(folio,collections);
  return {...catalog,folio,themes,collections};
}
