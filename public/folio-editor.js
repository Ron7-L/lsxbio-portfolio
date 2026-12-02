import {esc as e,media} from './shared.js';
import {fonts,roleMap,orderedModules} from './composition.js';
import {choosePhotos} from './media-picker.js';
import {studioPreview} from './studio-preview.js';
export {mountFolioEditor};

const house={lakeside:'湖畔暮色',garden:'园林',court:'庭院',water:'山湖',wood:'林间'};
const coreNames={hero:'首页轮播',plates:'竖排系列',details:'影像选页',inner:'内页文字'};
const heroKeys=['heroImage','secondHeroImage','thirdHeroImage'];
let lastActive='hero';
function mountFolioEditor(form,value,entries){
 const f=structuredClone(value);
 f.modules??=[];f.textStyles??={};f.moduleOrder=orderedModules(f);f.hiddenModules??=[];
 const el=form.querySelector('.folio-config');
 let active=coreNames[lastActive]||f.moduleOrder.includes(lastActive)?lastActive:'hero';
 let tab=active==='inner'?'type':'content',cardIndex=0,role='title',scope='module',dirty=false,drawTicket=0,dragged='';
 const row=id=>entries.find(p=>p.id===id), module=()=>f.modules.find(m=>m.id===active);
 const name=id=>coreNames[id]||f.modules.find(m=>m.id===id)?.title||'新模块';
 const image=id=>id?(Object.hasOwn(house,id)?'/folio/'+id+'.jpg':media(id)):null;
 const thumbnail=(id,alt='')=>image(id)?`<img loading="lazy" src="${image(id)}" alt="${e(alt)}">`:'<span class="empty-pic" aria-hidden="true">＋</span>';
 const button=(op,label,extra='')=>`<button type="button" data-op="${op}" ${extra}>${label}</button>`;
 el.innerHTML=`<div class="studio-grid"><div class="studio-canvas"><section class="proof"><header><div><h2>画面预览</h2><small class="preview-hint">点选画面中的文字可调整样式</small></div><div class="segmented" aria-label="预览尺寸"><button type="button" data-device="desktop" aria-pressed="true">桌面</button><button type="button" data-device="mobile" aria-pressed="false">手机</button></div></header><div class="proof-mat"><div class="proof-window"><iframe title="模块实时预览"></iframe></div></div></section>
 <section class="module-list"><header><h2>页面模块</h2>${button('new','＋ 新建模块')}</header><div class="module-rows"></div></section></div>
 <aside class="inspector"><div class="inspector-heading"><span class="inspector-name"></span><span class="edit-state" role="status">已载入草稿</span></div><div class="segmented inspector-tabs"><button type="button" data-pane="content">图片与内容</button><button type="button" data-pane="type">文字样式</button></div><div class="inspector-body"></div></aside></div>`;
 const preview=studioPreview(el.querySelector('.proof'),entries,(selectedRole,index)=>{
   tab='type';scope=index===undefined?'module':'card';if(index!==undefined)cardIndex=Number(index);
   role=selectedRole;inspector();el.querySelector('[data-role]')?.focus({preventScroll:true});
 });
 const body=el.querySelector('.inspector-body');
 const isCards=()=>['plates','details'].includes(active);
 function updatePreview(){cancelAnimationFrame(drawTicket);drawTicket=requestAnimationFrame(()=>preview.render(f,active))}
 function change(){
   dirty=true;el.querySelector('.edit-state').textContent='有未保存修改';
   updatePreview();
 }
 function moduleList(){
   el.querySelector('.module-rows').innerHTML=['hero',...f.moduleOrder,'inner'].map(id=>{
     const m=f.modules.find(m=>m.id===id),i=f.moduleOrder.indexOf(id);
     const src=id==='hero'?f.heroImage:m?m.photos[0]:Array.isArray(f[id])?f[id][0]?.image:'';
     const hidden=f.hiddenModules.includes(id);
     const meta=id==='hero'?'首屏':id==='inner'?'作品集、系列与详情':m?(m.layout==='wide'?'大图':'网格')+' · '+m.photos.length+' 张':f[id].filter(c=>c.visible).length+' 张卡片';
     return `<div class="module-row" data-row="${e(id)}" ${i>=0?'draggable="true"':''}><button type="button" class="module-select" data-module-id="${e(id)}" aria-pressed="${active===id}"><span class="module-thumb">${id==='inner'?'<span class="type-icon">字</span>':thumbnail(src)}</span><span><strong>${e(name(id))}</strong><small>${hidden?'已隐藏 · ':''}${meta}</small></span></button>${i>=0?`<div class="module-sort">${button('up','↑',`aria-label="上移${e(name(id))}" ${i===0?'disabled':''}`)}${button('down','↓',`aria-label="下移${e(name(id))}" ${i===f.moduleOrder.length-1?'disabled':''}`)}</div>`:''}</div>`;
   }).join('');
 }
 function select(id,pane){
   active=id;lastActive=id;cardIndex=0;role='title';scope='module';tab=pane||(id==='inner'?'type':'content');moduleList();inspector();updatePreview();
 }
 function field(key,label,val,max,area=false){
   return `<label>${label}${area?`<textarea data-field="${key}" maxlength="${max}">${e(val)}</textarea>`:`<input data-field="${key}" maxlength="${max}" value="${e(val)}">`}</label>`;
 }
 function photoSlot(key,id,label){
   return `<button type="button" class="slot" data-pick="${key}" aria-label="选择${e(label)}">${thumbnail(id)}<span><small>${e(label)}</small><strong>${e(row(id)?.draft.title||house[id]||'选择照片')}</strong></span><i aria-hidden="true">›</i></button>`;
 }
 function options(items,chosen){return items.map(([k,v])=>`<option value="${e(k)}" ${k===chosen?'selected':''}>${e(v)}</option>`).join('')}
 function toggle(key,label,on){return `<label class="switch-line"><span>${label}</span><input type="checkbox" role="switch" data-switch="${key}" ${on?'checked':''}></label>`}
 function galleryFields(m){
   return `${field('title','模块标题',m.title,60)}${field('intro','模块说明',m.intro,300,true)}<label>图片布局<select data-layout>${options([['grid','照片网格'],['wide','通栏大图']],m.layout)}</select></label><div class="subhead"><h3>模块照片</h3>${button('photos','选片 / 上传')}</div>
    <div class="placed-photos">${m.photos.map((id,i)=>`<div data-photo-row="${i}">${thumbnail(id)}<span>${e(row(id)?.draft.title||'作品')}</span>${button('photo-up','↑',`aria-label="照片上移" ${i===0?'disabled':''}`)}${button('photo-down','↓',`aria-label="照片下移" ${i===m.photos.length-1?'disabled':''}`)}${button('unplace','×','aria-label="移出照片"')}</div>`).join('')||'<p class="note">从作品库选片，也可以直接上传。</p>'}</div>${button('delete','移除模块','class="quiet danger"')}`;
 }
 function cardFields(){
   const detail=active==='details',prefix=detail?'detail':'plate',cards=f[active],card=cards[cardIndex];
   const targets=[['','跟随现有编排'],...entries.filter(p=>p.kind==='collection'&&p.live).map(p=>[p.id,'系列 · '+p.live.title]),...entries.filter(p=>p.kind==='photo'&&p.live).map(p=>[p.id,'作品 · '+p.live.title])];
   if(card.target&&!targets.some(([id])=>id===card.target))targets.push([card.target,'当前未公开的目标']);
   return `<details class="section-copy"><summary>分节标题与题字</summary>${field(prefix+'Title','分节标题',f[prefix+'Title'],20)}${field(prefix+'Mark','题字',f[prefix+'Mark'],2)}${field(prefix+'Label','栏目小字',f[prefix+'Label']??(detail?'影像选页':'摄影系列'),32)}${field(prefix+'English','英文小字',f[prefix+'English']??(detail?'SELECTED STUDIES':'PHOTOGRAPHIC SERIES'),60)}</details>
   <div class="subhead"><h3>编辑卡片</h3><div>${button('card-up','←',`aria-label="卡片向前" ${cardIndex===0?'disabled':''}`)}${button('card-down','→',`aria-label="卡片向后" ${cardIndex===cards.length-1?'disabled':''}`)}</div></div><div class="card-strip">${cards.map((c,i)=>`<button type="button" data-card-select="${i}" aria-label="${e(c.title)}" aria-pressed="${i===cardIndex}">${thumbnail(c.image)}</button>`).join('')}</div>
   ${toggle('card','显示这张卡片',card.visible)}${photoSlot('card',card.image,'卡片配图')}${field('card.title','卡片标题',card.title,16)}${field('card.caption','卡片题注',card.caption,52)}
   ${detail?field('card.mark','卡片题字',card.mark,2)+field('card.english','卡片英文',card.english,20):''}<label>点击前往<select data-field="card.target">${options(targets,card.target)}</select></label>`;
 }
 function content(){
   if(active==='hero')return `<h3>轮播选片</h3><div class="slots">${heroKeys.map((k,i)=>photoSlot(k,f[k],['首图','第二张','第三张'][i])).join('')}</div><label>上下裁切中心 <output>${f.focus}%</output><input type="range" data-focus min="0" max="100" value="${f.focus}"></label><h3>首屏文字</h3>${field('title','主标题',f.title,32)}${field('eyebrow','眉题',f.eyebrow,40)}${field('subtitle','副标题',f.subtitle,60)}${field('inscription','底部题记',f.inscription,30)}`;
   return toggle('module','在首页显示',!f.hiddenModules.includes(active))+(isCards()?cardFields():galleryFields(module()));
 }
 function typeState(){
   const roles=roleMap[active]||roleMap.gallery;
   const card=scope==='card'&&isCards()?f[active][cardIndex]:null;
   const choices=Object.entries(roles).filter(([k])=>!card||['cardTitle','caption','symbol','translation'].includes(k));
   if(!choices.some(([k])=>k===role))role=choices[0][0];
   return {choices,owner:card,style:(card?card.textStyles:f.textStyles[active])?.[role]||{}};
 }
 function typography(){
   const {choices,style:s}=typeState();
   const numeric=(k,label)=>`<label>${label}<span class="unit-input"><input type="number" min="8" max="160" step="1" placeholder="自动" data-type="${k}" value="${s[k]??''}"><small>px</small></span></label>`;
   return `${isCards()?`<label>应用范围<select data-scope>${options([['module','整个模块'],['card','当前卡片 · '+f[active][cardIndex].title]],scope)}</select></label>`:''}<label>要调整的文字<select data-role>${options(choices.map(([k,[name]])=>[k,name]),role)}</select></label>
   ${toggle('text','显示这处文字',s.visible!==false)}<label>字体<select data-type="font">${options(Object.entries(fonts).map(([k,[n]])=>[k,n]),s.font||'default')}</select></label>
   <div class="type-sizes">${numeric('desktop','桌面字号')}${numeric('mobile','手机字号')}</div>
   <div class="color-line"><label>文字颜色<input type="color" data-type="color" value="${s.color||'#e4c794'}"></label>${button('auto-color',s.color?'恢复原色':'沿用原色')}</div>${button('reset-type','恢复这处文字的默认设置','class="quiet"')}`;
 }
 function inspector(){
   el.querySelector('.inspector-name').textContent=name(active);
   el.querySelectorAll('[data-pane]').forEach(b=>{b.disabled=active==='inner'&&b.dataset.pane==='content';b.setAttribute('aria-pressed',b.dataset.pane===tab)});
   body.innerHTML=tab==='type'?typography():content();
 }
 function stylesForRole(){
   const {owner}=typeState();
   const styles=owner?(owner.textStyles??={}):(f.textStyles[active]??={});
   return styles;
 }
 function assignField(key,val){
   if(key.startsWith('card.'))f[active][cardIndex][key.slice(5)]=val;
   else (module()||f)[key]=val;
 }
 function reorder(list,from,to){
   if(from<0||to<0||to>=list.length)return;
   list.splice(to,0,list.splice(from,1)[0]);
 }
 function refresh(){moduleList();inspector();change()}
 body.oninput=ev=>{
   const input=ev.target,k=input.dataset.field,t=input.dataset.type;
   if(k){assignField(k,input.value);if(k==='title'&&module()){moduleList();el.querySelector('.inspector-name').textContent=name(active)}change()}
   else if(input.matches('[data-focus]')){f.focus=Number(input.value);body.querySelector('output').textContent=f.focus+'%';change()}
   else if(t){
     if(!input.validity.valid)return;
     const styles=stylesForRole(),rule=styles[role]??={};
     if(input.value==='')delete rule[t];else rule[t]=input.type==='number'?Number(input.value):input.value;
     change();
   }
 };
 body.onchange=ev=>{
   const b=ev.target,key=b.dataset.switch;
   if(b.matches('[data-role]')){role=b.value;inspector();return}
   if(b.matches('[data-scope]')){scope=b.value;inspector();return}
   if(b.matches('[data-layout]')){module().layout=b.value;refresh();return}
   if(!key)return;
   if(key==='module')f.hiddenModules=b.checked?f.hiddenModules.filter(id=>id!==active):[...new Set([...f.hiddenModules,active])];
   if(key==='card')f[active][cardIndex].visible=b.checked;
   if(key==='text'){const styles=stylesForRole();(styles[role]??={}).visible=b.checked}
   moduleList();change();
 };
 el.onclick=async ev=>{
   const b=ev.target.closest('button');if(!b)return;
   if(b.dataset.moduleId){select(b.dataset.moduleId);return}
   if(b.dataset.pane){tab=b.dataset.pane;inspector();return}
   if(b.hasAttribute('data-card-select')){cardIndex=Number(b.dataset.cardSelect);inspector();return}
   const pick=b.dataset.pick,op=b.dataset.op,m=module();
   if(pick||op==='photos'){
     const card=pick==='card'?f[active][cardIndex]:null;
     const result=await choosePhotos({entries,title:op==='photos'?'选择模块照片':'选择配图',multiple:op==='photos',house:card?house:{},includeSamples:!!card,selected:op==='photos'?m.photos:[card?card.image:f[pick]]});
     if(result===null)return;
     if(m)m.photos=result;
     else if(card){if(!result[0])return;card.image=result[0]}else f[pick]=result[0]||'';
     refresh();return;
   }
   if(op==='new'){
     if(f.modules.length>=60)return;
     const newModule={id:'m-'+crypto.randomUUID(),title:'新模块',intro:'',photos:[],layout:'grid'};
     f.modules.push(newModule);f.moduleOrder.push(newModule.id);select(newModule.id);change();
     const input=body.querySelector('[data-field=title]');input.focus();input.select();return;
   }
   if(op==='delete'&&m){
     if(!confirm('从首页草稿移除「'+m.title+'」？照片会保留在作品库。'))return;
     f.modules=f.modules.filter(x=>x.id!==active);f.moduleOrder=f.moduleOrder.filter(id=>id!==active);f.hiddenModules=f.hiddenModules.filter(id=>id!==active);delete f.textStyles[active];select('hero');change();return;
   }
   if(op==='up'||op==='down'){const i=f.moduleOrder.indexOf(b.closest('[data-row]').dataset.row);reorder(f.moduleOrder,i,i+(op==='up'?-1:1));refresh();return}
   if(op==='card-up'||op==='card-down'){const j=cardIndex+(op==='card-up'?-1:1);reorder(f[active],cardIndex,j);cardIndex=j;refresh();return}
   if(b.closest('[data-photo-row]')){const i=Number(b.closest('[data-photo-row]').dataset.photoRow);if(op==='unplace')m.photos.splice(i,1);else reorder(m.photos,i,i+(op==='photo-up'?-1:1));refresh();return}
   if(op==='reset-type'||op==='auto-color'){const styles=stylesForRole();if(op==='reset-type')delete styles[role];else if(styles[role])delete styles[role].color;refresh()}
 };
 const rows=el.querySelector('.module-rows');
 rows.ondragstart=ev=>{dragged=ev.target.closest('[draggable=true]')?.dataset.row||'';if(dragged)ev.dataTransfer.setData('text/plain',dragged)};
 rows.ondragover=ev=>{if(dragged&&ev.target.closest('[draggable=true]'))ev.preventDefault()};
 rows.ondrop=ev=>{ev.preventDefault();const to=ev.target.closest('[draggable=true]')?.dataset.row;if(to&&dragged){reorder(f.moduleOrder,f.moduleOrder.indexOf(dragged),f.moduleOrder.indexOf(to));refresh()}dragged=''};
 rows.ondragend=()=>{dragged=''};
 select(active);
 return {read:()=>structuredClone(f),dirty:()=>dirty,destroy:()=>{cancelAnimationFrame(drawTicket);preview.destroy()}};
}
