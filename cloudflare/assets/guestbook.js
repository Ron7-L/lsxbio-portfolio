import {api,esc,icon} from './shared.js';

const bubble='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 4.8C16.3 2.7 8 2.7 5 5 2.2 7.1 2.1 14 4.4 16.4c.6.6 1.3 1 2.1 1.4L6 21l4.5-2.4c3.5.3 7.3-.4 9-2.1 2.4-2.6 2.4-9.4-.5-11.7Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 9.2h8m-8 3.7h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const sendIcon='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m3 10 18-7-7 18-3-8-8-3Zm8 3L21 3"/></svg>';
const preference='lsx:danmu';
const palette=['#ffb276','#79e6d4','#ff99b0','#a8caff','#fde086'];
const tint=message=>palette[Array.from(message.id).reduce((sum,c)=>sum+c.codePointAt(0),0)%palette.length];

// Keep at most one message in each lane. Finish the entire line (including
// long notes) before reusing that lane. No per-frame layout or marquee timers.
function rollingFeed(layer){
  let messages=[],enabled=false,cursor=0;
  const playing=new Map();
  function next(lane,first=false){
    let m;
    for(let i=0;i<messages.length;i++){
      const choice=messages[cursor++%messages.length];
      if(!playing.has(choice.id)){m=choice;break}
    }
    if(!m)return;
    const item=document.createElement('span');
    item.style.setProperty('--tone',tint(m));
    item.style.top=lane*44+'px';
    item.innerHTML='<b>'+esc(m.name)+'</b><span>'+esc(m.body)+'</span>';
    layer.append(item);
    const width=layer.clientWidth,length=item.offsetWidth;
    const from=first?width-Math.min(width*.45,length+36):width;
    const speed=Math.min(106,Math.max(61,width/14));
    const motion=item.animate([{transform:'translateX('+from+'px)'},{transform:'translateX(-'+length+'px)'}],
      {duration:(from+length)/speed*1000,delay:first?0:lane===0?900:450,easing:'linear',fill:'both'});
    playing.set(m.id,motion);
    motion.onfinish=()=>{
      item.remove();
      playing.delete(m.id);
      next(lane);
    };
  }
  function stop(){
    for(const motion of playing.values()){motion.onfinish=null;motion.cancel()}
    playing.clear();
    layer.replaceChildren();
  }
  function restart(){
    stop();
    if(!enabled||document.hidden||!layer.clientWidth)return;
    cursor=0;
    const lanes=Math.min(messages.length,3,Math.max(1,Math.floor((layer.clientHeight+8)/44)));
    for(let i=0;i<lanes;i++)next(i,i===0);
  }
  const observer=new ResizeObserver(restart);
  observer.observe(layer);
  document.addEventListener('visibilitychange',restart);
  return {
    play(rows,on){messages=rows;enabled=on&&rows.length>0;layer.hidden=!enabled;restart()},
    destroy(){observer.disconnect();document.removeEventListener('visibilitychange',restart);stop();layer.remove()}
  };
}

