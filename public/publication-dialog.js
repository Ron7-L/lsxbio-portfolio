import {api,esc} from './shared.js';
import {sectionDirectory,sectionChoiceContent} from './library.js';

const phases = {
  idle:'尚未从此后台发布', preparing:'正在比对发布清单', comparing:'正在核对主站版本', uploading:'正在核对云端文件，补传缺少的内容',
  promoting:'正在切换正式站版本', checking:'正在核验正式域名',
  confirmed:'正式域名已确认上线', unconfirmed:'版本切换结果待核验', failed:'本次发布未完成'
};

export function describeChanges(diff){
  if(!diff)return ['正在检查改动'];
  if(diff.initial)return ['首次建立对比记录','云端已有的文件会复用，只补传缺少的文件。'];
  if(diff.unchanged)return ['与上次确认上线的内容一致','核对主站一致后将跳过发布。'];
  const items=[];
  if(diff.added)items.push('新增作品 '+diff.added+' 张');
  if(diff.replaced)items.push('更新图片 '+diff.replaced+' 张');
  if(diff.metadata)items.push('修改作品资料 '+diff.metadata+' 张');
  if(diff.removed)items.push('移除作品 '+diff.removed+' 张');
  if(diff.layout)items.push('首页、系列或站点资料有调整');
  if(diff.site)items.push('网站程序或静态资源有更新');
  if(!items.length)items.push('更新作品清单');
  const reuse=diff.reused?diff.reused+' 张已有作品的图片未变。':'';
  return [items.join(' · '),reuse+'仅补传云端缺少的文件。'];
}

export function publicationRows(groups,entries){
  const directory=groups.some(group=>group.badge===undefined)?sectionDirectory(entries):null;
  return groups.map(group=>{
    const choice=group.badge===undefined?directory.get(group.id):group.badge||{};
    const add='加入 '+group.photos.length+' 幅 · '+group.photos.map(p=>p.title).join('、');
    // The label is display-only. Keep the submitted name in the selection.
    if(!choice)return esc(group.title+' · '+group.id+' · '+add);
    if(!choice.detail)return esc(group.title+' · '+add);
    return '<div class="release-section">'+sectionChoiceContent({...choice,name:group.title})+'</div><p>'+esc(add)+'</p>';
  });
}

