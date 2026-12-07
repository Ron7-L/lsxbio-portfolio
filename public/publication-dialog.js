import {api} from './shared.js';

const phases = {
  idle:'尚未从此后台发布', preparing:'正在准备作品和图片', uploading:'正在上传到 Cloudflare',
  promoting:'正在切换正式站版本', checking:'正在核验正式域名',
  confirmed:'正式域名已确认上线', unconfirmed:'版本切换结果待核验', failed:'本次发布未完成'
};

export function openPublication({dirty}) {
  if (document.querySelector('.publication-dialog')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'publication-dialog';
  dialog.setAttribute('aria-labelledby','publication-title');
  dialog.innerHTML = '<header><h2 id="publication-title">发布到主站</h2><button type="button" aria-label="关闭" autofocus>×</button></header>'
    + '<a class="publication-host" href="https://lsxbio.com" target="_blank" rel="noopener">lsxbio.com ↗</a>'
    + '<p>首页、摄影系列和带水印的展示图将一起上线。将按当前站点预览和下方选片清单发布。</p>'
    + '<p data-count></p><ul data-selections></ul><div class="publication-state" role="status" aria-live="polite"></div><p class="publication-note"></p><small></small>'
    + '<footer><button type="button" data-check hidden>重新核验</button><button type="button" class="solid" data-submit disabled>确认发布</button></footer>';
  document.body.append(dialog);
  const info = dialog.querySelector('.publication-state');
  const note = dialog.querySelector('.publication-note');
  const date = dialog.querySelector('small');
  const submit = dialog.querySelector('[data-submit]');
  const check = dialog.querySelector('[data-check]');
  let selectionVersion,timer, sending = false, watchedRelease, lastRelease, previousRelease;
  dialog.querySelector('header button').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {clearTimeout(timer); dialog.remove();}, {once:true});
  dialog.showModal();

  function draw(state) {
    const phaseText=phases[state.phase] || '正在读取发布状态';
    if(info.textContent!==phaseText)info.textContent=phaseText;
    const pending=dialog.querySelector('[data-selections]');
    if(state.selection){
      selectionVersion=state.selection.version;
      pending.replaceChildren(...state.selection.groups.map(group=>{
        const li=document.createElement('li');
        li.textContent=group.title+' · 新增 '+group.photos.length+' 幅：'+group.photos.map(p=>p.title).join('、');
        return li;
      }));
    }
    const counts = state.busy ? state : state.selection;
    if (Number.isInteger(counts?.photos)) {
      dialog.querySelector('[data-count]').textContent = (state.busy?'本次发布':'站点预览') + '　' + counts.photos + ' 张作品 · ' + counts.collections + ' 个系列';
    }
    date.textContent = state.lastConfirmed ? '上次确认上线　' + new Date(state.lastConfirmed).toLocaleString('zh-CN',{hour12:false}) : '';
    let hint = state.error || '';
    if (state.busy) hint = '可以关闭此窗口。后台服务器需保持运行，直到发布完成。';
    else if (!state.configured) hint = '此后台固定发布到 lsxbio.com。请管理员在服务器配置一次 CLOUDFLARE_API_TOKEN，然后重启后台。';
    else if (dirty) hint = '当前页面有未保存的修改。请先完成本机编辑，再发布到主站。';
    note.textContent = hint;
    submit.disabled = sending || state.busy || !state.configured || dirty;
    submit.textContent = state.busy ? '发布进行中' : ['unconfirmed','failed'].includes(state.phase) ? '重新发布' : '确认发布';
    check.hidden = state.phase !== 'unconfirmed';
    check.disabled = sending || state.busy;
  }
  async function request(mode) {
    if (!dialog.open || sending) return;
    clearTimeout(timer);
    sending = true;
    if(mode==='publish'){previousRelease=lastRelease||'';watchedRelease=undefined}
    if(mode==='verify')watchedRelease=lastRelease;
    submit.disabled = true;
    check.disabled = true;
    try {
      const state = mode ? await api('/api/admin/publication','POST',{mode,selectionVersion}) : await api('/api/admin/publication');
      if (!dialog.open) return;
      sending = false;
      // A retried status read can arrive after a lost submission response.
      if (state.release&&(state.busy||(previousRelease!==undefined&&state.release!==previousRelease))) watchedRelease=state.release;
      lastRelease=state.release;
      if (state.phase==='confirmed'&&watchedRelease===state.release&&watchedRelease) {
        dialog.close();
        return;
      }
      draw(state);
      if (state.busy) timer = setTimeout(() => request(), 1300);
    } catch (error) {
      if (!dialog.open) return;
      info.textContent = '无法读取最新发布状态';
      if(error.status===409){draw(await api('/api/admin/publication'));note.textContent=error.message;return}
      if (error.status === 401 || error.status === 404) {
        note.textContent = error.status === 401 ? '登录已过期。请刷新页面并重新登录。' : '当前后台进程为旧版本。请打开新版后台或重启服务。';
        return;
      }
      note.textContent = error.message + ' 正在重新连接后台。';
      timer = setTimeout(() => request(), 3000);
    } finally { sending = false; }
  }
  submit.onclick = () => request('publish');
  check.onclick = () => request('verify');
  request();
}
