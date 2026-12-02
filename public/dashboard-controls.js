import {esc} from './shared.js';

// Keep form values and existing input/change handlers as the single source of truth.
export function showChoices(host) {
  for (const select of host.querySelectorAll('select')) {
    if (select.hidden) continue;
    if (!select.options.length) continue;
    const label = select.closest('label');
    const title = select.getAttribute('aria-label') || label?.firstChild?.textContent.trim() || '选择项目';
    const options = [...select.options];
    const grouped = options.some(option => option.parentElement.tagName === 'OPTGROUP');
    const compact = !grouped && options.length <= 10;
    const controls = document.createElement('div');
    controls.className = compact ? 'choice-pills' : 'choice-launch';
    controls.setAttribute('role','group');
    controls.setAttribute('aria-label',title);
    // Place interactive children outside the select's label.
    if (label && label.children.length === 1) {
      const field = document.createElement('div');
      field.className = 'choice-field';
      label.before(field);
      field.append(label,controls);
    } else select.after(controls);
    select.hidden = true;
    const current = () => select.selectedOptions[0]?.textContent || '选择';
    function apply(value) {
      select.value = value;
      paint();
      select.dispatchEvent(new Event('input',{bubbles:true}));
      select.dispatchEvent(new Event('change',{bubbles:true}));
      if (!controls.isConnected) {
        const group=[...host.querySelectorAll('[role=group]')].find(el=>el.getAttribute('aria-label')===title);
        group?.querySelector('[aria-pressed=true],button')?.focus({preventScroll:true});
      }
    }
    function paint() {
      if (compact) {
        for (const button of controls.children) button.setAttribute('aria-pressed',String(button.dataset.value === select.value));
      } else controls.firstElementChild.textContent = current()+'　›';
    }
    if (compact) {
      controls.innerHTML = options.map(o => '<button type="button" data-value="'+esc(o.value)+'">'+esc(o.textContent)+'</button>').join('');
      controls.onclick = ev => {const b=ev.target.closest('button');if(b&&!select.disabled)apply(b.dataset.value)};
    } else {
      controls.innerHTML = '<button type="button" aria-haspopup="dialog"></button>';
      controls.onclick = () => {if(!select.disabled)openChoices(title,options,select.value,apply)};
    }
    select.addEventListener('change',paint);
    paint();
  }
}

function openChoices(title,options,value,onChoose) {
  const dialog=document.createElement('dialog');
  dialog.className='picker-dialog choice-dialog';
  dialog.setAttribute('aria-label',title);
  dialog.innerHTML='<header><h2>'+esc(title)+'</h2><button type="button" aria-label="关闭">×</button></header><div class="picker-tools"><input type="search" aria-label="查找选项" placeholder="查找名称"></div><div class="choice-pills choice-groups" role="group" aria-label="类别"></div><div class="choice-results"></div>';
  const groupOf=o=>o.parentElement.tagName==='OPTGROUP'?o.parentElement.label:'';
  const groups=[...new Set(options.map(groupOf).filter(Boolean))];
  const nav=dialog.querySelector('.choice-groups'), results=dialog.querySelector('.choice-results'), search=dialog.querySelector('input');
  let group='';
  if(groups.length)nav.innerHTML=['',...groups].map(g=>'<button type="button" data-group="'+esc(g)+'">'+esc(g||'全部')+'</button>').join('');
  function draw() {
    for(const b of nav.children)b.setAttribute('aria-pressed',String(b.dataset.group===group));
    const q=search.value.trim().toLowerCase();
    results.innerHTML=options.filter(o=>(!group||group===groupOf(o))&&o.textContent.toLowerCase().includes(q)).map(o=>
      '<button type="button" data-value="'+esc(o.value)+'" aria-pressed="'+(o.value===value)+'"><span>'+esc(o.textContent)+'</span><small>'+esc(groupOf(o))+'</small></button>'
    ).join('')||'<p class="note">没有匹配的选项</p>';
  }
  results.onclick=ev=>{const b=ev.target.closest('button');if(b){dialog.close();onChoose(b.dataset.value)}};
  nav.onclick=ev=>{const b=ev.target.closest('button');if(b){group=b.dataset.group;draw()}};
  dialog.addEventListener('keydown',ev=>{if(ev.key==='Escape'){ev.preventDefault();dialog.close()}});
  search.oninput=draw;dialog.querySelector('header button').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();document.body.append(dialog);draw();dialog.showModal();search.focus();
}

// All boards use the same drop feedback. External file drops belong to the uploader.
export function bindCardDrag(host,accept,move) {
  let source=null,over=null;
  function clearTarget(){over?.classList.remove('drop-target');over=null}
  function finish(){source?.classList.remove('drag-source');source=null;clearTarget();host.classList.remove('is-dragging')}
  host.addEventListener('dragstart',ev=>{
    source=ev.target.closest('[data-drag]');
    if(!source)return;
    ev.dataTransfer.effectAllowed=source.dataset.drag==='asset'?'copy':'move';
    ev.dataTransfer.setData('text/plain',source.dataset.key);
    source.classList.add('drag-source');host.classList.add('is-dragging');
  });
  const targetFor=ev=>{
    if(!source)return null;
    for(let node=ev.target;node&&node!==host;node=node.parentElement){
      if(node.hasAttribute('data-drop')&&node!==source&&accept(source,node))return node;
    }
    return null;
  };
  host.addEventListener('dragover',ev=>{
    const next=targetFor(ev);
    if(next!==over){clearTarget();over=next;over?.classList.add('drop-target')}
    if(next){ev.preventDefault();ev.dataTransfer.dropEffect=source.dataset.drag==='asset'?'copy':'move'}
  });
  host.addEventListener('dragleave',ev=>{if(!host.contains(ev.relatedTarget))clearTarget()});
  host.addEventListener('drop',ev=>{const target=targetFor(ev),from=source;finish();if(target){ev.preventDefault();move(from,target)}});
  host.addEventListener('dragend',finish);
}

export function moveCard(list,from,to) {
  if(from<0||to<0||from>=list.length||to>=list.length||from===to)return;
  list.splice(to,0,list.splice(from,1)[0]);
}
