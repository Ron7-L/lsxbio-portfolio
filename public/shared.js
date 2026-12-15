export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function api(url,method='GET',data,signal){
 const r=await fetch(url,{method,signal,headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
 const v=await r.json();if(!r.ok)throw Object.assign(new Error(v.error||'请求失败'),{status:r.status});return v;
}
export const media=(id,kind='thumb')=>'/media/'+encodeURIComponent(id)+'/'+kind;
export const num=v=>String(v).padStart(2,'0');
export function icon(name,size=20){
 const paths={mount:'<path d="m2 18 7.2-12 4.1 6.3 2.9-4.6L23 18H2Z"/><path d="m6.7 10.3 2.4 2.1 2.1-2.2"/>',arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',out:'<path d="M5 19 19 5M7 5h12v12"/>',left:'<path d="m14.5 5-7 7 7 7"/>',right:'<path d="m9 5 7 7-7 7"/>',pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',expand:'<path d="M4 9V4h5m6 0h5v5M4 15v5h5m11-5v5h-5"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>'};
 return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'+(paths[name]||'')+'</svg>';
}
