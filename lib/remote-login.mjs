import {createHmac,randomBytes,randomInt,timingSafeEqual} from 'node:crypto';

export const remoteHost='admin.lsxbio.com';
const lifetime=10*60*1000;
const cooldown=60*1000;
const maxAttempts=5;

function reject(status,message){throw Object.assign(new Error(message),{status})}
function normalize(value){return typeof value==='string'?value.trim().toLowerCase():''}

export async function sendLoginCode(email,code){
  const unavailable=()=>reject(503,'验证码暂时发不出去，请稍后重试。');
  if(!process.env.RESEND_API_KEY)unavailable();
  let response;
  try{
    response=await fetch('https://api.resend.com/emails',{
      method:'POST',
      headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({from:'LSXBIO 摄影工作室 <login@mail.lsxbio.com>',to:[email],
        subject:'摄影工作室登录验证码',text:'你的登录验证码是 '+code+'，10 分钟内有效。请在 https://'+remoteHost+' 输入。如果你没有尝试登录，可以忽略这封邮件。'}),
      signal:AbortSignal.timeout(12000)
    });
  }catch{unavailable()}
  if(!response.ok)unavailable();
}

export function createEmailChallenges(emails,{send=sendLoginCode,now=Date.now}={}){
  const allowed=new Set(emails.map(normalize).filter(Boolean));
  const entries=new Map();
  const secret=randomBytes(32);
  const digest=(id,code)=>createHmac('sha256',secret).update(id+':'+code).digest();
  return {
    async request(value){
      const email=normalize(value);
      if(!allowed.has(email))reject(401,'邮箱或管理口令不正确。');
      const start=now(),previous=entries.get(email);
      if(previous&&start-previous.start<cooldown)reject(429,'请在上次发送 60 秒后再试。');
      const id=randomBytes(24).toString('hex');
      const code=String(randomInt(1_000_000)).padStart(6,'0');
      const entry={id,start,hash:digest(id,code),attempts:0,ready:false};
      entries.set(email,entry);
      try{await send(email,code)}catch(error){
        if(entries.get(email)===entry)entries.delete(email);
        throw error;
      }
      entry.ready=true;
      return {challenge:id};
    },
    verify(value,id,code){
      const email=normalize(value),entry=entries.get(email);
      const invalid=()=>reject(401,'验证码无效或已过期，请检查后重试。');
      if(!entry||!entry.ready||entry.id!==id)invalid();
      if(now()-entry.start>=lifetime){entry.ready=false;invalid()}
      if(typeof code!=='string'||!/^\d{6}$/.test(code)||!timingSafeEqual(entry.hash,digest(id,code))){
        if(++entry.attempts>=maxAttempts)entry.ready=false;
        invalid();
      }
      entry.ready=false;
      return email;
    }
  };
}