export function openPublication({dirty,onSettled,entries=[],previewHome='/'}) {
  if (document.querySelector('.publication-dialog')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'publication-dialog';
  dialog.setAttribute('aria-labelledby','publication-title');
  dialog.innerHTML = '<header><h2 id="publication-title">发布到主站</h2><button type="button" aria-label="关闭" autofocus>×</button></header>'
    + '<a class="publication-host" href="https://lsxbio.com" target="_blank" rel="noopener">lsxbio.com ↗</a>'
    + '<section class="release-summary"><strong>正在检查改动</strong><p></p>'
    + '<div class="release-link" hidden><a target="_blank" rel="noopener">发布效果预览 ↗</a><span>含待发布选片，不含未提交的修改</span></div></section>'
    + '<p data-count></p><ul data-selections></ul><div class="publication-state" role="status" aria-live="polite"></div><p class="publication-note"></p><small></small>'
    + '<footer><button type="button" data-check hidden>重新核验</button><button type="button" class="solid" data-submit disabled>确认发布</button></footer>';
  document.body.append(dialog);
  const info = dialog.querySelector('.publication-state');
  const note = dialog.querySelector('.publication-note');
  const date = dialog.querySelector('small');
  const submit = dialog.querySelector('[data-submit]');
  const check = dialog.querySelector('[data-check]');
  const preview = dialog.querySelector('.release-link');
  let selectionVersion,catalogVersion,verificationRelease,timer, sending = false, watchedRelease, lastRelease, previousRelease;
  let notified=false;
  function notifyClosed(){
    if(dialog.open||sending||notified||(!watchedRelease&&previousRelease===undefined))return;
    notified=true;
    onSettled?.();
  }
  dialog.querySelector('header button').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    dialog.remove();
    notifyClosed();
  }, {once:true});
  dialog.showModal();

  function draw(state) {
    const phaseText=state.verifiedEarlier?'主站仍为较早版本':state.phase==='confirmed'?(state.skipped?'上次核对一致，已跳过发布':'上次发布已通过正式域名核验'):phases[state.phase] || '正在读取发布状态';
    if(info.textContent!==phaseText)info.textContent=phaseText;
    const pending=dialog.querySelector('[data-selections]');
    const ready=!state.busy&&!state.selection?.problem&&!!state.selection?.version&&!!state.selection.catalogVersion;
    if(state.selection){
      selectionVersion=state.selection.version;
      catalogVersion=state.selection.catalogVersion;
      if(ready){
        preview.querySelector('a').href=previewHome+'?'+new URLSearchParams({'release-preview':'1',selectionVersion,catalogVersion})+'#/';
        preview.hidden=false;
      }
      pending.replaceChildren(...publicationRows(state.selection.groups,entries).map(markup=>{
        const li=document.createElement('li');
        li.innerHTML=markup;
        return li;
      }));
    }
    const counts = state.busy ? state : state.selection;
    const [summary,detail]=describeChanges(counts?.changes);
    dialog.querySelector('.release-summary strong').textContent=counts?.problem?'无法核对待发布内容':summary;
    dialog.querySelector('.release-summary p').textContent=counts?.problem||detail||'';
    if (Number.isInteger(counts?.photos)) {
      dialog.querySelector('[data-count]').textContent = '发布后全站共 '+counts.photos+' 张作品 · '+counts.collections+' 个子版块';
    }
    date.textContent = state.lastConfirmed ? '上次确认上线　' + new Date(state.lastConfirmed).toLocaleString('zh-CN',{hour12:false}) : '';
    if(state.phase==='confirmed'&&!state.skipped&&Number.isInteger(state.files))date.textContent+=' · 上传 '+state.files+' 个静态文件（含清单）';
    let hint = state.error || '';
    if (state.busy) hint = '可以关闭此窗口。后台服务器需保持运行，直到发布完成。';
    else if (!state.configured) hint = '此后台固定发布到 lsxbio.com。请管理员在服务器配置一次 CLOUDFLARE_API_TOKEN，然后重启后台。';
    else if (dirty) hint = '当前页面有未保存的修改。请先完成本机编辑，再发布到主站。';
    verificationRelease=state.verificationRelease||(state.phase==='unconfirmed'?state.release:undefined);
    const earlier=state.phase==='failed'&&verificationRelease&&!state.verifiedEarlier;
    if(earlier)hint=[hint,'上次切换的版本仍待核验。核验不会提交这次的修改。'].filter(Boolean).join(' ');
    note.textContent = hint;
    submit.disabled = sending || !state.configured || dirty || !ready;
    submit.textContent = state.busy ? '发布进行中' : ['unconfirmed','failed'].includes(state.phase) ? '重新发布' : counts?.changes?.unchanged?'核对并按需发布':'确认发布';
    check.hidden = !verificationRelease;
    check.textContent=earlier?'核验上次切换':'重新核验';
    check.disabled = sending || state.busy;
  }
  async function request(mode) {
    if (!dialog.open || sending) return;
    clearTimeout(timer);
    sending = true;
    preview.hidden=true;
    if(mode==='publish'){previousRelease=lastRelease||'';watchedRelease=undefined}
    if(mode==='verify')watchedRelease=verificationRelease;
    submit.disabled = true;
    check.disabled = true;
    try {
      const state = mode ? await api('/api/admin/publication','POST',{mode,selectionVersion,catalogVersion,verificationRelease}) : await api('/api/admin/publication');
      if(dialog.open&&!state.busy&&state.selection?.groups.some(group=>group.badge===undefined)){
        const fresh=await api('/api/admin?messages=none','GET',undefined,AbortSignal.timeout(4000));
        entries=fresh.entries;
      }
      if (!dialog.open) return;
      sending = false;
      // A retried status read can arrive after a lost submission response.
      const attempt=state.attempt||state.release;
      if (attempt&&(state.busy||(previousRelease!==undefined&&attempt!==previousRelease))) watchedRelease=attempt;
      lastRelease=attempt;
      if (state.phase==='confirmed'&&watchedRelease===attempt&&watchedRelease) {
        dialog.close();
        return;
      }
      draw(state);
      if (state.busy) timer = setTimeout(() => request(), 1300);
    } catch (error) {
      if (!dialog.open) return;
      info.textContent = '无法读取最新发布状态';
      if(error.status===409){sending=false;await request();if(dialog.open)note.textContent=error.message;return}
      if (error.status === 401 || error.status === 404) {
        note.textContent = error.status === 401 ? '登录已过期。请刷新页面并重新登录。' : '当前后台进程为旧版本。请打开新版后台或重启服务。';
        return;
      }
      note.textContent = error.message + ' 正在重新连接后台。';
      timer = setTimeout(() => request(), 3000);
    } finally { sending = false; notifyClosed(); }
  }
  submit.onclick = () => request('publish');
  check.onclick = () => request('verify');
  request();
}
