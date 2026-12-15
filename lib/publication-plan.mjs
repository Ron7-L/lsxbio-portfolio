import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {houseImages} from './folio.mjs';

export const source = fileURLToPath(new URL('../cloudflare/', import.meta.url));
export const kinds = ['thumb','cover','full'];
export const headers = '/data/*\n  Cache-Control: no-store\n';
export const staticFiles = [
  'index.html', 'app.js', 'catalog-compat.js', 'theme-pages.js', 'shared.js', 'series-filter.js', 'composition.js', 'carousel.js',
  'styles.css', 'exhibition.js', 'exhibition.css', 'guestbook.js', 'guestbook.css', 'favicon.svg', 'robots.txt',
  'fonts/MaShanZheng-Regular.ttf', 'fonts/inscriptions.woff2', 'fonts/OFL.txt',
  'folio/credits.json', ...houseImages.map(name => 'folio/' + name + '.jpg')
];
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const fingerprint = value => sha256(JSON.stringify(value));

// Renditions are immutable after upload. Hard links change ctime, but not mtime.
// A restore, replacement or rewrite invalidates the cached content hash.
export async function imageStamp(file){
  const s=await lstat(file,{bigint:true});
  if(!s.isFile()||!s.size)throw Error('无效的展示图。');
  return [s.dev,s.ino,s.birthtimeNs,s.mtimeNs,s.size].join('/');
}

async function describe(file,previous){
  const stamp=await imageStamp(file);
  if(previous?.stamp===stamp)return previous;
  const hash=createHash('sha256');
  for await(const bytes of createReadStream(file))hash.update(bytes);
  if(stamp!==await imageStamp(file))throw Error('读取展示图时文件发生变化，请重试。');
  return {stamp,hash:hash.digest('hex')};
}

// This index stays in SQLite. Do not include local paths, filenames of originals,
// draft metadata or the per-release random marker in the public comparison.
export async function snapshot(media,catalog,previous){
  const assets=['wrangler.json','worker.mjs',...staticFiles.map(file=>'assets/'+file)];
  const site=fingerprint([headers,...await Promise.all(assets.map(async file=>[file,sha256(await readFile(path.join(source,file)))]))]);
  const {photos,...layout}=catalog;
  const images=Object.create(null);
  for(const photo of photos){
    const {id}=photo;
    if(!/^[\w-]+$/.test(id))throw Error('作品编号无效，无法发布。');
    const record=images[id]={metadata:fingerprint(photo)};
    for(const kind of kinds){
      const relative=id+'/'+kind+'.jpg';
      try{record[kind]=await describe(path.join(media,relative),previous?.images[id]?.[kind])}
      catch{throw Error('缺少展示图或无法读取 '+relative+'，请检查后台媒体目录。')}
    }
  }
  return {digest:fingerprint(catalog),site,layout:fingerprint(layout),images};
}

export function changes(before,after){
  if(!before)return {initial:true};
  const diff={added:0,removed:0,replaced:0,metadata:0,reused:0,
    layout:before.layout!==after.layout,site:before.site!==after.site};
  for(const [id,row] of Object.entries(after.images)){
    if(!Object.hasOwn(before.images,id)){diff.added++;continue}
    const old=before.images[id];
    if(kinds.some(k=>row[k].hash!==old[k].hash))diff.replaced++;
    else diff.reused++;
    if(row.metadata!==old.metadata)diff.metadata++;
  }
  for(const id of Object.keys(before.images))if(!Object.hasOwn(after.images,id))diff.removed++;
  diff.unchanged=before.digest===after.digest&&!diff.site&&!diff.added&&!diff.removed&&!diff.replaced;
  return diff;
}
