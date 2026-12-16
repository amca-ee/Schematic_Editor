// This browser's storage: IndexedDB (a downloaded symbol sheet is 2.3 MB, too big for localStorage), one key-value store.
(function (SE) {
  'use strict';
  let dbp = null;
  function db() {
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        if (!window.indexedDB) { reject(new Error('no IndexedDB')); return; }
        const rq = indexedDB.open('schematic-editor', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
        rq.onsuccess = () => resolve(rq.result);
        rq.onerror = () => reject(rq.error);
      });
    }
    return dbp;
  }
  async function get(k) {
    try {
      const d = await db();
      return await new Promise((res, rej) => {
        const rq = d.transaction('kv').objectStore('kv').get(k);
        rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
      });
    } catch (e) {
      const v = localStorage.getItem('se:' + k);
      return v == null ? undefined : JSON.parse(v);
    }
  }
  async function set(k, v) {
    try {
      const d = await db();
      await new Promise((res, rej) => {
        const tx = d.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(v, k);
        tx.oncomplete = res; tx.onerror = () => rej(tx.error);
      });
    } catch (e) {
      localStorage.setItem('se:' + k, JSON.stringify(v));
    }
  }
  async function del(k) {
    try {
      const d = await db();
      await new Promise((res, rej) => {
        const tx = d.transaction('kv', 'readwrite');
        tx.objectStore('kv').delete(k);
        tx.oncomplete = res; tx.onerror = () => rej(tx.error);
      });
    } catch (e) { localStorage.removeItem('se:' + k); }
  }
  SE.store = { get, set, del };
})(window.SE = window.SE || {});
