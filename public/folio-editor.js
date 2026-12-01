import {esc as e,media} from './shared.js';

const house = {lakeside:'湖畔暮色',garden:'园林',court:'庭院',water:'山湖',wood:'林间'};
function field(key,label,value,max,required=false) {
  return `<label>${label}<input data-key="${key}" value="${e(value)}" maxlength="${max}" ${required?'required':''}></label>`;
}
function options(items,selected) {
  return items.map(([value,label])=>`<option value="${e(value)}" ${selected===value?'selected':''}>${e(label)}</option>`).join('');
}
export function mountFolioEditor(form, value, entries) {
  const photos=entries.filter(r=>r.kind==='photo'&&r.live);
  const publishedOrder=entries.find(r=>r.kind==='layout')?.live?.collections||[];
  const visiblePhotos=new Set(photos.map(p=>p.id));
  const series=entries.filter(r=>r.kind==='collection'&&publishedOrder.includes(r.id)&&r.live?.photos.some(id=>visiblePhotos.has(id)));
  function select(key,label,items,selected){
    if(selected&&!items.some(item=>item[0]===selected))items.push([selected,'当前未展示，发布页使用备用内容']);
    return `<label>${label}<select data-key="${key}">${options(items,selected)}</select></label>`;
  }
  const cardImages=[...Object.entries(house).map(([k,v])=>[k,'设计底图 · '+v]),...photos.map(p=>[p.id,p.live.title])];
  const heroImages=[['','跟随系列封面顺序'],...photos.filter(p=>p.live.demo===false).map(p=>[p.id,p.live.title])];
  function picture(key,selected,label='展示图片',items=cardImages){
    return `<div class="folio-picture">${select(key,label,[...items],selected)}<img alt="选图预览" loading="lazy"></div>`;
  }
  function heroPicture(key,label){
    const id=value[key];
    const uploaded=entries.some(p=>p.id===id && p.kind==='photo' && p.draft.demo===false);
    return picture(key,uploaded?id:'',label,heroImages);
  }
  function targets(val) {
    return select('target','点击后前往',[['','跟随现有编排'],...series.map(r=>[r.id,'系列 · '+r.live.title]),...photos.map(r=>[r.id,'作品 · '+r.live.title])],val);
  }
  function row(card,detail) {
    return `<details class="folio-card"><summary><span>${e(card.title)}</span></summary><div class="folio-fields">
      <label class="check"><input data-key="visible" type="checkbox" ${card.visible?'checked':''}>显示此栏</label>
      ${detail?field('mark','题字',card.mark,2,true)+field('english','英文小字',card.english,20):''}
      ${field('title','标题',card.title,16,true)}${field('caption','题注',card.caption,52)}
      ${picture('image',card.image)}${targets(card.target)}
      <div class="tools"><button type="button" data-move="-1">向前移动</button><button type="button" data-move="1">向后移动</button></div>
      </div></details>`;
  }
  const el=form.querySelector('.folio-config');
  el.innerHTML=`<fieldset><legend>首屏题字</legend><div class="folio-fields" data-fields>
    ${heroPicture('heroImage','轮播首图')}
    ${heroPicture('secondHeroImage','轮播第二张')}
    ${heroPicture('thirdHeroImage','轮播第三张')}
    <label>首图裁切中心（上下）<input data-key="focus" type="range" min="0" max="100" value="${value.focus}"><output>${value.focus}%</output></label>
    ${field('eyebrow','眉题',value.eyebrow,40)}${field('title','主标题',value.title,32,true)}
    ${field('subtitle','副题',value.subtitle,60)}${field('inscription','底部题记',value.inscription,30)}
    </div></fieldset>`+
    [['plates','竖排系列','plate'],['details','影像选页','detail']].map(([key,label,prefix])=>`<fieldset><legend>${label}</legend>
      <div class="folio-fields" data-fields>${field(prefix+'Mark','分节题字',value[prefix+'Mark'],2,true)}${field(prefix+'Title','分节标题',value[prefix+'Title'],20,true)}</div>
      <div data-group="${key}">${value[key].map(c=>row(c,key==='details')).join('')}</div></fieldset>`).join('');
  function refreshMoves(group) {
    [...group.children].forEach((c,i)=>{
      const [up,down]=c.querySelectorAll('[data-move]');
      up.disabled=i===0;down.disabled=i===group.children.length-1;
    });
  }
  function preview(select) {
    const img=select.closest('.folio-picture').querySelector('img');
    img.hidden=!select.value;
    if(house[select.value])img.src='/folio/'+select.value+'.jpg';
    else if(photos.some(p=>p.id===select.value))img.src=media(select.value);
    else img.removeAttribute('src');
  }
  el.querySelectorAll('div[data-group]').forEach(refreshMoves);
  el.querySelectorAll('.folio-picture select').forEach(s=>{preview(s);s.onchange=()=>preview(s)});
  const focus=el.querySelector('[data-key=focus]');
  const cover=el.querySelector('.folio-picture img');
  function positionCover(){
    cover.style.objectPosition='50% '+focus.value+'%';
    focus.nextElementSibling.value=focus.value+'%';
  }
  focus.oninput=positionCover;positionCover();
  el.onclick=ev=>{
    const button=ev.target.closest('[data-move]');if(!button)return;
    const item=button.closest('details'), group=item.parentElement;
    if(button.dataset.move==='-1'&&item.previousElementSibling)group.insertBefore(item,item.previousElementSibling);
    if(button.dataset.move==='1'&&item.nextElementSibling)group.insertBefore(item.nextElementSibling,item);
    refreshMoves(group);item.querySelector('summary').focus();
  };
  el.oninput=ev=>{
    const card=ev.target.closest('.folio-card');
    if(card&&ev.target.dataset.key==='title')card.querySelector('summary span').textContent=ev.target.value;
  };
  form.addEventListener('invalid',ev=>{const card=ev.target.closest('details');if(card)card.open=true},true);
  function values(node) {
    return Object.fromEntries([...node.querySelectorAll('[data-key]')].map(input=>[
      input.dataset.key,input.type==='checkbox'?input.checked:input.type==='range'?Number(input.value):input.value
    ]));
  }
  return ()=>{
    const result={};
    el.querySelectorAll('[data-fields]').forEach(group=>Object.assign(result,values(group)));
    el.querySelectorAll('[data-group]').forEach(group=>{result[group.dataset.group]=[...group.children].map(values)});
    return result;
  };
}
