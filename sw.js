const CACHE_NAME = 'doncrypton-v2';
const ASSETS = [
  './',
  './index.html',
  './css/styles.css',
  './css/oled.css',
  './js/app.js',
  './js/market.js',
  './js/oled.js',
  './js/web-api.js',
  './icon-192.png',
  './icon-512.png'
];

// Установка: кэшируем файлы
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

// Активация: чистим старый кэш
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) return caches.delete(key);
        })
      );
    })
  );
  self.clients.claim();
});

// Перехват запросов: отдаем из кэша, если нет сети
self.addEventListener('fetch', (e) => {
  e.respondWith(
    caches.match(e.request).then((cached) => {
      return cached || fetch(e.request);
    })
  );
});