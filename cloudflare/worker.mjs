function byteRange(value, size) {
  if (!value) return [0, size - 1];
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start <= end && start < size ? [start, end] : null;
}

async function largeImage(request, assets, base, manifest) {
  const {size, partSize} = await manifest.json();
  const range = request.headers.get('Range');
  const bounds = byteRange(range, size);
  if (!bounds) return new Response(null, {status:416, headers:{'Content-Range':'bytes */' + size}});
  const [start, end] = bounds;
  const headers = {'Content-Type':'image/jpeg', 'Accept-Ranges':'bytes', 'Content-Length':String(end-start+1)};
  if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
  let part = Math.floor(start / partSize);
  const body = request.method === 'HEAD' ? null : new ReadableStream({
    async pull(controller) {
      const offset = part * partSize;
      const res = await assets.fetch(new Request(base + part + '.bin'));
      if (!res.ok) throw new Error('Missing image part');
      const bytes = new Uint8Array(await res.arrayBuffer());
      controller.enqueue(bytes.subarray(Math.max(0, start - offset), Math.min(bytes.length, end - offset + 1)));
      if (++part * partSize > end) controller.close();
    }
  });
  return new Response(body, {status:range?206:200, headers});
}

// Only the public guestbook depends on the studio. Never forward a visitor's
// cookies, authorization, arbitrary path or query string to the admin host.
async function guestbook(request,url){
  const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
  const writing=request.method==='POST',report=url.pathname==='/api/report';
  if(!writing&&(request.method!=='GET'||report))return json({error:'请求方式不支持。'},405);
  const photo=url.searchParams.get('photo');
  if(photo!==null&&!/^[\w-]{1,100}$/.test(photo))return json({error:'作品不存在。'},404);
  const site='https://lsxbio.com';
  const headers={Origin:site};
  if(writing){
    if(url.origin!==site||request.headers.get('Origin')!==site)return json({error:'请求来源无效。'},403);
    if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return json({error:'请提交留言内容。'},415);
    if(Number(request.headers.get('Content-Length'))>4096)return json({error:'留言过长。'},413);
    headers['Content-Type']='application/json';
  }
  const endpoint='https://admin.lsxbio.com/api/public/'+(report?'report':'comments'+(photo?'?photo='+photo:''));
  try{
    const response=await fetch(endpoint,{method:request.method,headers,redirect:'error',
      body:writing?request.body:undefined,signal:AbortSignal.timeout(8000)});
    if(response.headers.get('X-LSX-Guestbook')==='1'&&response.status<500){
      const data=await response.json();
      if(!response.ok)return json({error:data.error||'留言操作未完成。'},response.status);
      if(writing&&data.ok===true)return json({ok:true},response.status);
      if(!writing&&Array.isArray(data.messages))return json({enabled:data.enabled===true,messages:data.messages});
    }
  }catch{ /* The old studio, a stopped tunnel and an offline studio all disable posting. */ }
  return writing?json({error:'留言区暂时不可用，请稍后再试。'},503):json({available:false,enabled:false,messages:[]});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if(url.pathname==='/api/comments'||url.pathname==='/api/report')return guestbook(request,url);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" }
      });
    }
    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404 || !/^\/media\/[\w-]+\/(full|cover|thumb)\.jpg$/.test(url.pathname)) return asset;
    const base = url.origin + url.pathname.slice(0, -4) + '-parts/';
    const manifest = await env.ASSETS.fetch(new Request(base + 'index.json'));
    return manifest.ok ? largeImage(request, env.ASSETS, base, manifest) : asset;
  }
};
