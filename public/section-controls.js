import {api} from './shared.js';
import {sectionPlan} from './section-order.js';
import {moveCard,bindCardDrag,animateReorder} from './dashboard-controls.js';

// Arrangement has a separate revision and save boundary from photo selection.
// Keep the existing tab nodes so the editor and its photo order survive a drag.
export function mountArrangement(host,entries,themeId,initial,onSaved){
  const nav=host.querySelector('.section-tabs');
  if(!nav)return;
  const bar=host.querySelector('.arrangement'),status=bar.querySelector('[role=status]');
  const buttons=[...bar.querySelectorAll('[data-arrange]')];
  const arrows=[...host.querySelectorAll('.section-arrows button')];
  const visibility=host.querySelector('#section-visibility');
  const tabs=new Map([...nav.children].map(b=>[b.dataset.sectionId,b]));
  const selected=nav.querySelector('[aria-pressed=true]')?.dataset.sectionId;
  const children=entries.filter(r=>r.kind==='collection'&&(r.draft.themeId||'')===themeId);
  // The revision belongs to the values on screen. A library refresh can
  // replace every entry while this editor still holds the previous order.
  let base=initial?.base||structuredClone(entries.find(r=>r.kind==='layout'));
  const saved=()=>sectionPlan(base.draft,children);
  let plan=initial?.plan||saved(),busy=false;
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const dirty=()=>!equal(plan,saved());
  function draw(){
    const live=sectionPlan(base.live,children);
    const before=saved();
    const unsaved=!equal(plan,before),pending=!equal(plan,live);
    const hidden=new Set(plan.hidden),wasHidden=new Set(live.hidden);
    const savedHidden=new Set(before.hidden);
    const visibilityChanges=plan.order.some(id=>hidden.has(id)!==wasHidden.has(id)||hidden.has(id)!==savedHidden.has(id));
    const orderChanges=!equal(plan.order,live.order)||!equal(plan.order,before.order);
    const subject=orderChanges?(visibilityChanges?'顺序与显示':'顺序'):'显示设置';
    for(const [i,id] of plan.order.entries()){
      const button=tabs.get(id);
      if(!button)continue;
      if(nav.children[i]!==button)nav.insertBefore(button,nav.children[i]||null);
      const state=button.querySelector('[data-hidden]');
      state.hidden=!hidden.has(id)&&!wasHidden.has(id);
      state.textContent=hidden.has(id)?(wasHidden.has(id)?'已隐藏':'待隐藏'):'待显示';
    }
    for(const b of arrows){
      const next=plan.order.indexOf(selected)+Number(b.dataset.step);
      b.disabled=next<0||next>=plan.order.length;
    }
    if(visibility){
      const restoring=hidden.has(selected);
      visibility.textContent=restoring?'恢复展示':'隐藏子版块';
      visibility.setAttribute('aria-label',visibility.textContent);
      const note=document.createElement('small');
      note.id='visibility-note';
      visibility.setAttribute('aria-describedby',note.id);
      note.textContent=restoring?'恢复在主题页的展示位置':'从主题页移除，保留已提交版本';
      if(!children.find(c=>c.id===selected)?.live)note.textContent='内容提交到预览后生效';
      visibility.append(note);
    }
    bar.hidden=!unsaved&&!pending;
    status.textContent=subject+' · '+(unsaved?'未保存':'草稿已保存');
    for(const b of buttons){
      b.hidden=b.dataset.arrange!=='publish'&&!unsaved;
      if(b.dataset.arrange==='draft')b.textContent=visibilityChanges?'保存设置草稿':'保存排列草稿';
      if(b.dataset.arrange==='publish')b.textContent=visibilityChanges?'提交设置到预览':'提交排列到预览';
    }
  }
  function move(id,to,trigger){
    const from=plan.order.indexOf(id);
    if(busy||from<0||from===to||to<0||to>=plan.order.length)return;
    animateReorder(nav,'section',from,to,()=>{
      moveCard(plan.order,from,to);
      const hidden=new Set(plan.hidden);
      plan.hidden=plan.order.filter(key=>hidden.has(key));
      draw();
    });
    const target=tabs.get(id);
    if(trigger?.disabled||trigger===target)target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  if(tabs.size>1){
    bindCardDrag(nav,(a,b)=>a.dataset.drag===b.dataset.drop,
      (a,b)=>move(a.dataset.key,plan.order.indexOf(b.dataset.key)));
    for(const b of arrows)b.onclick=()=>move(selected,plan.order.indexOf(selected)+Number(b.dataset.step),b);
    nav.onkeydown=ev=>{
      if(!ev.altKey||!['ArrowLeft','ArrowRight'].includes(ev.key))return;
      const id=ev.target.dataset.sectionId;
      ev.preventDefault();move(id,plan.order.indexOf(id)+(ev.key==='ArrowLeft'?-1:1),ev.target);
    };
  }
  if(visibility)visibility.onclick=()=>{
    const hidden=new Set(plan.hidden);
    if(hidden.has(selected))hidden.delete(selected);else hidden.add(selected);
    plan.hidden=plan.order.filter(id=>hidden.has(id));
    draw();
    tabs.get(selected).scrollIntoView({block:'nearest',inline:'nearest'});
    if(!bar.hidden)bar.scrollIntoView({block:'nearest'});
  };
  for(const b of buttons)b.onclick=async()=>{
    if(busy)return;
    const stage=b.dataset.arrange;
    if(stage==='undo'){plan=saved();draw();return}
    busy=true;
    const shell=host.closest('.shell');
    shell.inert=true;
    try{
      const result=await api('/api/admin/entries/layout','POST',{
        action:'arrange',stage,themeId,rev:base.rev,value:plan
      });
      base=structuredClone(result.entries[0]);
      onSaved(result.entries[0],stage,result.queuedPhotos);
      plan=saved();draw();
    }catch(error){status.textContent=error.message}
    finally{busy=false;shell.inert=false}
  };
  draw();
  return {
    dirty,
    pending:()=>dirty()?{plan,base}:undefined,
    remind(){
      status.textContent='请先保存或撤销顺序与显示的修改。';
      bar.scrollIntoView({block:'nearest'});
    }
  };
}
