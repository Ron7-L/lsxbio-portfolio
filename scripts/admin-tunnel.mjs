import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,writeFile,access} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {remoteHost} from '../lib/remote-login.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
try{process.loadEnvFile(path.join(root,'.env'))}catch(error){if(error.code!=='ENOENT')throw error}
const port=Number(process.env.REMOTE_ADMIN_PORT);
if(!Number.isInteger(port)||port<1||port>65535||port===Number(process.env.PORT||8787)){
  throw Error('请为 REMOTE_ADMIN_PORT 配置独立的后台端口。');
}
const directory=path.join(process.env.PORTFOLIO_DATA||path.join(root,'.local'),'tunnel');
const credentials=path.join(directory,'connector.json');
const {TunnelID:id,AccountTag:account}=JSON.parse(await readFile(credentials,'utf8'));
const project=JSON.parse(await readFile(path.join(root,'cloudflare','wrangler.json'),'utf8'));
if(account!==project.account_id||!/^[\da-f-]{36}$/i.test(id))throw Error('隧道凭据与摄影站账号不匹配。');
const config=path.join(directory,'ingress.yml');
await writeFile(config,[
  'tunnel: '+id,
  'credentials-file: '+JSON.stringify(credentials),
  'ingress:',
  '  - hostname: '+remoteHost,
  '    service: http://127.0.0.1:'+port,
  '    originRequest:',
  '      httpHostHeader: '+remoteHost,
  '  - service: http_status:404',''
].join('\n'),{mode:0o600});
let executable='cloudflared';
if(process.platform==='win32'){
  const installed=path.join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','cloudflared','cloudflared.exe');
  try{await access(installed);executable=installed}catch{}
}
const tunnel=spawn(executable,['tunnel','--config',config,'run',id],{stdio:'inherit',windowsHide:true});
tunnel.on('error',()=>{console.error('无法启动 cloudflared，请确认已安装。');process.exitCode=1});
tunnel.on('exit',code=>{process.exitCode=code??1});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>tunnel.kill());