export function mountGuestbook({photo,photos,workUrl}){
  const target=photo?'?photo='+encodeURIComponent(photo.id):'';
  const url='/api/comments'+target;
  const titles=new Map(photos.map(p=>[p.id,p.title]));
  const host=document.createElement('aside');
  host.className='guestbook';
  host.setAttribute('aria-label','留言区');
  host.innerHTML=`
    <div class="gb-stream" inert aria-hidden="true"></div>
    <button class="gb-launch" aria-expanded="false" aria-controls="guest-panel" aria-label="打开留言区">
      ${bubble}<span>留言</span><small hidden></small>
    </button>
    <section id="guest-panel" role="dialog" aria-labelledby="gb-title" hidden>
      <div class="gb-top">
        <h2 id="gb-title">${photo?'作品留言':'全站留言'}</h2>
        <button class="gb-play" type="button" role="switch" aria-checked="true">弹幕<i></i></button>
        <button class="gb-close" type="button" aria-label="关闭留言区">${icon('close',19)}</button>
      </div>
      ${photo?'<div class="gb-context">'+esc(photo.title)+'</div>':''}
      <div class="gb-list" tabindex="0" aria-label="公开留言"><p>正在读取留言…</p></div>
      <form class="gb-compose" hidden>
        <input name="name" aria-label="昵称（选填）" placeholder="昵称（选填）" maxlength="24" autocomplete="off">
        <textarea name="body" rows="3" maxlength="160" required aria-label="留言内容" placeholder="${photo?'写下看这幅作品的感受…':'在这里留下想说的话…'}"></textarea>
        <div class="gb-actions"><span>审核通过后公开</span><output>0 / 160</output><button type="submit">${sendIcon}发送</button></div>
      </form>
      <p class="gb-closed" hidden>暂时不接受新留言。</p>
      <div class="gb-status" role="status"></div>
    </section>`;
  document.body.append(host);
  const $=sel=>host.querySelector(sel);
  const panel=$('#guest-panel'),launcher=$('.gb-launch'),badge=$('.gb-launch small');
  const toggle=$('.gb-play'),list=$('.gb-list'),form=$('form'),field=form.elements.body;
  const feedback=$('.gb-status'),submit=$('[type=submit]');
  const layer=$('.gb-stream');
  if(photo)document.querySelector('#view .detail-img').append(layer);
  else document.querySelector('#view .opening')?.after(layer);
  const feed=rollingFeed(layer);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let show=!reduced.matches;
  try{const value=localStorage.getItem(preference);if(value!==null)show=value==='on'}catch{}
  let rows=[],signature='',disposed=false,request=0,sending=false;
  function renderMotion(){
    toggle.setAttribute('aria-checked',String(show));
    feed.play(rows,show);
  }
  renderMotion();
  toggle.onclick=()=>{
    show=!show;
    try{localStorage.setItem(preference,show?'on':'off')}catch{}
    renderMotion();
  };
  function row(m){
    const link=!photo&&titles.has(m.photo)
      ?'<a href="'+esc(workUrl(m.photo))+'">'+esc(titles.get(m.photo))+' '+icon('out',11)+'</a>':'';
    return `<article class="gb-message" style="--tone:${tint(m)}">
      <span class="gb-avatar" aria-hidden="true">${esc(Array.from(m.name)[0])}</span>
      <div><div class="gb-meta"><b>${esc(m.name)}</b>${link}
        <button type="button" data-report="${esc(m.id)}">举报</button></div>
        <p>${esc(m.body)}</p></div></article>`;
  }
  async function refresh(){
    if(disposed||document.hidden)return;
    const ticket=++request;
    try{
      const result=await api(url);
      if(disposed||request!==ticket)return;
      if(result.available===false){
        form.hidden=true;
        $('.gb-closed').hidden=true;
        badge.hidden=true;
        signature='';
        rows=[];
        renderMotion();
        list.innerHTML='<p>留言区暂未开放。<button data-retry>重新连接</button></p>';
        return;
      }
      form.hidden=!result.enabled;
      $('.gb-closed').hidden=result.enabled;
      const key=JSON.stringify(result.messages);
      if(signature===key)return;
      signature=key;
      rows=result.messages;
      badge.hidden=!rows.length;
      badge.textContent=rows.length===100?'99+':rows.length;
      list.innerHTML=rows.length?rows.map(row).join(''):'<div class="gb-empty">'+bubble+'<p>还没有公开留言</p></div>';
      renderMotion();
    }catch{
      if(disposed||request!==ticket)return;
      if(!signature)list.innerHTML='<p>暂时无法读取留言。<button data-retry>重试</button></p>';
    }
  }
  function expand(open,restore=true){
    panel.hidden=!open;
    launcher.setAttribute('aria-expanded',String(open));
    launcher.setAttribute('aria-label',open?'收起留言区':'打开留言区');
    if(open){
      $('.gb-close').focus({preventScroll:true});
      refresh();
    }else if(restore)launcher.focus({preventScroll:true});
  }
  launcher.onclick=()=>expand(panel.hidden);
  $('.gb-close').onclick=()=>expand(false);
  const outside=ev=>{if(!panel.hidden&&!host.contains(ev.target))expand(false,false)};
  const escape=ev=>{if(ev.key==='Escape'&&!panel.hidden)expand(false)};
  document.addEventListener('pointerdown',outside);
  document.addEventListener('keydown',escape);
  field.oninput=()=>{
    $('output').textContent=field.value.length+' / 160';
    feedback.textContent='';
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    if(sending||form.hidden)return;
    if(!field.value.trim()){feedback.textContent='请填写留言内容。';field.focus();return}
    const input=Object.fromEntries(new FormData(form));
    sending=submit.disabled=true;
    feedback.textContent='';
    try{
      await api(url,'POST',input);
      if(disposed)return;
      if(field.value===input.body){field.value='';field.oninput()}
      feedback.textContent='留言已提交，审核通过后会显示为弹幕。';
    }catch(error){
      feedback.textContent=error.status?error.message:'暂时无法发送，请稍后重试。';
      if(error.status===403)refresh();
    }finally{sending=submit.disabled=false}
  };
  list.onclick=async event=>{
    if(event.target.closest('[data-retry]'))return refresh();
    const button=event.target.closest('[data-report]');
    if(!button)return;
    button.disabled=true;
    try{
      await api('/api/report','POST',{id:button.dataset.report});
      feedback.textContent='举报已提交。';
      await refresh();
    }catch{feedback.textContent='举报未提交，请稍后重试。';button.disabled=false}
  };
  refresh();
  const timer=setInterval(refresh,20000);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{
    disposed=true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange',refresh);
    document.removeEventListener('pointerdown',outside);
    document.removeEventListener('keydown',escape);
    feed.destroy();
    host.remove();
  };
}
