export function fileProblem(file){
  if(!file.size)return '文件为空';
  if(file.size>36*1024*1024)return '超过 36 MiB';
  if(file.type&&!['image/jpeg','image/png','image/webp','application/octet-stream'].includes(file.type)&&!(/\.(jpe?g|png|webp)$/i).test(file.name))return '请选择 JPG、PNG 或 WebP';
  return '';
}

// Only read equal-size candidates. Cache digests, never the original buffers.
const hashes=new WeakMap();
async function fingerprint(file){
  if(!hashes.has(file)){
    const bytes=await file.arrayBuffer();
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    hashes.set(file,new Uint8Array(digest).join('.'));
  }
  return hashes.get(file);
}

export async function checkFiles(files,existing=[]){
  const sizes=new Map(),accepted=[],duplicates=[];
  function add(file){
    if(!sizes.has(file.size))sizes.set(file.size,[]);
    sizes.get(file.size).push(file);
  }
  for(const file of existing)if(!fileProblem(file))add(file);
  for(const file of files){
    let problem=fileProblem(file),duplicate=false;
    if(!problem){
      try{
        for(const other of sizes.get(file.size)||[]){
          if(file===other||await fingerprint(file)===await fingerprint(other)){duplicate=true;break}
        }
      }catch{problem='无法读取，请重新选择'}
    }
    if(duplicate){duplicates.push(file);continue}
    if(!problem)add(file);
    accepted.push({file,problem,key:crypto.randomUUID()});
  }
  return {accepted,duplicates};
}

export async function uploadReceipt(key,signal){
  const timeout=AbortSignal.timeout(3500);
  const response=await fetch('/api/admin/upload?id='+encodeURIComponent(key),{
    signal:signal&&AbortSignal.any?AbortSignal.any([signal,timeout]):timeout,cache:'no-store'
  });
  const result=await response.json();
  // Only the receipt endpoint uses 409 for a tombstone. A POST may instead
  // return 409 for a duplicate original and must still offer "另存一份".
  if(!response.ok)throw Object.assign(Error(result.error||'无法核对入库状态'),{status:response.status,deleted:response.status===409});
  if(result.saving)throw Error('仍在生成展示图，稍后重试');
  if(!result.entry&&result.saving!==false)throw Error('未收到有效的入库状态');
  if(result.entry&&result.entry.id!==key)throw Error('上传编号不匹配');
  return result.entry;
}

export function markDeleted(item){
  Object.assign(item,{deleted:true,uncertain:false,skipped:true,queued:false,offPreview:false,
    owner:'',home:'',placed:null,problem:'',duplicate:''});
}

// A file has exactly one transfer state. Membership is checked separately:
// an upload can be saved without ever being assigned to a section.
export function transferState(item){
  if(item.deleted)return 'deleted';
  if(item.photo)return 'saved';
  if(item.notFound)return 'notFound';
  if(item.uncertain)return 'unconfirmed';
  return item.problem?'rejected':'waiting';
}

export function uploadSummary(items){
  const groups={saved:[],deleted:[],unconfirmed:[],rejected:[],waiting:[],notFound:[]};
  for(const item of items)groups[transferState(item)].push(item);
  const {saved,deleted,unconfirmed,rejected,waiting}=groups;
  return {saved,deleted:deleted.length,unconfirmed,rejected,waiting,notFound:groups.notFound,remaining:unconfirmed.length+rejected.length+waiting.length};
}

// Transfer and placement have independent receipts. A read can settle the
// former without granting permission to perform the latter.
export function batchState(items,{target,paused,cancelled,choosingAgain,verifyError,placementError}){
  const summary=uploadSummary(items);
  const eligible=target&&!cancelled&&!choosingAgain?summary.saved.filter(item=>!item.skipped&&(!item.placed||item.placed===target.id)):[];
  const pending=eligible.filter(item=>!item.placed);
  const verified=!verifyError&&!summary.unconfirmed.length&&!summary.notFound.length;
  const complete=verified&&!summary.remaining&&!pending.length&&!paused&&!cancelled&&!choosingAgain&&!placementError;
  return {...summary,eligible,pending,verified,complete};
}

