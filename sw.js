/* IPSC Regras — service worker
   Essencial precacheado; páginas dos livros entram no cache só quando vistas. */
"use strict";

var VERSION = "v1";
var CORE_CACHE = "ipsc-regras-core-" + VERSION;
var PAGES_CACHE = "ipsc-regras-paginas-v1";
var MAX_PAGES = 80; /* teto de páginas de livro guardadas (~uso real, sem crescer sem fim) */

var CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./assets/logo-alvarez.png",
  "./assets/favicon.png",
  "./assets/apple-touch-icon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CORE_CACHE)
      .then(function (cache) { return cache.addAll(CORE_ASSETS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        var ours = name.indexOf("ipsc-regras-") === 0;
        if (ours && name !== CORE_CACHE && name !== PAGES_CACHE) {
          return caches.delete(name);
        }
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function isBookPage(url) {
  return /\/assets\/book-[a-z]+\/p\d+\.(png|webp|jpe?g)$/i.test(url.pathname);
}

function prunePages(cache) {
  return cache.keys().then(function (keys) {
    var excess = keys.length - MAX_PAGES;
    if (excess <= 0) return null;
    /* keys() vem em ordem de inserção: apaga as mais antigas */
    return Promise.all(keys.slice(0, excess).map(function (req) {
      return cache.delete(req);
    }));
  });
}

function bookPage(request, event) {
  return caches.open(PAGES_CACHE).then(function (cache) {
    return cache.match(request).then(function (hit) {
      if (hit) {
        /* renova a posição (LRU simples): página consultada de novo não é a primeira a sair */
        event.waitUntil(cache.delete(request).then(function () {
          return cache.put(request, hit.clone());
        }));
        return hit;
      }
      return fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          event.waitUntil(cache.put(request, copy).then(function () {
            return prunePages(cache);
          }));
        }
        return response;
      });
    });
  });
}

function navigation(request) {
  /* rede primeiro: versão nova entra sem ficar presa em cache velho */
  return fetch(request).then(function (response) {
    if (response && response.ok) {
      var copy = response.clone();
      caches.open(CORE_CACHE).then(function (cache) {
        cache.put("./index.html", copy);
      });
    }
    return response;
  }).catch(function () {
    return caches.match("./index.html", { ignoreSearch: true });
  });
}

function staleWhileRevalidate(request, event) {
  return caches.open(CORE_CACHE).then(function (cache) {
    return cache.match(request).then(function (hit) {
      var network = fetch(request).then(function (response) {
        if (response && response.ok) cache.put(request, response.clone());
        return response;
      }).catch(function () { return hit; });
      event.waitUntil(network.catch(function () {}));
      return hit || network;
    });
  });
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return; /* CBTP e externos: só online */

  if (request.mode === "navigate") {
    event.respondWith(navigation(request));
    return;
  }
  if (isBookPage(url)) {
    event.respondWith(bookPage(request, event));
    return;
  }
  event.respondWith(staleWhileRevalidate(request, event));
});
