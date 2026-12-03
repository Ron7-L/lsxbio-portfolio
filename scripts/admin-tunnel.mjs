import {fileURLToPath} from 'node:url';
import {startAdminTunnel} from '../lib/admin-tunnel.mjs';

try{process.loadEnvFile(fileURLToPath(new URL('../.env',import.meta.url)))}catch(error){if(error.code!=='ENOENT')throw error}
const tunnel=await startAdminTunnel();
tunnel.on('error',()=>{console.error('无法启动 cloudflared，请确认已安装。');process.exitCode=1});
tunnel.on('exit',code=>{process.exitCode=code??1});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>tunnel.kill());
