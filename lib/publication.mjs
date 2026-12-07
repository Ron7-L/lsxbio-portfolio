import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { houseImages } from './folio.mjs';
import {applySelection} from './section-release.mjs';
import deployment from '../cloudflare/wrangler.json' with {type:'json'};

const source = fileURLToPath(new URL('../cloudflare/', import.meta.url));
const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const host = 'https://lsxbio.com';
const assetLimit = 25 * 1024 * 1024;
const partSize = 16 * 1024 * 1024;
const staticFiles = [
  'index.html', 'app.js', 'theme-pages.js', 'shared.js', 'series-filter.js', 'composition.js', 'carousel.js',
  'styles.css', 'exhibition.js', 'exhibition.css', 'favicon.svg', 'robots.txt',
  'fonts/MaShanZheng-Regular.ttf', 'fonts/inscriptions.woff2', 'fonts/OFL.txt',
  'folio/credits.json', ...houseImages.map(name => 'folio/' + name + '.jpg')
];
const active = new Set(['preparing', 'uploading', 'promoting', 'checking']);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function stageImage(media, assets, id, kind) {
  const file = path.join(media, id, kind + '.jpg');
  let size;
  try { size = (await stat(file)).size; } catch { /* reported below */ }
  if (!size) throw new Error('缺少展示图 ' + id + '/' + kind + '.jpg，请检查后台媒体目录。');
  const target = path.join(assets, 'media', id);
  if (size <= assetLimit) {
    await copyFile(file, path.join(target, kind + '.jpg'));
    return;
  }
  const directory = path.join(target, kind + '-parts');
  await mkdir(directory);
  const input = await open(file, 'r');
  try {
    const count = Math.ceil(size / partSize);
    const buffer = Buffer.allocUnsafe(partSize);
    for (let index = 0; index < count; index++) {
      const length = Math.min(partSize, size - index * partSize);
      let filled = 0;
      while (filled < length) {
        const {bytesRead} = await input.read(buffer, filled, length - filled, null);
        if (!bytesRead) throw new Error('读取展示图时文件发生变化，请重试。');
        filled += bytesRead;
      }
      await writeFile(path.join(directory, String(index) + '.bin'), buffer.subarray(0, length));
    }
    await writeFile(path.join(directory, 'index.json'), JSON.stringify({size, partSize, count}));
  } finally { await input.close(); }
}

export async function stagePublication(directory, media, catalog, release) {
  const assets = path.join(directory, 'assets');
  for (const folder of ['data', 'fonts', 'folio', 'media']) await mkdir(path.join(assets, folder), {recursive:true});
  for (const file of staticFiles) await copyFile(path.join(source, 'assets', file), path.join(assets, file));
  for (const file of ['wrangler.json', 'worker.mjs']) await copyFile(path.join(source, file), path.join(directory, file));
  for (const photo of catalog.photos) {
    if (!/^[\w-]+$/.test(photo.id)) throw new Error('作品编号无效，无法发布。');
    await mkdir(path.join(assets, 'media', photo.id));
    for (const kind of ['thumb', 'cover', 'full']) await stageImage(media, assets, photo.id, kind);
  }
  const bytes = JSON.stringify(catalog);
  const digest = sha256(bytes);
  await writeFile(path.join(assets, 'data/catalog.json'), bytes);
  await writeFile(path.join(assets, 'data/publication.json'), JSON.stringify({release, digest}));
  await writeFile(path.join(assets, '_headers'), '/data/*\n  Cache-Control: no-store\n');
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
      if (code === 0) return resolve();
      if (/authentication|unauthorized|forbidden|permission|10000/i.test(tail)) {
        return reject(new Error('Cloudflare 拒绝了发布请求，请检查令牌是否有效，并已获得正式站所属账号的 Workers Scripts 编辑权限。'));
      }
      reject(new Error('Cloudflare 发布命令未完成，请检查后台服务器网络和 Cloudflare 配置后重试。'));
    });
  });
}

export async function verifyRelease({release, digest}, request = fetch) {
  const options = {cache:'no-store', redirect:'error', signal:AbortSignal.timeout(8000)};
  const suffix = '?release=' + release + '&probe=' + randomUUID();
  const res = await request(host + '/data/publication.json' + suffix, options);
  if (!res.ok) return false;
  const marker = await res.json();
  if (marker.release !== release || marker.digest !== digest) return false;
  const catalog = await request(host + '/data/catalog.json' + suffix, options);
  return catalog.ok && sha256(Buffer.from(await catalog.arrayBuffer())) === digest;
}

const cloud = {
  configured:() => Boolean(process.env.CLOUDFLARE_API_TOKEN?.trim()),
  async upload(directory, release) {
    const record = path.join(directory, 'upload.jsonl');
    await command(directory, ['versions','upload','--keep-vars','--message','Portfolio ' + release], record);
    const lines = (await readFile(record, 'utf8')).trim().split(/\r?\n/).map(line => JSON.parse(line));
    const result = lines.find(item => item.type === 'version-upload' && item.worker_name === deployment.name);
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(result?.version_id || '')) {
      throw new Error('Cloudflare 未返回正式站的版本编号。');
    }
    return result.version_id;
  },
  promote(directory, version) {
    return command(directory, ['versions','deploy', version + '@100%', '--yes'], path.join(directory, 'deploy.jsonl'));
  },
  verify:verifyRelease
};

export function createPublisher(store, provider = cloud, options = {}) {
  const key = 'cloudflare-publication';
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
  function status() {
    const {ownerPid, ...saved} = readState();
    return {...saved, configured:provider.configured(), busy:Boolean(work) || active.has(saved.phase), host};
  }
  async function verify() {
    save({phase:'checking', error:''});
    for (let i=0; i<(options.checks ?? 6); i++) {
      if (i) await new Promise(done => setTimeout(done, options.delay ?? 2500));
      try {
        if (await provider.verify(current)) {
          save({phase:'confirmed', lastConfirmed:new Date().toISOString(), error:''});
          return;
        }
      } catch { /* Allow for propagation and temporary network errors. */ }
    }
    save({phase:'unconfirmed', error:'正式域名尚未确认这次发布。稍后可单独核验，无需重新上传。'});
  }
  async function publish(catalog) {
    let directory;
    try {
      directory = await mkdtemp(path.join(tmpdir(), 'lsxbio-release-'));
      const digest = await stagePublication(directory, store.media, catalog, current.release);
      save({phase:'uploading', digest});
      const version = await provider.upload(directory, current.release);
      save({phase:'promoting', version});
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
  function start(mode='publish',selectionVersion) {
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
        if (current.phase !== 'unconfirmed') throw Object.assign(new Error('当前没有待核验的发布。'), {status:409});
        save({phase:'checking', ownerPid:process.pid, error:''});
      } else {
        if (!provider.configured()) throw Object.assign(new Error('请先在后台服务器配置 Cloudflare 发布凭据。'), {status:503});
        applySelection(store,selectionVersion);
        catalog = store.catalog();
        save({ownerPid:process.pid, release:randomUUID(), phase:'preparing', started:new Date().toISOString(), version:null, digest:null, error:'',
          photos:catalog.photos.length, collections:catalog.collections.length});
      }
      store.db.exec('COMMIT');
    } catch (error) {
      store.db.exec('ROLLBACK');
      throw error;
    }
    work = (mode === 'verify' ? verify() : publish(catalog)).finally(() => { work = undefined; });
    return status();
  }
  return {status, start};
}
