import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, link, mkdir, mkdtemp, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {applySelection,projectSelection,releaseSelection} from './section-release.mjs';
import {sectionDirectory} from '../public/section-order.js';
import {changes,headers,imageStamp,kinds,sha256,snapshot,source,staticFiles} from './publication-plan.mjs';
import deployment from '../cloudflare/wrangler.json' with {type:'json'};

const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const host = 'https://lsxbio.com';
const assetLimit = 25 * 1024 * 1024;
const partSize = 16 * 1024 * 1024;
const active = new Set(['preparing', 'comparing', 'uploading', 'promoting', 'checking']);

// Wrangler needs all public paths in each manifest, including those it reuses.
// Materialize only the directory entries on filesystems that support hard links.
async function reuse(file,target){
  try{await link(file,target)}
  catch(error){
    if(!['EXDEV','EPERM','ENOTSUP','EACCES','ENOSYS','EMLINK'].includes(error.code))throw error;
    await copyFile(file,target);
  }
}

async function stageImage(media, assets, id, kind, record) {
  const file = path.join(media, id, kind + '.jpg');
  if(await imageStamp(file)!==record.stamp)throw Error('展示图已变更，请重新发布。');
  const {size}=await stat(file);
  const target = path.join(assets, 'media', id);
  if (size <= assetLimit) {
    await reuse(file, path.join(target, kind + '.jpg'));
    return;
  }
  const directory = path.join(target, kind + '-parts');
  await mkdir(directory);
  const count = Math.ceil(size / partSize);
  // Cache only split renditions alongside their source, so deleting a photo also
  // clears its parts. Never link the cache directory itself into public assets.
  const cache=path.join(media,id,'.release-'+kind);
  const index=path.join(cache,'cache.json');
  const part=i=>path.join(cache,i+'.bin');
  let valid=false;
  try{
    const saved=JSON.parse(await readFile(index,'utf8'));
    valid=saved.hash===record.hash&&saved.partSize===partSize&&saved.parts.length===count;
    for(let i=0;valid&&i<count;i++)valid=saved.parts[i]===await imageStamp(part(i));
  }catch{valid=false}
  if(!valid){
    await rm(cache,{recursive:true,force:true});
    await mkdir(cache);
    await splitImage(file,size,count,part);
    if(await imageStamp(file)!==record.stamp)throw Error('拆分全景图时文件发生变化，请重试。');
    const parts=await Promise.all(Array.from({length:count},(_,i)=>imageStamp(part(i))));
    await writeFile(index,JSON.stringify({hash:record.hash,partSize,parts}));
  }
  for(let i=0;i<count;i++)await reuse(part(i),path.join(directory,i+'.bin'));
  await writeFile(path.join(directory, 'index.json'), JSON.stringify({size, partSize, count}));
}

async function splitImage(file,size,count,part){
  const input = await open(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(partSize);
    for (let index = 0; index < count; index++) {
      const length = Math.min(partSize, size - index * partSize);
      let filled = 0;
      while (filled < length) {
        const {bytesRead} = await input.read(buffer, filled, length - filled, null);
        if (!bytesRead) throw new Error('读取展示图时文件发生变化，请重试。');
        filled += bytesRead;
      }
      await writeFile(part(index), buffer.subarray(0, length),{flag:'wx'});
    }
  } finally { await input.close(); }
}

export async function stagePublication(directory, media, catalog, release, manifest) {
  manifest??=await snapshot(media,catalog);
  const assets = path.join(directory, 'assets');
  for (const folder of ['data', 'fonts', 'folio', 'media']) await mkdir(path.join(assets, folder), {recursive:true});
  for (const file of staticFiles) await copyFile(path.join(source, 'assets', file), path.join(assets, file));
  for (const file of ['wrangler.json', 'worker.mjs']) await copyFile(path.join(source, file), path.join(directory, file));
  for (const photo of catalog.photos) {
    if (!/^[\w-]+$/.test(photo.id)) throw new Error('作品编号无效，无法发布。');
    await mkdir(path.join(assets, 'media', photo.id));
    for (const kind of kinds) await stageImage(media, assets, photo.id, kind, manifest.images[photo.id][kind]);
  }
  const bytes = JSON.stringify(catalog);
  const digest = sha256(bytes);
  await writeFile(path.join(assets, 'data/catalog.json'), bytes);
  await writeFile(path.join(assets, 'data/publication.json'), JSON.stringify({release, digest}));
  await writeFile(path.join(assets, '_headers'), headers);
  return digest;
}