// Never submit bytes from a read-only action. An unavailable receipt stays
// unconfirmed. An explicit retry may reuse its key only after a negative read.
export async function resolveReceipt(item,signal,{lookup=uploadReceipt,retry=false,cancelled=false}={}){
  if(transferState(item)!=='unconfirmed'&&!(cancelled&&transferState(item)==='notFound'))return;
  try{
    const photo=await lookup(item.key,signal);
    if(photo&&photo.id!==item.key)throw Error('上传编号不匹配');
    // A read can overtake the original upload. Only the retry path may
    // turn a negative lookup into a writable item, using the same key.
    if(!photo&&cancelled){
      // Allow a delayed POST to catch up. Two negative reads end the prompt,
      // but a later positive receipt still wins and never triggers a resend.
      if(item.emptyReceipt){item.notFound=true;item.uncertain=false}
      item.emptyReceipt=true;
      return;
    }
    if(!photo&&!retry)return;
    item.notFound=item.emptyReceipt=false;
    item.photo=photo;
    item.uncertain=false;
  }catch(error){
    item.emptyReceipt=false;
    if(!error.deleted)throw error;
    markDeleted(item);
  }
}

export async function uploadPhoto(file,key=crypto.randomUUID(),progress,signal,allowCopy=false){
  const title=file.name.replace(/\.[^.]+$/,'').slice(0,120).replace(/[\uD800-\uDBFF]$/,'').trim()||'新作品';
  const issue=fileProblem(file);
  if(issue)throw Error(issue);
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const req=new XMLHttpRequest();
    req.open('POST','/api/admin/upload?title='+encodeURIComponent(title));
    req.setRequestHeader('X-Upload-Id',key);
    if(!allowCopy)req.setRequestHeader('X-Check-Duplicate','1');
    req.responseType='json';
    req.timeout=600000;
    // Let an imminent receipt win, but never block the dialog on a lost reply.
    let processing=false,timer;
    const abort=()=>{
      if(!processing)return req.abort();
      clearTimeout(timer);
      timer=setTimeout(()=>req.abort(),1500);
    };
    const sent=()=>{
      if(processing)return;
      processing=true;
      timer=setTimeout(()=>req.abort(),90000);
    };
    signal?.addEventListener('abort',abort,{once:true});
    req.onloadend=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort)};
    req.upload.onprogress=ev=>{
      if(ev.loaded>=file.size)sent();
      progress?.(Math.min(ev.loaded,file.size));
    };
    req.upload.onload=()=>{sent();progress?.(file.size)};
    const interrupted=error=>reject(Object.assign(error,{uncertain:processing}));
    req.onabort=()=>interrupted(signal?.aborted?new DOMException('上传中断','AbortError'):Error('等待超时，请重试。'));
    req.onerror=()=>interrupted(Error('连接中断，请重试。'));
    req.ontimeout=()=>interrupted(Error('等待超时，请重试。'));
    req.onload=()=>{
      if(req.status>=200&&req.status<300&&req.response?.entry?.id===key)return resolve(req.response.entry);
      reject(Object.assign(Error(req.response?.error||'未收到上传确认，请重试。'),{status:req.status,code:req.response?.code,
        uncertain:processing&&(req.status>=500||req.status<400)}));
    };
    req.send(file);
  });
}

export async function transfer(items,{signal,progress,saved,failed,send=uploadPhoto,lookup=uploadReceipt}){
  const queue=items.filter(item=>['waiting','unconfirmed'].includes(transferState(item)));
  const total=queue.reduce((n,item)=>n+item.file.size,0);
  let bytes=0;
  for(const [index,item] of queue.entries()){
    if(signal.aborted)break;
    const report=loaded=>progress(item,{index,count:queue.length,loaded,bytes:bytes+loaded,total});
    report(0);
    try{
      if(item.uncertain)await resolveReceipt(item,signal,{lookup,retry:true});
      if(transferState(item)==='waiting'){
        signal.throwIfAborted();
        item.photo=await send(item.file,item.key,report,signal,item.allowCopy);
      }
    }catch(error){
      if(error.uncertain)item.uncertain=true;
      if(signal.aborted&&error.name==='AbortError')break;
      if(error.code==='duplicate'){
        item.duplicate=error.message;
        item.problem='作品库已有';
      }else if(!item.uncertain&&[400,409,413,415,422].includes(error.status)){
        item.uncertain=false;
        item.problem=error.status===422?'图片无效':error.status===413?'文件过大':'请重新选片';
      }
      failed(item,error);
      if(item.uncertain||!error.status||[401,403,429].includes(error.status))break;
    }
    if(transferState(item)==='saved')saved(item);
    bytes+=item.file.size;
  }
}
