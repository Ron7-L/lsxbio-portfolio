import {fonts,roleMap,MAX_GALLERIES,MAX_GALLERY_PHOTOS} from '../public/composition.js';
export const houseImages = ['lakeside','garden','court','water','wood'];
// Keep the former second group's lettering settings when an old draft is saved.
const savedDetailRoles={...roleMap.details,symbol:true,translation:true};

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
    if(value==='' || (typeof value==='string'&&get(value)?.kind==='theme')) return value;
    fail(400,'首页入口对应的主题不存在。');
  }
  function heroImage(id) {
    if (!id) return '';
    const entry=get(id);
    if (entry?.kind==='photo' && entry.draft.demo===false) return id;
    fail(400,'轮播图请选择自己上传的作品。');
  }
  const extra=value.extraHeroImages??[];
  if(!Array.isArray(extra)||extra.some(id=>typeof id!=='string'||!id))fail(400,'轮播选片无效。');
  const first=[value.heroImage,value.secondHeroImage,value.thirdHeroImage];
  if(new Set(extra).size!==extra.length||extra.some(id=>first.includes(id)))fail(400,'轮播选片重复。');
  const order=value.heroOrder;
  if(order!==undefined){
    const selected=new Set([...first,...extra].filter(Boolean));
    if(!Array.isArray(order)||new Set(order).size!==order.length||
       order.some(id=>typeof id!=='string'||(!selected.has(id)&&get(id)?.kind!=='collection'))){
      fail(400,'轮播顺序无效，请刷新后重试。');
    }
  }
  function typography(styles, roles) {
    const result={};
    for(const [key,s] of Object.entries(styles??{})){
      // Older covers may still carry the removed photo shortcut's style.
      if(roles===roleMap.hero&&key==='enter')continue;
      if(!Object.hasOwn(roles,key)||!s||typeof s!=='object')fail(400,'文字设置无效。');
      const rule={};
      if(s.visible!==undefined){
        if(typeof s.visible!=='boolean')fail(400,'请选择文字是否显示。');
        rule.visible=s.visible;
      }
      if(s.font){
        if(!Object.hasOwn(fonts,s.font))fail(400,'请选择可用字体。');
        rule.font=s.font;
      }
      for(const device of ['desktop','mobile']){
        if(s[device]==null)continue;
        if(!Number.isInteger(s[device])||s[device]<8||s[device]>160)fail(400,'字号范围为 8 至 160 像素。');
        rule[device]=s[device];
      }
      if(s.color){
        if(!/^#[0-9a-f]{6}$/i.test(s.color))fail(400,'请选择有效的文字颜色。');
        rule.color=s.color;
      }
      result[key]=rule;
    }
    return result;
  }
  function cards(items,detail) {
    if(!Array.isArray(items)||items.length!==4)fail(400,'每组编排包含四张题签。');
    return items.map(item=>{
      if(!item || typeof item!=='object' || typeof item.visible!=='boolean')fail(400,'题签内容不完整。');
      return {
        title:str(item.title,16,true),caption:str(item.caption,52),image:!item.visible&&item.image===''?'':image(item.image),target:target(item.target),visible:item.visible,
        ...(detail?{mark:str(item.mark,2,true),english:str(item.english,20)}:{}),
        ...(item.textStyles?{textStyles:typography(item.textStyles,detail?savedDetailRoles:roleMap.plates)}:{})
      };
    });
  }
  if(!Number.isInteger(value.focus)||value.focus<0||value.focus>100)fail(400,'首图裁切位置需在 0 到 100 之间。');
  const members=new Set(['hero','plates','details','inner']);
  const modules=value.modules??[];
  if(!Array.isArray(modules)||modules.length>MAX_GALLERIES)fail(400,'首页最多支持 60 个自建模块。');
  const validatedPhotos=new Set();
  function isPhoto(id){
    if(validatedPhotos.has(id))return true;
    if(typeof id!=='string'||get(id)?.kind!=='photo')return false;
    validatedPhotos.add(id);return true;
  }
  const galleries=modules.map(m=>{
    if(!m||!/^m-[a-z0-9-]{1,64}$/.test(m.id)||members.has(m.id))fail(400,'模块编号无效或重复。');
    members.add(m.id);
    if(!['grid','wide'].includes(m.layout))fail(400,'请选择有效的图片布局。');
    if(Array.isArray(m.photos)&&m.photos.length>MAX_GALLERY_PHOTOS)fail(400,'每个模块最多 500 张照片，请减少选片后再保存。');
    if(!Array.isArray(m.photos)||new Set(m.photos).size!==m.photos.length||m.photos.some(id=>!isPhoto(id)))fail(400,'模块选片无效或重复。');
    return {id:m.id,title:str(m.title,60,true),intro:str(m.intro,300),layout:m.layout,photos:m.photos};
  });
  function moduleIds(ids) {
    if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>!members.has(id)||['hero','inner'].includes(id)))fail(400,'模块编排无效。');
    return ids;
  }
  const removedModules=value.removedModules??[];
  if(!Array.isArray(removedModules)||new Set(removedModules).size!==removedModules.length||removedModules.some(id=>!['hero','plates','details'].includes(id)))fail(400,'预设模块无效。');
  const styles={};
  for(const [id,s] of Object.entries(value.textStyles??{})){
    if(!members.has(id))fail(400,'找不到文字所属模块。');
    styles[id]=typography(s,id==='details'?savedDetailRoles:roleMap[id]||roleMap.gallery);
  }
  let sectionCaptions;
  if(value.sectionCaptions!==undefined){
    const captions=value.sectionCaptions;
    if(!captions||typeof captions!=='object'||Array.isArray(captions))fail(400,'轮播配文格式有误。');
    sectionCaptions=Object.fromEntries(Object.entries(captions).map(([id,copy])=>{
      if(get(id)?.kind!=='collection'||!copy||typeof copy!=='object'||Array.isArray(copy))fail(400,'请检查轮播配文所属的子版块。');
      const fields={};
      for(const [key,max] of [['eyebrow',40],['subtitle',60],['inscription',30]]){
        if(Object.hasOwn(copy,key))fields[key]=str(copy[key],max);
      }
      return [id,fields];
    }));
  }
  return {
    eyebrow:str(value.eyebrow,40),title:str(value.title,32,true),subtitle:str(value.subtitle,60),inscription:str(value.inscription,30),
    ...(sectionCaptions?{sectionCaptions}:{}),
    heroImage:heroImage(value.heroImage),secondHeroImage:heroImage(value.secondHeroImage),thirdHeroImage:heroImage(value.thirdHeroImage),
    extraHeroImages:extra.map(heroImage),
    ...(order!==undefined?{heroOrder:order}:{}),
    focus:value.focus,plateMark:str(value.plateMark,2,true),plateTitle:str(value.plateTitle,20,true),
    detailMark:str(value.detailMark,2,true),detailTitle:str(value.detailTitle,20,true),
    plates:cards(value.plates,false),details:cards(value.details,true),
    modules:galleries,moduleOrder:moduleIds(value.moduleOrder??[]),hiddenModules:moduleIds(value.hiddenModules??[]),textStyles:styles,
    ...(removedModules.length?{removedModules}:{}),
    plateLabel:str(value.plateLabel??'摄影系列',32),plateEnglish:str(value.plateEnglish??'PHOTOGRAPHIC SERIES',60),
    detailLabel:str(value.detailLabel??'摄影系列',32),detailEnglish:str(value.detailEnglish??'PHOTOGRAPHIC SERIES',60)
  };
}