export function wranglerEnvironment(output, inherited = process.env) {
  // Ignore destination overrides inherited from another Cloudflare project.
  const env = {...inherited};
  for (const key of Object.keys(env)) {
    if (['CF_ACCOUNT_ID','CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_ENV','WRANGLER_CI_OVERRIDE_NAME'].includes(key.toUpperCase())) delete env[key];
  }
  return {...env, CLOUDFLARE_ACCOUNT_ID:deployment.account_id, CI:'true', WRANGLER_SEND_METRICS:'false', WRANGLER_OUTPUT_FILE_PATH:output};
}

// Optional telemetry only. Do not infer file counts from the size of the catalog
// or expose any provider logs if Wrangler changes its output format.
export function uploadedFiles(output){
  const clean=output.replace(/\x1b\[[0-9;]*m/g,'');
  if(/No updated asset files to upload\./.test(clean))return 0;
  const match=/Success! Uploaded (\d+) files?\b/.exec(clean);
  return match?Number(match[1]):null;
}

function command(directory, args, output) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [wrangler, ...args, '--config', 'wrangler.json'], {
      cwd:directory, windowsHide:true, stdio:['ignore','pipe','pipe'],
      env:wranglerEnvironment(output)
    });
    // Provider diagnostics can contain account details. Return only classified errors to the browser.
    let tail = '';
    const consume = chunk => { tail = (tail + chunk.toString()).slice(-8192); };
    child.stdout.on('data', consume);
    child.stderr.on('data', consume);
    child.once('error', () => reject(new Error('无法启动发布工具，请在后台服务器安装项目依赖。')));
    child.once('close', code => {
      if (code === 0) return resolve(uploadedFiles(tail));
      if (/authentication|unauthorized|forbidden|permission|10000/i.test(tail)) {
        return reject(new Error('Cloudflare 拒绝了发布请求，请检查令牌是否有效，并已获得正式站所属账号的 Workers Scripts 编辑权限。'));
      }
      reject(new Error('Cloudflare 发布命令未完成，请检查后台服务器网络和 Cloudflare 配置后重试。'));
    });
  });
}

// Read one marker and its catalog together. A matching catalog alone cannot
// distinguish releases that contain the same photos but different site code.
export async function matchRelease(candidates, request = fetch) {
  const options = {cache:'no-store', redirect:'error', signal:AbortSignal.timeout(8000)};
  const suffix = '?release=' + candidates[0].release + '&probe=' + randomUUID();
  const res = await request(host + '/data/publication.json' + suffix, options);
  if (!res.ok) return null;
  const marker = await res.json();
  const match=candidates.find(row=>row.release===marker.release&&row.digest===marker.digest);
  if(!match)return null;
  const catalog = await request(host + '/data/catalog.json' + suffix, options);
  return catalog.ok && sha256(Buffer.from(await catalog.arrayBuffer()))===match.digest?match:null;
}

export async function verifyRelease(candidate, request = fetch) {
  return Boolean(await matchRelease([candidate],request));
}

const cloud = {
  configured:() => Boolean(process.env.CLOUDFLARE_API_TOKEN?.trim()),
  async upload(directory, release) {
    const record = path.join(directory, 'upload.jsonl');
    const files = await command(directory, ['versions','upload','--keep-vars','--message','Portfolio ' + release], record);
    const lines = (await readFile(record, 'utf8')).trim().split(/\r?\n/).map(line => JSON.parse(line));
    const result = lines.find(item => item.type === 'version-upload' && item.worker_name === deployment.name);
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(result?.version_id || '')) {
      throw new Error('Cloudflare 未返回正式站的版本编号。');
    }
    return {version:result.version_id,files};
  },
  promote(directory, version) {
    return command(directory, ['versions','deploy', version + '@100%', '--yes'], path.join(directory, 'deploy.jsonl'));
  },
  verify:verifyRelease,match:matchRelease
};

