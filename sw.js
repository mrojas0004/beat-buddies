/* Sprunky's offline cache. The game page is fetched fresh when there is internet (so updates arrive) and from the cache when there is not. */
const V = 'sprunkys-v16', VV = 'sprunkys-voices';
const CORE = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const BIG = ["voice-alice-208ccd75.json", "voice-alice-208ccd75.mp3", "voice-maya-65b42e14.json", "voice-maya-65b42e14.mp3", "voice-mary-ed14a9da.json", "voice-mary-ed14a9da.mp3", "voice-carter-44366ed7.json", "voice-carter-44366ed7.mp3", "voice-frank-f6587bf4.json", "voice-frank-f6587bf4.mp3", "voice-samuel-52e1f406.json", "voice-samuel-52e1f406.mp3"];
const box = () => caches.open(V);
self.addEventListener('install', e => {
  /* the small files must all arrive (the voice files have a cache of their own: see below) */
  e.waitUntil(box().then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  /* old page caches go. The voice cache stays, minus the voice files this version no longer uses; then the missing voices are fetched,
     one after another (a voice that fails here is saved the first time the game asks for it). */
  const voices = () => caches.open(VV).then(c => c.keys().then(ks => Promise.all(ks.filter(r => !BIG.includes(r.url.split('/').pop())).map(r => c.delete(r))))
    .then(() => BIG.reduce((pr, f) => pr.then(() => c.match(f)).then(r => r || c.add(f)).catch(() => {}), Promise.resolve())));
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('sprunkys-') && k !== V && k !== VV).map(k => caches.delete(k)))).then(() => self.clients.claim()).then(voices));
});
const store = (key, res) => {
  if (!res || !(res.ok || res.type === 'opaque')) return Promise.resolve();
  const copy = res.clone();
  return box().then(c => c.put(key, copy)).catch(() => {});
};
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !/^https?:/.test(req.url)) return;
  const url = new URL(req.url), own = url.origin === location.origin;
  if (req.mode === 'navigate' || (own && /\/(index\.html)?$/.test(url.pathname))) {
    /* the page: fresh copy first, the saved copy after 4 seconds or with no internet */
    const saved = () => box().then(c => c.match('./'));
    const net = fetch(req).then(res => ({ res, w: res.ok ? store('./', res) : null }));
    e.waitUntil(net.then(x => x.w).catch(() => {}));
    e.respondWith(new Promise(done => {
      let settled = false;
      const give = r => { if (!settled && r) { settled = true; done(r); } };
      const timer = setTimeout(() => saved().then(give), 4000);
      net.then(x => { clearTimeout(timer); give(x.res); }, () => { clearTimeout(timer); saved().then(r => give(r || Response.error())); });
    }));
    return;
  }
  /* everything else (voice files, icons, fonts): the saved copy first. Voice files live in their own cache. */
  const voice = own && /[/]voice-[^/]*[.](mp3|json)$/.test(url.pathname), where = voice ? caches.open(VV) : box();
  e.respondWith(where.then(c => c.match(req, { ignoreSearch: own })).then(r => {
    if (r) return r;
    const ask = url.hostname === 'fonts.googleapis.com' && req.mode === 'no-cors' ? new Request(req.url, { mode: 'cors', credentials: 'omit' }) : req;
    const keep = res => (voice ? (res.ok ? where.then(c => c.put(req.url, res.clone())).catch(() => {}) : Promise.resolve()) : store(req.url, res));
    const net = fetch(ask).then(res => ({ res, w: keep(res) }));
    e.waitUntil(net.then(x => x.w).catch(() => {}));
    return net.then(x => x.res);
  }));
});
