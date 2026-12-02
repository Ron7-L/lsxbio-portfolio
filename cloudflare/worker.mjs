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

export default {
  async fetch(request, env) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" }
      });
    }
    const asset = await env.ASSETS.fetch(request);
    const url = new URL(request.url);
    if (asset.status !== 404 || !/^\/media\/[\w-]+\/(full|cover|thumb)\.jpg$/.test(url.pathname)) return asset;
    const base = url.origin + url.pathname.slice(0, -4) + '-parts/';
    const manifest = await env.ASSETS.fetch(new Request(base + 'index.json'));
    return manifest.ok ? largeImage(request, env.ASSETS, base, manifest) : asset;
  }
};
