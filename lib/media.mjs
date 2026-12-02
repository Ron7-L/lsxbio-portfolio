import sharp from 'sharp';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const MAX_BYTES = 36 * 1024 * 1024;
export const MAX_PIXELS = 128_000_000;
const escapeXml = s => s.replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
function watermark(w, h, signature) {
  const size = Math.max(10, Math.min(w / (signature.length + 8) * 1.4, Math.min(w,h) * .033));
  const margin = Math.max(4, size * .9);
  const text = escapeXml(signature);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><text x="${w-margin}" y="${h-margin}" text-anchor="end" font-family="Arial,Microsoft YaHei,sans-serif" font-size="${size}" font-weight="bold" letter-spacing="1" stroke="#182018" stroke-opacity=".5" stroke-width="${size*.095}" paint-order="stroke" fill="white" fill-opacity=".86">${text}</text></svg>`);
}
export async function createFiles(mediaRoot, id, bytes, signature) {
  const input = () => sharp(bytes, { limitInputPixels:MAX_PIXELS, failOn:'warning' });
  const meta = await input().metadata();
  if (!['jpeg','png','webp'].includes(meta.format) || (meta.pages || 1) !== 1 || Math.min(meta.width,meta.height)<64) throw new Error('请选择单张 JPG、PNG 或 WebP 照片，短边至少 64 像素。');
  const swap = [5,6,7,8].includes(meta.orientation);
  const width = swap ? meta.height : meta.width, height = swap ? meta.width : meta.height;
  const dir = path.join(mediaRoot,id);
  await mkdir(mediaRoot,{recursive:true});
  await mkdir(dir);
  try {
    await writeFile(path.join(dir,'original'),bytes,{flag:'wx'});
    for (const [kind,maxWidth,quality] of [['full',width,94],['cover',1760,87],['thumb',720,80]]) {
      const w = Math.min(width,maxWidth), h = Math.max(1,Math.round(height*w/width));
      await input().rotate().resize(w,h,{fit:'fill'}).flatten({background:'#ffffff'}).toColourspace('srgb')
        .composite([{input:watermark(w,h,signature)}]).jpeg({quality,mozjpeg:true}).toFile(path.join(dir,kind+'.jpg'));
    }
    return {width,height};
  } catch(error) { await rm(dir,{recursive:true,force:true}); throw error; }
}
