/* 更新应用文件时递增 VERSION。部署时一次性上传全部文件。 */
const VERSION='quit-smoking-app-v2.0.0';
const ASSETS=['./','./index.html','./style.css','./app.js','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/apple-touch-icon.png'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(VERSION).then(cache=>cache.addAll(ASSETS)));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('quit-smoking-app-')&&k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
// 不立即 skipWaiting，避免新旧版本文件混用；关闭所有窗口后再打开即可激活更新。
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url); if(url.origin!==self.location.origin || !url.href.startsWith(self.registration.scope))return;
 // 只响应本应用预缓存的文件，不缓存外部网址或健康数据请求。
 if(event.request.mode==='navigate') { event.respondWith(caches.open(VERSION).then(c=>c.match('./index.html')).then(r=>r||fetch(event.request))); return; }
 event.respondWith(caches.open(VERSION).then(c=>c.match(event.request)).then(r=>r||fetch(event.request)));
});