export function createPublisher(store, provider = cloud, options = {}) {
  const key = 'cloudflare-publication';
  const confirmedKey=key+'-confirmed', candidateKey=key+'-candidate';
  const unresolvedKey=key+'-unresolved';
  const verificationKey=key+'-verification';
  const historyKey=key+'-pending-manifests';
  function readState() {
    const saved = store.pref(key, {phase:'idle'});
    if (!active.has(saved.phase)) return saved;
    if (saved.ownerPid) {
      try { process.kill(saved.ownerPid, 0); return saved; } catch (error) { if (error.code === 'EPERM') return saved; }
    }
    const uncertain = ['promoting','checking'].includes(saved.phase);
    return {...saved, phase:uncertain?'unconfirmed':'failed', error:uncertain?'后台重启，请重新核验正式域名。':'后台重启，准备中的发布已中断，可重新发布。'};
  }
  let current;
  let work;
  function save(changes) {
    current = {...current, ...changes};
    store.setPref(key, current);
  }
  function verificationTarget(state){
    if(state.phase==='unconfirmed')return state;
    if(state.phase!=='failed')return null;
    const previous=store.pref(verificationKey,null);
    if(!previous)return null;
    const manifest=store.pref(candidateKey,null);
    return manifest?.release===previous.release&&manifest.digest===previous.digest?previous:null;
  }
  function status() {
    const {ownerPid, ...saved} = readState();
    return {...saved,verificationRelease:verificationTarget(saved)?.release,configured:provider.configured(), busy:Boolean(work) || active.has(saved.phase), host};
  }
  function queuedPhotos(rows){
    return releaseSelection(store,rows).groups.flatMap(group=>group.photos.map(photo=>photo.id));
  }
  // A switch may have succeeded even when the domain check timed out. Inspect
  // the actual release, not the editable preview, which can change afterwards.
  function unresolvedPhotos(state,previous){
    const ids=new Set(store.pref(unresolvedKey,null)||[]);
    if(['promoting','checking','unconfirmed'].includes(state.phase)){
      const candidate=store.pref(candidateKey,null);
      for(const id of Object.keys(previous||{}))ids.add(id);
      if(candidate?.release===state.release&&candidate?.digest===state.digest){
        for(const id of Object.keys(candidate?.images||{}))ids.add(id);
      }
    }
    return ids;
  }
  // These fields are only for the editor. Never put them into a public catalog.
  function withPhotoStatus(entries,queued){
    if(!entries.some(row=>row.kind==='photo'))return entries;
    const state=readState();
    const images=store.pref(confirmedKey,null)?.images;
    const uncertain=unresolvedPhotos(state,images);
    const pending=new Set(queued??queuedPhotos());
    return entries.map(row=>{
      if(row.kind!=='photo')return row;
      const {id,live}=row;
      const previous=images?.[id];
      let siteStatus;
      if(uncertain.has(id))siteStatus='unconfirmed';
      else if(!live)siteStatus=previous?'withdraw':'draft';
      else if(!previous)siteStatus='preview';
      else {
        // Posting permissions can change independently of the published photo.
        const matches=[true,false].some(commentsOpen=>
          sha256(JSON.stringify({id,...live,commentsOpen}))===previous.metadata);
        siteStatus=matches?'published':'update';
      }
      return {...row,siteStatus,inRelease:pending.has(id)};
    });
  }
  function releasePlan(selectionVersion,catalogVersion){
    const rows=store.rows(),selection=releaseSelection(store,rows);
    if(selectionVersion!==undefined&&selectionVersion!==selection.version)
      throw Object.assign(Error('选片已变化，请重新核对发布清单。'),{status:409});
    const catalog=store.catalog(null,projectSelection(store,selection));
    const digest=sha256(JSON.stringify(catalog));
    if(catalogVersion!==undefined&&catalogVersion!==digest)
      throw Object.assign(Error('站点预览已变化，请重新核对发布清单。'),{status:409});
    return {selection,catalog,digest,rows};
  }
  function preview(selectionVersion,catalogVersion){
    if(!selectionVersion||!catalogVersion)throw Object.assign(Error('请从发布清单打开预览。'),{status:400});
    return releasePlan(selectionVersion,catalogVersion).catalog;
  }
  async function inspect(){
    const state=status();
    if(state.busy)return state;
    const {selection,catalog,digest,rows}=releasePlan();
    // Keep duplicate names distinguishable with their stable numbers, but
    // count only visible photos from this exact release, never another GET.
    const directory=sectionDirectory(rows,catalog.collections);
    const groups=selection.groups.map(group=>{
      const {detail,thumb}=directory.get(group.id);
      return {...group,badge:detail?{detail,thumb}:null};
    });
    const previous=store.pref(confirmedKey,null);
    const summary={...selection,groups,photos:catalog.photos.length,collections:catalog.collections.length,
      catalogVersion:digest,changes:{initial:true}};
    if(previous){
      try{
        summary.changes=changes(previous,await snapshot(store.media,catalog,previous));
      }catch(error){
        summary.problem=error.code?'无法检查站点文件，请检查后台安装是否完整。':error.message;
      }
    }
    const latest=status();
    if(latest.busy)return latest;
    if(latest.attempt!==state.attempt||latest.phase!==state.phase)return inspect();
    return {...state,selection:summary};
  }
  function confirm(earlier){
    const candidate=store.pref(candidateKey,null);
    store.db.exec('BEGIN IMMEDIATE');
    try{
      // Only a verified release can advance the comparison baseline. The candidate
      // remains available across a restart or lost response until verification.
      if(earlier){
        // The domain still serves an older release. Reconcile the badges,
        // but keep the latest switch checkable in case propagation is delayed.
        store.setPref(confirmedKey,earlier);
        store.setPref(verificationKey,current);
        save({phase:'failed',verifiedEarlier:true,lastConfirmed:new Date().toISOString(),
          error:'主站仍在显示较早的版本。此次切换尚未生效，可稍后重新核验。'});
      }else{
        if(candidate?.release===current.release&&candidate.digest===current.digest){
          store.setPref(confirmedKey,{...candidate,version:current.version});
          store.setPref(candidateKey,null);
        }
        store.setPref(verificationKey,null);
        store.setPref(historyKey,[]);
        save({phase:'confirmed',verifiedEarlier:false,lastConfirmed:new Date().toISOString(), error:''});
      }
      store.setPref(unresolvedKey,null);
      store.db.exec('COMMIT');
    }catch(error){store.db.exec('ROLLBACK');throw error}
  }
  async function verify(reconcile=false) {
    save({phase:'checking',verifiedEarlier:false,error:''});
    const checks=options.checks??6;
    for (let i=0; i<checks; i++) {
      if (i) await new Promise(done => setTimeout(done, options.delay ?? 2500));
      // Only on a separate recheck, after giving the latest switch time to
      // propagate, consider previous attempts and the last confirmed version.
      const candidates=[current];
      if(reconcile&&i===checks-1){
        const previous=store.pref(confirmedKey,null);
        candidates.push(...store.pref(historyKey,[]));
        if(previous&&!candidates.some(c=>c.release===previous.release))candidates.push(previous);
      }
      let match;
      try{
        if(provider.match)match=await provider.match(candidates);
        else for(const row of candidates)if(await provider.verify(row)){match=row;break}
      }catch{ /* allow time for propagation */ }
      if(match){confirm(match===current?null:match);return}
    }
    save({phase:'unconfirmed', error:'正式域名尚未确认这次发布。稍后可单独核验，无需重新上传。'});
  }
  async function publish(catalog) {
    let directory;
    try {
      const previous=store.pref(confirmedKey,null);
      const manifest=await snapshot(store.media,catalog,previous);
      const diff=changes(previous,manifest);
      save({changes:diff,digest:manifest.digest});
      if(diff.unchanged){
        save({phase:'comparing'});
        let same;
        try{same=await provider.verify({release:previous.release,digest:previous.digest})}
        catch{throw Error('暂时无法核对正式域名，请稍后重试。')}
        if(same){
          store.db.exec('BEGIN IMMEDIATE');
          try{
            store.setPref(candidateKey,null);
            store.setPref(historyKey,[]);
            store.setPref(unresolvedKey,null);
            store.setPref(verificationKey,null);
            save({phase:'confirmed',skipped:true,files:0,version:previous.version,release:previous.release});
            store.db.exec('COMMIT');
          }catch(error){store.db.exec('ROLLBACK');throw error}
          return;
        }
      }
      // Keep temporary links on the media volume, including a mounted WSL data disk.
      directory = await mkdtemp(path.join(path.dirname(store.media),'.lsxbio-release-'));
      const digest = await stagePublication(directory, store.media, catalog, current.release, manifest);
      save({phase:'uploading', digest});
      const upload = await provider.upload(directory, current.release);
      const {version,files=null}=typeof upload==='string'?{version:upload}:upload;
      // Until a switch is actually attempted the last candidate is still verifiable.
      store.db.exec('BEGIN IMMEDIATE');
      try{
        const prior=store.pref(candidateKey,null);
        if(prior){
          const history=store.pref(historyKey,[]);
          const priorState=store.pref(verificationKey,null);
          const priorVersion=prior.version??(priorState?.release===prior.release?priorState.version:null);
          store.setPref(historyKey,[{...prior,version:priorVersion},...history]);
        }
        store.setPref(candidateKey,{...manifest,release:current.release,version});
        store.setPref(verificationKey,null);
        save({phase:'promoting', version,files});
        store.db.exec('COMMIT');
      }catch(error){store.db.exec('ROLLBACK');throw error}
      try { await provider.promote(directory, version); }
      catch (error) {
        save({phase:'unconfirmed', error:error.message + ' 本次切换结果待核验。'});
        return;
      }
      await verify();
    } catch (error) {
      save({phase:'failed', error:error.code?'发布文件准备失败，请检查可用空间、文件权限和依赖。':error.message});
    } finally {
      if (directory) await rm(directory, {recursive:true, force:true, maxRetries:3}).catch(()=>{});
    }
  }
  function start(mode='publish',selectionVersion,catalogVersion,verificationRelease) {
    if (work) return status();
    let catalog;
    store.db.exec('BEGIN IMMEDIATE');
    try {
      current = readState();
      if (active.has(current.phase)) {
        store.db.exec('COMMIT');
        return status();
      }
      if (mode === 'verify') {
        const target=verificationTarget(current);
        if(!target)throw Object.assign(new Error('当前没有待核验的发布。'), {status:409});
        if(verificationRelease!==undefined&&verificationRelease!==target.release)
          throw Object.assign(new Error('待核验的版本已变化，请重新核对。'), {status:409});
        current=target;
        save({phase:'checking', ownerPid:process.pid, error:''});
      } else {
        if (!provider.configured()) throw Object.assign(new Error('请先在后台服务器配置 Cloudflare 发布凭据。'), {status:503});
        const plan=releasePlan(selectionVersion,catalogVersion);
        applySelection(store,selectionVersion);
        catalog=plan.catalog;
        if(plan.digest!==sha256(JSON.stringify(store.catalog()))){
          throw Object.assign(Error('站点预览已变化，请重新核对发布清单。'),{status:409});
        }
        // A failed retry must not erase uncertainty about an earlier switch.
        if(current.phase==='unconfirmed'){
          store.setPref(verificationKey,current);
          store.setPref(unresolvedKey,[...unresolvedPhotos(current,store.pref(confirmedKey,null)?.images)]);
        }
        const release=randomUUID();
        save({ownerPid:process.pid, release,attempt:release, phase:'preparing', started:new Date().toISOString(), version:null, digest:null, error:'',
          skipped:false,verifiedEarlier:false,files:null,changes:null,
          photos:catalog.photos.length, collections:catalog.collections.length});
      }
      store.db.exec('COMMIT');
    } catch (error) {
      store.db.exec('ROLLBACK');
      throw error;
    }
    work = (mode === 'verify' ? verify(true) : publish(catalog)).finally(() => { work = undefined; });
    return status();
  }
  return {status, inspect, preview, start, withPhotoStatus,queuedPhotos};
}
