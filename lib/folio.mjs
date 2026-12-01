export const houseImages = ['lakeside','garden','court','water','wood'];

export function initialFolio() {
  const assets = houseImages.slice(1);
  const plates = [
    ['传世东方','白墙黛瓦，藏一庭山水'],
    ['诗意隐居','檐下光阴，庭中风声'],
    ['湖居写意','向水而居，随山入画'],
    ['自然和鸣','竹影摇窗，松风入林']
  ];
  const details = [
    ['湖','Lake','水面之镜','一池春水，收住半庭天光。','lakeside'],
    ['光','Shadow','庭中光影','日光沿着廊柱缓缓移动。','court'],
    ['山','Mountain','山水之间','远山在水中留下轮廓。','water'],
    ['色','Colour','风过竹林','风吹过，青绿有了深浅。','wood']
  ];
  return {
    eyebrow:'山水摄影 · 四时影集', title:'波光影动，湖居大境', subtitle:'借自然光影，记山水之间',
    inscription:'借以自然之美，留存眼前之景', heroImage:'', secondHeroImage:'', thirdHeroImage:'', focus:53,
    plateMark:'藏', plateTitle:'东方雅韵', detailMark:'揽', detailTitle:'湖光山色',
    plates:plates.map(([title,caption],i)=>({title,caption,image:assets[i],target:'',visible:true})),
    details:details.map(([mark,english,title,caption,image])=>({mark,english,title,caption,image,target:'',visible:true}))
  };
}

export function cleanFolio(value,{str,get,fail}) {
  function image(value) {
    if(houseImages.includes(value) || (typeof value==='string'&&get(value)?.kind==='photo')) return value;
    fail(400,'请从图库中选择有效图片。');
  }
  function target(value) {
    if(value==='' || (typeof value==='string'&&['photo','collection'].includes(get(value)?.kind))) return value;
    fail(400,'链接的作品或系列不存在。');
  }
  function heroImage(id) {
    if (!id) return '';
    const entry=get(id);
    if (entry?.kind==='photo' && entry.draft.demo===false) return id;
    fail(400,'轮播图请选择自己上传的作品。');
  }
  function cards(items,detail) {
    if(!Array.isArray(items)||items.length!==4)fail(400,'每组编排包含四张题签。');
    return items.map(item=>{
      if(!item || typeof item!=='object' || typeof item.visible!=='boolean')fail(400,'题签内容不完整。');
      return {
        title:str(item.title,16,true),caption:str(item.caption,52),image:image(item.image),target:target(item.target),visible:item.visible,
        ...(detail?{mark:str(item.mark,2,true),english:str(item.english,20)}:{})
      };
    });
  }
  if(!Number.isInteger(value.focus)||value.focus<0||value.focus>100)fail(400,'首图裁切位置需在 0 到 100 之间。');
  return {
    eyebrow:str(value.eyebrow,40),title:str(value.title,32,true),subtitle:str(value.subtitle,60),inscription:str(value.inscription,30),
    heroImage:heroImage(value.heroImage),secondHeroImage:heroImage(value.secondHeroImage),thirdHeroImage:heroImage(value.thirdHeroImage),
    focus:value.focus,plateMark:str(value.plateMark,2,true),plateTitle:str(value.plateTitle,20,true),
    detailMark:str(value.detailMark,2,true),detailTitle:str(value.detailTitle,20,true),
    plates:cards(value.plates,false),details:cards(value.details,true)
  };
}
