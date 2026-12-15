import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,createHmac,randomBytes,randomUUID,scryptSync,timingSafeEqual} from 'node:crypto';
import {readFile,writeFile,rm,stat} from 'node:fs/promises';
import {openStudio,studioStorage} from './lib/studio-upgrade.mjs';
import {createPublisher} from './lib/publication.mjs';
import {createFiles,MAX_BYTES,MAX_PIXELS} from './lib/media.mjs';
import {houseImages,cleanFolio} from './lib/folio.mjs';
import {sectionConflicts,validateSectionAdditions} from './lib/themes.mjs';
import {recordSelection} from './lib/section-release.mjs';
import {arrangeSections,includeSection} from './public/section-order.js';
import {newPhotoRefs,mergeUploadOrder} from './public/composition.js';
import {createEmailChallenges,remoteHost} from './lib/remote-login.mjs';
import {isIP} from 'node:net';
import {once} from 'node:events';
import {startAdminTunnel} from './lib/admin-tunnel.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
try {process.loadEnvFile(path.join(root,'.env'))} catch(error) {if(error.code!=='ENOENT')throw error}
const port=Number(process.env.PORT||8787);
const origin='http://127.0.0.1:'+port;
const storage=process.env.PORTFOLIO_DATA||path.join(root,'.local');
const withTunnel=process.argv.includes('--with-tunnel');
const remotePort=Number(process.env.REMOTE_ADMIN_PORT||0);
const remoteEmails=(process.env.REMOTE_ADMIN_EMAILS||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
if(withTunnel){
  if(!Number.isInteger(remotePort)||remotePort<1||remotePort>65535||remotePort===port||!remoteEmails.length||!process.env.RESEND_API_KEY){
    throw Error('请检查后台端口、授权邮箱与验证码配置。');
  }
  const active=await studioStorage(storage);
  for(const file of ['portfolio.sqlite','admin-password.txt','tunnel/connector.json']){
    const restored=await stat(path.join(file==='portfolio.sqlite'?active:storage,file)).catch(error=>{if(error.code!=='ENOENT')throw error});
    if(!restored?.isFile()||!restored.size)throw Error('请先恢复现有后台数据：'+file);
  }
}
const store=await openStudio(root,storage);
const publisher=createPublisher(store);
const {db,get,add,pref,setPref}=store;
const passFile=path.join(storage,'admin-password.txt');
try {await writeFile(passFile,randomBytes(18).toString('base64url'),{flag:'wx',mode:0o600})} catch(e){if(e.code!=='EEXIST')throw e}
const salt=randomBytes(16);
const localPassword=(await readFile(passFile,'utf8')).trim();
const pass=scryptSync(localPassword,salt,32);
const limits=new Map();
const remoteLogin=createEmailChallenges(remoteEmails);
const sessionSeconds=3*24*60*60;
db.exec('CREATE TABLE IF NOT EXISTS admin_sessions (digest TEXT PRIMARY KEY,remote INTEGER NOT NULL,email TEXT,expires INTEGER NOT NULL)');
const findSession=db.prepare('SELECT email FROM admin_sessions WHERE digest=? AND remote=? AND expires>?');
const insertSession=db.prepare('INSERT INTO admin_sessions(digest,remote,email,expires) VALUES(?,?,?,?)');
const revokeSession=db.prepare('DELETE FROM admin_sessions WHERE digest=?');
const pruneSessions=db.prepare('DELETE FROM admin_sessions WHERE expires<=?');
function sessionDigest(token,remote){
  return (remote?createHash('sha256'):createHmac('sha256',localPassword)).update(token).digest('hex');
}
pruneSessions.run(Date.now());
setInterval(()=>{const t=Date.now();pruneSessions.run(t);for(const [k,v] of limits)if(v.end<t)limits.delete(k)},300000).unref();
const fail=(code,msg)=>{throw Object.assign(new Error(msg),{status:code})};
function throttle(key,count,windowMs,message='操作较频繁，请稍后再试。'){
  const t=Date.now();let r=limits.get(key);if(!r||r.end<t){r={count:0,end:t+windowMs};limits.set(key,r)}
  if(++r.count>count)fail(429,message);
}
async function body(req,max){
  const parts=[];let size=0;for await(const c of req){size+=c.length;if(size>max)fail(413,'文件或表单超出大小限制。');parts.push(c)}return Buffer.concat(parts)
}
// A full homepage can contain 30,000 photo references plus draft publication confirmations.
const FOLIO_BODY_BYTES=4*1024*1024;
async function json(req,max=196608){try{return JSON.parse(await body(req,max))}catch(e){if(e.status)throw e;fail(400,'表单格式不正确。')}}
function str(v,max,required=false){if(typeof v!=='string'||v.length>max||(required&&!v.trim()))fail(400,'请检查必填项或文字长度。');return v.trim()}
function ids(v,kind){if(!Array.isArray(v)||v.length>3000||new Set(v).size!==v.length||v.some(id=>typeof id!=='string'||get(id)?.kind!==kind))fail(400,'引用的内容无效或重复。');return v}
function clean(kind,v,old={}){
  if(!v||typeof v!=='object')fail(400,'缺少表单内容。');
  switch(kind){
  case 'folio':{
    const f=cleanFolio({...old,...v},{str,get,fail});
    const targets=[...f.plates,...f.details].map(c=>c.target);
    if(targets.some(id=>!id||get(id)?.kind!=='theme')||new Set(targets).size!==targets.length)fail(400,'首页卡片的主题缺失或重复，请刷新后重试。');
    // Older editors swapped just the destinations. A reorder moves the entire
    // card, including its stored fallback title. Theme renames use the theme entry.
    if(old.plates&&old.details){
      const previous=new Map([...old.plates,...old.details].map(c=>[c.target,c]));
      for(const group of ['plates','details'])for(const card of f[group]){
        const prior=previous.get(card.target);
        if(prior){
          if(!old[group].includes(prior)||prior.title.trim()!==card.title)fail(409,'不能互换卡片的主题，请刷新后移动整张卡片。');
        }else if(card.title!==get(card.target).live?.title||get(card.image)?.draft?.demo!==false){
          fail(409,'请为新主题重新选择作品库配图。');
        }
      }
    }
    return f;
  }
  case 'theme':return {title:str(v.title,32,true),intro:str(v.intro,1500)};
  case 'site':return {name:str(v.name,60,true),about:str(v.about,3000),signature:str(v.signature,60,true),copyright:str(v.copyright,100,true),contact:str(v.contact,160)};
  case 'photo':{
    const taken = str(v.taken ?? old.taken ?? '',7);
    if(taken && !/^\d{4}-(0[1-9]|1[0-2])$/.test(taken)) fail(400,'拍摄年月格式应为 YYYY-MM。');
    return {...old,title:str(v.title,120,true),location:str(v.location,160),notes:str(v.notes,5000),alt:str(v.alt,300),...(taken || old.taken ? {taken} : {})};
  }
  case 'layout':return {collections:ids(v.collections,'collection')};
  case 'collection':{
    const photos=ids(v.photos,'photo'),themeId=v.themeId??old.themeId??'';
    if(themeId&&get(themeId)?.kind!=='theme')fail(400,'所属主题不存在。');
    if(v.cover&&!photos.includes(v.cover))fail(400,'封面必须属于当前子版块。');
    return {title:str(v.title,100,true),intro:str(v.intro,1500),themeId,photos,cover:v.cover||photos[0]||''};
  }
  }
  fail(400,'未知模块。');
}
const receiptPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const writingPhotos=new Map();
const originalSizes=new Map(),checkingContent=new Map();
// Originals are immutable. Stat old files lazily, compare only equal-size
// candidates and never read the full library into memory.
async function matchingOriginal(bytes){
  for(const {id} of db.prepare("SELECT id FROM entries WHERE kind='photo' AND json_extract(draft,'$.demo')=0").all()){
    const original=path.join(store.media,id,'original');
    try{
      if(!originalSizes.has(id))originalSizes.set(id,(await stat(original)).size);
      if(originalSizes.get(id)===bytes.length&&(await readFile(original)).equals(bytes)){
        const entry=get(id);
        if(entry)return entry.draft.title;
      }
    }catch(error){if(error.code!=='ENOENT')throw error}
  }
}
async function storePhoto(id,name,bytes,checkDuplicate){
  if(!checkDuplicate)return savePhoto(id,name,bytes);
  // A simultaneous request for the same image may still be rendering.
  const digest=createHash('sha256').update(bytes).digest('hex');
  while(checkingContent.has(digest))await checkingContent.get(digest).catch(()=>{});
  const pending=savePhoto(id,name,bytes,true);
  checkingContent.set(digest,pending);
  try{return await pending}finally{checkingContent.delete(digest)}
}
async function savePhoto(id,name,bytes,checkDuplicate=false){
  const pending=writingPhotos.get(id);
  if(pending)await pending;
  if(store.deletedPhoto(id))fail(409,'这次上传的作品已删除，请重新选片。');
  const previous=get(id);
  if(previous){
    if(previous.kind!=='photo'||!(await readFile(path.join(store.media,id,'original'))).equals(bytes))
      fail(409,'这次上传的文件已经改变，请重新选片。');
    return {status:200,entry:previous};
  }
  const write=(async()=>{
    if(checkDuplicate){
      const title=await matchingOriginal(bytes);
      if(title!==undefined)return {status:409,duplicate:title};
    }
    let dimensions;
    try{dimensions=await createFiles(store.media,id,bytes,get('site').live.signature)}
    catch(error){if(error.code)throw error;fail(422,'无法读取图片。请选择完整的单帧 JPG、PNG 或 WebP，最多 1.28 亿像素，短边至少 64 像素。')}
    try{add(id,'photo',{...dimensions,title:name,location:'',alt:name,notes:'',credit:'',source:'',license:'',demo:false})}
    catch(error){await rm(path.join(store.media,id),{recursive:true,force:true});throw error}
    originalSizes.set(id,bytes.length);
    return {status:201,entry:get(id)};
  })();
  writingPhotos.set(id,write);
  try{return await write}finally{writingPhotos.delete(id)}
}
const publicFiles=new Map([['/','index.html'],['/admin','admin.html'],['/admin/','admin.html'],['/app.js','app.js'],['/admin.js','admin.js'],['/shared.js','shared.js'],['/styles.css','styles.css'],['/admin.css','admin.css'],['/favicon.svg','favicon.svg']]);
publicFiles.set('/library.js','library.js');
publicFiles.set('/upload-queue.js','upload-queue.js');
publicFiles.set('/guestbook.js','guestbook.js');
publicFiles.set('/guestbook.css','guestbook.css');
publicFiles.set('/section-manager.js','section-manager.js');
publicFiles.set('/section-order.js','section-order.js');
publicFiles.set('/section-controls.js','section-controls.js');
publicFiles.set('/email-login.js','email-login.js');
for(const name of ['exhibition.js','theme-pages.js','folio-editor.js','carousel.js','exhibition.css','composition.js','media-picker.js','studio-preview.js','studio.css','dashboard-controls.js','upload-dialog.js','series-filter.js','publication-dialog.js'])publicFiles.set('/'+name,name);
for(const name of ['MaShanZheng-Regular.ttf','inscriptions.woff2','OFL.txt'])publicFiles.set('/fonts/'+name,'fonts/'+name);
publicFiles.set('/folio/credits.json','folio/credits.json');
for(const name of houseImages)publicFiles.set('/folio/'+name+'.jpg','folio/'+name+'.jpg');
const types={html:'text/html; charset=utf-8',js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml'};
Object.assign(types,{jpg:'image/jpeg',woff2:'font/woff2',ttf:'font/ttf',txt:'text/plain; charset=utf-8',json:'text/plain; charset=utf-8'});
// A studio preview may contain photos the public site has never shown.
// Check the actual site, including when the first deployment used a v1 catalog.
const publicSite='https://lsxbio.com';
let publicIds,publicIdsUntil=0;
function publishedIds(){
  if(Date.now()>=publicIdsUntil){
    publicIdsUntil=Date.now()+30000;
    publicIds=fetch(publicSite+'/data/catalog.json',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(4500)})
      .then(async response=>{
        if(!response.ok)throw Error();
        const catalog=await response.json();
        return new Set(catalog.photos.map(p=>p.id));
      }).catch(()=>{publicIdsUntil=Date.now()+5000;return null});
  }
  return publicIds;
}
const route=async(req,res,remote=false)=>{
 const url=new URL(req.url,origin),p=url.pathname,m=req.method;
 const send=(code,data,ctype='application/json; charset=utf-8',extra={})=>{res.writeHead(code,{'Content-Type':ctype,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",...extra});res.end(m==='HEAD'?undefined:ctype.startsWith('application/json')?JSON.stringify(data):data)};
 try{
  const read=m==='GET'||m==='HEAD';
  if(remote){
    if(req.headers.host!==remoteHost)fail(403,'后台域名无效。');
    if(req.headers['x-forwarded-proto']!=='https'){
      if(read&&req.headers['x-forwarded-proto']==='http')return send(308,'','text/plain',{Location:'https://'+remoteHost+'/admin'});
      fail(403,'请通过 HTTPS 访问后台。');
    }
  }else if(!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host))fail(403,'此服务仅支持本机地址。');
  const guest=remote&&(p==='/api/public/comments'||p==='/api/public/report');
  if(guest){
    if(req.headers.origin!==publicSite)fail(403,'请求来源无效。');
    res.setHeader('X-LSX-Guestbook','1');
    if(m!=='POST'&&(m!=='GET'||p!=='/api/public/comments'))fail(405,'请求方式不支持。');
    if(m==='POST'&&!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))fail(415,'请提交留言内容。');
  }else if(!read&&req.headers.origin!==(remote?'https://'+remoteHost:'http://'+req.headers.host))fail(403,'请求来源无效。');
  const cookieName=remote?'__Host-lsx_remote':'lsx_session';
  const cookie=(value,seconds)=>cookieName+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+seconds+(remote?'; Secure':'');
  const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  const digest=typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)?sessionDigest(token,remote):null;
  const session=digest&&findSession.get(digest,Number(remote),Date.now());
  const auth=Boolean(session&&(!remote||remoteEmails.includes(session.email)));
  function signIn(email){
    const t=randomBytes(32).toString('hex');
    if(digest)revokeSession.run(digest);
    insertSession.run(sessionDigest(t,remote),Number(remote),email,Date.now()+sessionSeconds*1000);
    return send(200,{ok:true},undefined,{'Set-Cookie':cookie(t,sessionSeconds)});
  }
  const clientIp=req.headers['cf-connecting-ip'];
  const loginLimitKey=remote&&typeof clientIp==='string'&&isIP(clientIp)?'remote:'+clientIp:remote?'remote':'local';
  if(p==='/api/login'&&m==='POST'){
    throttle('login:'+loginLimitKey,25,60000);
    const v=await json(req,2048);
    if(remote){
      throttle('remote-code-request',120,60000);
      const email=typeof v?.email==='string'?v.email.trim().toLowerCase():'';
      if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'请输入有效的邮箱地址。');
      throttle('code-to:'+email,1,60000,'请在上次发送 60 秒后再试。');
      return send(200,await remoteLogin.request(email));
    }
    if(typeof v?.password!=='string'||v.password.length>300||!timingSafeEqual(pass,scryptSync(v.password,salt,32)))fail(401,'口令不正确。');
    return signIn(null);
  }
  if(remote&&p==='/api/login/verify'&&m==='POST'){
    throttle('verify:'+loginLimitKey,30,60000);
    const v=await json(req,2048);
    return signIn(remoteLogin.verify(v?.email,v?.challenge,v?.code));
  }
  if(p==='/api/logout'&&m==='POST'){
    if(digest)revokeSession.run(digest);
    return send(200,{ok:true},undefined,{'Set-Cookie':cookie('',0)});
  }
  if(remote&&read&&p==='/')return send(302,'','text/plain',{Location:'/admin'});
  if(remote&&read&&p==='/preview'&&!auth)return send(302,'','text/plain',{Location:'/admin'});
  const file=remote&&p==='/preview'?'index.html':publicFiles.get(p);
  if(read&&file&&(!remote||auth||file==='admin.html'||file==='favicon.svg'||/\.(?:js|css)$/.test(file))){
    return send(200,await readFile(path.join(root,'public',file)),types[file.split('.').pop()]);
  }
  if(remote&&!auth&&!guest)fail(401,'请使用邮箱验证码登录。');
  if(m==='GET'&&p==='/api/catalog')return send(200,store.catalog());
  const media=p.match(/^\/media\/([\w-]+)\/(thumb|cover|full)$/);
  if(media&&(m==='GET'||m==='HEAD')){
    const entry=get(media[1]);if(entry?.kind!=='photo'||(!entry.live&&!auth))fail(404,'作品未公开。');
    const file=path.join(store.media,entry.id,media[2]+'.jpg'),info=await stat(file);
    const etag='"'+entry.id+'-'+media[2]+'-'+info.size+'-'+info.mtimeMs+'"';
    const headers={'Cache-Control':'private, no-cache',ETag:etag};
    if(req.headers['if-none-match']===etag)return send(304,undefined,'image/jpeg',headers);
    return send(200,m==='HEAD'?undefined:await readFile(file),'image/jpeg',{...headers,'Content-Length':info.size});
  }
  const message=p.match(/^\/api\/photos\/([\w-]+)\/comments$/);
  const visitor=remote&&typeof clientIp==='string'&&isIP(clientIp)?clientIp:req.socket.remoteAddress;
  if(message||p==='/api/comments'||(guest&&p==='/api/public/comments')){
    // messages.photo already references entries.id. The existing site record
    // owns homepage notes, independent of the rotating cover and its photos.
    const scope=message?.[1]??url.searchParams.get('photo');
    const photo=scope??'site';
    const visible=guest?await publishedIds():null;
    if(guest&&!visible)fail(503,'暂时无法核对公开作品。');
    if(visible&&scope!==null&&!visible.has(photo))fail(404,'作品未公开。');
    if(scope!==null){
      const target=get(photo);
      if(target?.kind!=='photo'||!target.live)fail(404,'作品未公开。');
    }
    const enabled=pref('discussion',true)&&(scope===null||pref('discussion:'+photo,true));
    if(m==='GET'){
      const messages=scope===null
        ?db.prepare(`SELECT m.id,m.name,m.body,m.photo FROM messages m JOIN entries e ON e.id=m.photo
           WHERE m.status='approved' AND (e.id='site' OR (e.kind='photo' AND e.live IS NOT NULL))
           ORDER BY m.created DESC,m.id DESC LIMIT 100`).all()
        :db.prepare("SELECT id,name,body FROM messages WHERE photo=? AND status='approved' ORDER BY created DESC,id DESC LIMIT 100").all(photo);
      const feed=visible&&scope===null?messages.filter(row=>row.photo==='site'||visible.has(row.photo)):messages;
      return send(200,message?messages:{enabled,messages:feed});
    }
    if(m==='POST'){
      if(!enabled)fail(403,'暂时不接受新留言。');
      throttle('comment:'+visitor,5,60000);
      if(guest)throttle('public-comments',120,60000);
      const v=await json(req,4096),name=str(v?.name??'',24)||'访客',text=str(v?.body,160,true);
      if(db.prepare('SELECT 1 FROM messages WHERE photo=? AND body=? AND created>?').get(photo,text,Date.now()-300000))fail(409,'这条留言已提交。');
      db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?)').run(randomUUID(),photo,name,text,'pending',Date.now());return send(201,{ok:true});
    }}
  if(m==='POST'&&(p==='/api/report'||(guest&&p==='/api/public/report'))){
    throttle('report:'+visitor,10,60000);
    if(guest)throttle('public-reports',120,60000);
    const v=await json(req,4096),id=str(v?.id,80,true);
    if(guest){
      const message=db.prepare("SELECT photo FROM messages WHERE id=? AND status='approved'").get(id);
      if(!message||(message.photo!=='site'&&!(await publishedIds())?.has(message.photo)))return send(200,{ok:true});
    }
    db.prepare("UPDATE messages SET status='reported' WHERE id=? AND status='approved'").run(id);
    return send(200,{ok:true});
  }
  if(!p.startsWith('/api/admin'))fail(404,'页面不存在。');
  if(!auth)fail(401,'请使用本机管理口令登录。');
  if(p==='/api/admin/publication/preview'&&m==='GET'){
    return send(200,publisher.preview(url.searchParams.get('selectionVersion'),url.searchParams.get('catalogVersion')));
  }
  if(p==='/api/admin/publication'&&m==='GET'){
    if(url.searchParams.get('status')==='only')return send(200,publisher.status());
    return send(200,await publisher.inspect());
  }
  if(p==='/api/admin/publication'&&m==='POST'){
    const {mode,selectionVersion,catalogVersion,verificationRelease}=await json(req);
    if(!['publish','verify'].includes(mode))fail(400,'发布操作无效。');
    return send(202,publisher.start(mode,selectionVersion,catalogVersion,verificationRelease));
  }
  if(m==='GET'&&p==='/api/admin/preview'){
    const entry=get(url.searchParams.get('id')||'');
    if(!entry || !['photo','collection','folio','theme'].includes(entry.kind)) fail(404,'预览内容不存在。');
    return send(200,store.catalog(entry));
  }
  if(m==='GET'&&p==='/api/admin/messages'){
    const status=url.searchParams.get('status')||'all';
    if(!['all','pending','reported','approved','rejected'].includes(status))fail(400,'审核状态无效。');
    const requestedPage=Number(url.searchParams.get('page')||1);
    if(!Number.isSafeInteger(requestedPage)||requestedPage<1)fail(400,'页码无效。');
    return send(200,store.messagePage(status,requestedPage));
  }
  if(m==='GET'&&p==='/api/admin'){
    const rows=store.rows().filter(r=>r.kind!=='ads');
    const entries=publisher.withPhotoStatus(rows,publisher.queuedPhotos(rows));
    return send(200,{entries,publishing:publisher.status().busy,discussion:pref('discussion',true),closed:entries.filter(r=>r.kind==='photo'&&!pref('discussion:'+r.id,true)).map(r=>r.id),messages:url.searchParams.get('messages')==='none'?[]:db.prepare('SELECT * FROM messages ORDER BY created DESC LIMIT 500').all()});
  }
  if(m==='GET'&&p==='/api/admin/upload'){
    const id=url.searchParams.get('id');
    if(!receiptPattern.test(id))fail(400,'上传编号无效，请重新选片。');
    const row=get(id);
    if(row?.kind==='photo')return send(200,{entry:publisher.withPhotoStatus([row])[0]});
    if(store.deletedPhoto(id))fail(409,'这次上传的作品已删除，请重新选片。');
    return send(200,{saving:writingPhotos.has(id)});
  }
  if(m==='POST'&&p==='/api/admin/upload'){
    const name=str(url.searchParams.get('title')||'未命名作品',120,true);
    const id=req.headers['x-upload-id']??randomUUID();
    if(!receiptPattern.test(id))fail(400,'上传编号无效，请重新选片。');
    if(Number(req.headers['content-length'])>MAX_BYTES)fail(413,'每张照片最多 36 MiB。');
    const {status,entry,duplicate}=await storePhoto(id,name,await body(req,MAX_BYTES),req.headers['x-check-duplicate']==='1');
    if(duplicate!==undefined)return send(409,{code:'duplicate',error:'作品库已有相同原件「'+duplicate+'」。'});
    return send(status,{id,entry:status===201?entry:publisher.withPhotoStatus([entry])[0]});
  }
  if(m==='POST'&&p==='/api/admin/upload-placement'){
    const v=await json(req,524288);
    const moduleId=typeof v.destination==='string'&&v.destination.startsWith('module:')?v.destination.slice(7):null;
    db.exec('BEGIN IMMEDIATE');
    try{
    const entry=get(moduleId===null?str(v.destination,100,true):'folio');
    if(!entry||(moduleId===null&&entry.kind!=='collection'))fail(404,'所选子版块已不存在。');
    const value=entry.draft,target=moduleId===null?value:value.modules?.find(item=>item.id===moduleId);
    if(!target)fail(404,'所选首页模块已不存在。');
    let additions=v.photos,order=v.photos;
    if(v.batch!==undefined){
      if(typeof v.batch!=='string'||!receiptPattern.test(v.batch)||!Array.isArray(v.order)||v.order.length>3000||
        v.order.some(id=>typeof id!=='string'||!receiptPattern.test(id))||!Array.isArray(v.photos))
        fail(400,'上传清单无效，请重新选片。');
      const batchOrder=new Set(v.order);
      if(batchOrder.size!==v.order.length||v.photos.length>v.order.length||v.photos.some(id=>!batchOrder.has(id)))
        fail(400,'上传顺序无效，请重新选片。');
      // A lost response must not undo an editor's later removal, move or hide.
      const received=db.prepare('SELECT 1 FROM upload_placements WHERE photo=? AND batch=? AND destination=?');
      additions=v.photos.filter(id=>!store.deletedPhoto(id)&&!received.get(id,v.batch,v.destination));
      const allowed=new Set([...target.photos,...additions]);
      order=v.order.filter(id=>allowed.has(id));
    }
    const requested=ids(additions,'photo');
    // A batch may span several editors' changes. Keep other sections intact
    // and commit the remaining selections in their original relative order.
    const conflicts=moduleId===null&&v.batch!==undefined?sectionConflicts(store,entry.id,requested):new Map();
    const photoIds=requested.filter(id=>!conflicts.has(id));
    if(conflicts.size)order=order.filter(id=>!conflicts.has(id));
    const photos=mergeUploadOrder(target.photos,order);
    if(moduleId===null){
      if(v.batch===undefined)validateSectionAdditions(store,entry.id,photoIds);
      recordSelection(store,entry,photoIds);
    }
    if(photos.length!==target.photos.length){
      target.photos=photos;
      const draft=clean(entry.kind,value);
      db.prepare('UPDATE entries SET draft=?,rev=rev+1 WHERE id=?').run(JSON.stringify(draft),entry.id);
    }
    if(v.batch!==undefined){
      const remember=db.prepare('INSERT OR REPLACE INTO upload_placements(photo,batch,destination) VALUES(?,?,?)');
      // A lost reply must not turn a skipped conflict into a new selection.
      for(const id of requested)remember.run(id,v.batch,v.destination);
    }
    const pendingPreview=moduleId===null&&Boolean(entry.live)&&get('layout').live.collections.includes(entry.id);
    db.exec('COMMIT');
    return send(200,{previousRev:entry.rev,entry:get(entry.id),pendingPreview,order,conflicts:Object.fromEntries(conflicts),
      queuedPhotos:moduleId===null?publisher.queuedPhotos():undefined});
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  if(m==='POST'&&p==='/api/admin/themes'){
    const v=await json(req),id=v.creationId;
    if(typeof id!=='string'||!receiptPattern.test(id))fail(400,'新建编号无效。');
    const existing=get(id);
    if(existing?.kind==='theme')return send(200,{id});
    if(existing)fail(409,'编号已被使用。');
    add(id,'theme',clean('theme',v),true);return send(201,{id});
  }
  if(m==='POST'&&p==='/api/admin/collections'){
    const v=await json(req),id=v?.creationId??randomUUID();
    if(typeof id!=='string'||!receiptPattern.test(id))fail(400,'新建编号无效。');
    const existing=get(id);
    if(existing?.kind==='collection')return send(200,{id});
    if(existing)fail(409,'新建编号已被使用。');
    const section=clean('collection',v);validateSectionAdditions(store,id,section.photos);
    add(id,'collection',section);return send(201,{id});
  }
  if(m==='POST'&&p==='/api/admin/discussion'){const v=await json(req);if(v.id&&get(v.id)?.kind!=='photo')fail(400,'作品不存在。');setPref(v.id?'discussion:'+v.id:'discussion',v.enabled===true);return send(200,{ok:true})}
  if(m==='POST'&&p==='/api/admin/moderate'){
    const {id,status,expectedStatus}=await json(req);
    if(!['approved','rejected'].includes(status))fail(400,'审核状态无效。');
    if(!['pending','approved','reported','rejected'].includes(expectedStatus)||expectedStatus===status)
      fail(409,'请刷新留言列表后重新审核。');
    const result=db.prepare('UPDATE messages SET status=? WHERE id=? AND status=?').run(status,str(id,80),expectedStatus);
    if(!result.changes)fail(409,'这条留言的状态已变化，请核对后重新审核。');
    return send(200,{ok:true});
  }
  const sectionToDelete=p.match(/^\/api\/admin\/collections\/([\w-]+)$/);
  if(m==='DELETE'&&sectionToDelete){
    const {rev}=await json(req);
    if(publisher.status().busy)fail(409,'主站正在发布，请在发布结束后删除子版块。');
    store.deleteSection(sectionToDelete[1],rev);
    return send(200,{ok:true});
  }
  const edit=p.match(/^\/api\/admin\/entries\/([\w-]+)$/);
  if(m==='DELETE'&&edit){
    const {rev}=await json(req);
    if(publisher.status().busy)fail(409,'主站正在发布，请在发布结束后删除照片。');
    await store.deletePhoto(edit[1],rev);
    originalSizes.delete(edit[1]);
    return send(200,{ok:true});
  }
  if(m==='POST'&&edit){const v=await json(req,edit[1]==='folio'?FOLIO_BODY_BYTES:undefined),r=get(edit[1]);if(!r || r.kind==='ads')fail(404,'内容不存在。');if(v.rev!==r.rev)fail(409,'内容已在其他窗口更新，请刷新后重试。');
    if(v.action==='arrange'){
      if(r.kind!=='layout'||!['draft','publish'].includes(v.stage)||typeof v.themeId!=='string'||(v.themeId&&get(v.themeId)?.kind!=='theme'))fail(400,'请选择要调整的主题。');
      const children=db.prepare("SELECT id,draft,live FROM entries WHERE kind='collection' ORDER BY rowid").all()
        .map(row=>({id:row.id,draft:JSON.parse(row.draft),live:JSON.parse(row.live)}))
        .filter(c=>(c.draft.themeId||'')===v.themeId);
      if(!children.length)fail(409,'主题下的子版块已变更，请刷新。');
      const draft=arrangeSections(r.draft,v.value,children);
      const moving=children.find(c=>c.live&&(c.live.themeId||'')!==v.themeId);
      if(v.stage==='publish'&&moving)fail(409,'请先将「'+moving.draft.title+'」的主题变更提交到预览。');
      const live=v.stage==='publish'?arrangeSections(r.live,v.value,children):r.live;
      const result=db.prepare("UPDATE entries SET draft=?,live=?,rev=rev+1 WHERE id='layout' AND rev=?")
        .run(JSON.stringify(draft),JSON.stringify(live),r.rev);
      if(result.changes!==1)fail(409,'排列已在其他窗口更新，请刷新后重试。');
      return send(200,{ok:true,entries:[get('layout')],queuedPhotos:publisher.queuedPhotos()});
    }
    // Inline renaming must not submit the section's other edits or pending photos.
    if(v.action==='rename'){
      if(!['theme','collection'].includes(r.kind)||!['draft','publish'].includes(v.stage))fail(400,'请选择主题或子版块和保存方式。');
      const title=str(v.title,r.kind==='theme'?32:100,true);
      const submit=v.stage==='publish';
      if(submit&&!r.live)fail(409,'请先在「主题与子版块」提交此子版块到预览。');
      if(submit&&r.kind==='collection'&&r.draft.themeId!==r.live.themeId)fail(409,'所属主题有未提交的修改，请在「主题与子版块」核对后提交。');
      const result=db.prepare('UPDATE entries SET draft=?,live=?,rev=rev+1 WHERE id=? AND rev=?')
        .run(JSON.stringify({...r.draft,title}),r.live?JSON.stringify(submit?{...r.live,title}:r.live):null,r.id,r.rev);
      if(result.changes!==1)fail(409,'名称已在其他窗口更新，请刷新后重试。');
      return send(200,{ok:true,entries:[get(r.id)]});
    }
    if(!['draft','publish','hide'].includes(v.action))fail(400,'操作无效。');if(v.action==='hide'&&!['collection','photo'].includes(r.kind))fail(400,'此模块不支持下架。');
    const draft=clean(r.kind,v.value,r.draft);
    const live=v.action==='draft'?r.live:v.action==='publish'?draft:null;
    const updatedIds=[r.id];
    db.exec('BEGIN IMMEDIATE');
    try{
      if(r.kind==='collection'){
        const existing=new Set(r.draft.photos),added=draft.photos.filter(id=>!existing.has(id));
        validateSectionAdditions(store,r.id,added);
        if(v.action==='draft')recordSelection(store,r,added);
        const keep=new Set(v.action==='draft'?draft.photos:[]);
        const clear=db.prepare('DELETE FROM section_selection WHERE section=? AND photo=?');
        for(const row of db.prepare('SELECT photo FROM section_selection WHERE section=?').all(r.id))if(!keep.has(row.photo))clear.run(r.id,row.photo);
      }
      if(r.kind==='photo'&&v.action==='hide')db.prepare('DELETE FROM section_selection WHERE photo=?').run(r.id);
      if(['folio','collection'].includes(r.kind)&&v.action==='publish'){
        const pending=(r.kind==='collection'?draft.photos:newPhotoRefs(draft,r.live)).map(get).filter(p=>p?.kind==='photo'&&!p.live);
        const confirmations=v.publishPhotos??[];
        const confirmed=new Map(Array.isArray(confirmations)?confirmations.map(c=>[c?.id,c?.rev]):[]);
        if(!Array.isArray(confirmations)||pending.length!==confirmations.length||pending.some(p=>confirmed.get(p.id)!==p.rev))fail(409,'待发布照片有变化，请核对选片后重新发布。');
        const publish=db.prepare('UPDATE entries SET live=draft,rev=rev+1 WHERE id=? AND live IS NULL');
        for(const photo of pending){publish.run(photo.id);updatedIds.push(photo.id)}
      }
      db.prepare('UPDATE entries SET draft=?,live=?,rev=rev+1 WHERE id=?').run(JSON.stringify(draft),live?JSON.stringify(live):null,r.id);
      if(r.kind==='collection'&&v.action==='publish'&&!r.live){
        const layout=get('layout');updatedIds.push(layout.id);
        db.prepare('UPDATE entries SET draft=?,live=?,rev=rev+1 WHERE id=?')
          .run(JSON.stringify(includeSection(layout.draft,r.id)),JSON.stringify(includeSection(layout.live,r.id)),layout.id);
      }
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e}
    const queuedPhotos=['collection','layout'].includes(r.kind)?publisher.queuedPhotos():undefined;
    return send(200,{ok:true,entries:publisher.withPhotoStatus(updatedIds.map(get),queuedPhotos),queuedPhotos});
  }
  fail(404,'接口不存在。');
 }catch(e){if(req.aborted||res.destroyed)return;if(!e.status)console.error(e);if(!res.headersSent)send(e.status||500,{error:e.status?e.message:'服务暂时不可用。'})}
};
const localServer=http.createServer(route).listen(port,'127.0.0.1',()=>console.log('Portfolio: '+origin+'\nAdmin: '+origin+'/admin\nPassword file: '+passFile));
if(remotePort&&remoteEmails.length&&process.env.RESEND_API_KEY){
  const remoteServer=http.createServer((req,res)=>route(req,res,true)).listen(remotePort,'127.0.0.1',()=>console.log('Remote admin origin: 127.0.0.1:'+remotePort));
  if(withTunnel){
    await Promise.all([once(localServer,'listening'),once(remoteServer,'listening')]);
    const tunnel=await startAdminTunnel();
    let stopping=false;
    function stop(){
      if(stopping)return;
      stopping=true;
      remoteServer.close();
      localServer.close();
      if(tunnel.pid&&tunnel.exitCode===null&&tunnel.signalCode===null)tunnel.kill();
    }
    process.once('SIGTERM',stop);
    process.once('SIGINT',stop);
    tunnel.once('error',error=>console.error('隧道启动失败：'+error.message));
    tunnel.once('close',()=>{
      if(!stopping){console.error('隧道已退出，停止后台以便服务管理器重新启动。');process.exitCode=1}
      stop();
    });
  }
}
