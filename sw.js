const C='kaching-v11';
const FILES=['./','index.html','style.css','app.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)));self.skipWaiting();});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;
  e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r;}).catch(()=>caches.match(e.request)));});
// Push (pret pour le relais) : le serveur envoie {title, body, icon}
self.addEventListener('push',e=>{let d={};try{d=e.data.json();}catch(_){}
  // App ouverte a l'ecran : elle affiche sa propre banniere (icone et son importes), la notif systeme reste muette si l'iPhone le permet.
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>{
    const open=l.some(c=>c.visibilityState==='visible'); l.forEach(c=>c.postMessage(d));
    return self.registration.showNotification(d.title||'Kaching',{body:d.body||'',icon:'icon-192.png',tag:d.order?d.order.rid:undefined,silent:open});}));});
self.addEventListener('notificationclick',e=>{e.notification.close();
  e.waitUntil(self.clients.matchAll({type:'window'}).then(l=>l.length?l[0].focus():self.clients.openWindow('./')));});
