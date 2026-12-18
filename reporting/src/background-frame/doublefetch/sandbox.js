/* global exportFunction, cloneInto */

// Content script for a dynamic double-fetch step that is rendered in a frame
// of the background page (see background-frame-renderer.js): stands in for
// what the page lost by being sandboxed. The rendered DOM is sent back by
// offscreen/doublefetch/capture.js, as from an offscreen document.
//
// Has to be self-contained: host extensions ship this file as it is.
(() => {
  // Shared with background-frame-renderer.js
  const FRAME_NAME = 'wtm-doublefetch-frame';
  const PORT_NAME = 'doublefetch:frame';

  // This script is registered for the whole site while a step runs, so it also
  // lands in the pages that the user has open, where nothing may happen. The
  // frame is sandboxed into an origin of its own, unlike anything that has
  // the cookies or the storage of the user.
  if (
    window === window.top ||
    window.parent !== window.top ||
    window.name !== FRAME_NAME ||
    window.origin !== 'null'
  ) {
    return;
  }

  const port = chrome.runtime.connect({ name: PORT_NAME });
  const send = (message) => {
    try {
      port.postMessage(message);
    } catch {
      // the rendering is over
    }
  };
  // Answered in the order of the messages: every cookie that was written
  // before has arrived by then
  port.onMessage.addListener((message) => {
    if (message.type === 'sync') {
      send({ type: 'synced', id: message.id });
    }
  });

  // In the sandbox, reading cookies or storage is an error. Pages count on
  // both, so they get stand-ins that are gone with the document.
  const standInForCookiesAndStorage = () => {
    const page = window.wrappedJSObject;
    const define = (object, name, get, set = () => {}) =>
      Object.defineProperty(object, name, {
        configurable: true,
        enumerable: true,
        get: exportFunction(get, window),
        set: exportFunction(set, window),
      });

    // The same rules as in cookie-jar.js. Scripts read what they wrote, and
    // the background sends it along from the next request on.
    const cookies = new Map();
    const isExpired = (attribute) => {
      const [name, value = ''] = attribute.split('=');
      switch (name.trim().toLowerCase()) {
        case 'max-age':
          return Number(value) <= 0;
        case 'expires':
          return new Date(value).getTime() <= Date.now();
        default:
          return false;
      }
    };
    define(
      page.Document.prototype,
      'cookie',
      () => [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      (cookie) => {
        const [pair, ...attributes] = String(cookie).split(';');
        const separator = pair.indexOf('=');
        const name = pair.slice(0, Math.max(separator, 0)).trim();
        if (!name) {
          return;
        }
        if (attributes.some(isExpired)) {
          cookies.delete(name);
        } else {
          cookies.set(name, pair.slice(separator + 1).trim());
        }
        send({ type: 'cookie', cookie: String(cookie) });
      },
    );

    for (const name of ['localStorage', 'sessionStorage']) {
      const items = new Map();
      const storage = cloneInto(
        {
          getItem: (key) => items.get(String(key)) ?? null,
          setItem: (key, value) => {
            items.set(String(key), String(value));
          },
          removeItem: (key) => {
            items.delete(String(key));
          },
          clear: () => items.clear(),
          key: (index) => [...items.keys()][index] ?? null,
        },
        window,
        { cloneFunctions: true },
      );
      define(storage.wrappedJSObject, 'length', () => items.size);
      define(page, name, () => storage);
    }

    // The next document of the frame is recognized by the name, which a page
    // must not be able to change.
    let name = '';
    define(
      page,
      'name',
      () => name,
      (value) => {
        name = String(value);
      },
    );
  };

  if (typeof exportFunction === 'function' && window.wrappedJSObject) {
    standInForCookiesAndStorage();
  }
})();
