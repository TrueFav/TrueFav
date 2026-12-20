// このテストで起動したブラウザ内の一覧だけを使う。転送先では新しいIDを発行する。
export async function shortcutFixture(page, seed = false) {
  return page.evaluate(async (seed) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('truefav');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const key = 'truefav-library-shortcuts-v1';
      const tx = db.transaction('meta', seed ? 'readwrite' : 'readonly');
      const store = tx.objectStore('meta');
      if (seed)
        store.put(
          {
            searches: [
              {
                id: 'fixture-search',
                name: '散歩道',
                query: { text: '小径', kind: 'all', sort: 'saved-desc', tags: ['散歩'] },
              },
            ],
            pinned: ['散歩'],
          },
          key,
        );
      const request = store.get(key);
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      const value = request.result;
      if (!value) return;
      return { pinned: value.pinned, searches: value.searches.map(({ name, query }) => ({ name, query })) };
    } finally {
      db.close();
    }
  }, seed);
}
