import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile, stat} from 'node:fs/promises';
import path from 'node:path';
import {openStudio,studioStorage} from '../lib/studio-upgrade.mjs';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
try{process.loadEnvFile(path.join(root,'.env'))}catch(error){if(error.code!=='ENOENT')throw error}
const directory=process.env.PORTFOLIO_DATA||path.join(root,'.local');

async function check(){
  for(const key of ['REMOTE_ADMIN_EMAILS','RESEND_API_KEY','CLOUDFLARE_API_TOKEN']){
    if(!process.env[key]?.trim())throw Error('缺少后台配置 '+key);
  }
  const credential=JSON.parse(await readFile(path.join(directory,'tunnel','connector.json'),'utf8'));
  const project=JSON.parse(await readFile(path.join(root,'cloudflare','wrangler.json'),'utf8'));
  if(credential.AccountTag!==project.account_id||!credential.TunnelSecret||!credential.TunnelID)throw Error('未找到本站可用的隧道凭据');
  if(!(await readFile(path.join(directory,'admin-password.txt'),'utf8')).trim())throw Error('缺少原后台口令文件');
  const active=await studioStorage(directory);
  const db=new DatabaseSync(path.join(active,'portfolio.sqlite'),{readOnly:true});
  try{
    if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('SQLite 检查未通过，请重新复制停服后的数据');
    if(!db.prepare("SELECT id FROM entries WHERE id='folio'").get())throw Error('缺少首页编排数据');
    const photos=db.prepare("SELECT id FROM entries WHERE kind='photo' ORDER BY id").all();
    const {count}=db.prepare("SELECT count(*) AS count FROM entries WHERE kind='collection'").get();
    const digest=createHash('sha256');
    for(const {id} of photos){
      for(const name of ['original','thumb.jpg','cover.jpg','full.jpg']){
        const filename=path.join(active,'media',id,name);
        const file=await stat(filename);
        if(!file.isFile()||file.size===0)throw Error('照片文件不完整 '+id+'/'+name);
        digest.update(JSON.stringify([id,name,file.size])+'\n');
        for await(const chunk of createReadStream(filename))digest.update(chunk);
      }
    }
    const visible=db.prepare("SELECT COUNT(live) AS n FROM entries WHERE kind='photo'").get().n;
    console.log('检查通过。作品库共 '+photos.length+' 张，已公开 '+visible+' 张，系列 '+count+' 个。原片及三种展示图齐全。');
    console.log('媒体校验码 '+digest.digest('hex'));
  }finally{db.close()}
  if(process.argv.includes('--upgrade')){
    const store=await openStudio(root,directory);
    try{
      const catalog=store.catalog();
      console.log('新版后台已就绪。当前公开清单有 '+catalog.photos.length+' 张作品，'+catalog.themes.length+' 个首页主题。未启动隧道，未发布主站。');
    }finally{store.db.close()}
  }
}
check().catch(error=>{console.error('迁移检查失败。'+error.message);process.exitCode=1});
