import { savedLinkReady } from './saved-link-index';
import type { Descriptor } from './profiles';

let main: Promise<IDBDatabase> | undefined;
let selected: IDBDatabase | undefined;
let profile: { id: string; name: string; locked: boolean } | undefined;
let reserved = false;

// タブの生涯を通して保存先は1つ。開く途中やロック後はメインに書き戻さない。
export function reserveProfile() {
  reserved = true;
}
export function bindProfile(database: IDBDatabase, { id, name, lock }: Descriptor) {
  if (!reserved || selected) throw new Error('Unexpected profile binding');
  selected = database;
  profile = { id, name, locked: !!lock };
}
export function openedProfile(): Readonly<typeof profile> {
  return profile;
}
export function inProfile() {
  return reserved;
}
export function mainDatabase() {
  return (main ??= openLibrary('truefav'));
}
export function libraryDatabase() {
  if (!reserved) return mainDatabase();
  if (!selected) throw new Error('Profile locked');
  return Promise.resolve(selected);
}

export function openLibrary(name: string) {
  // 容量不足などで開けなかった接続や、ブラウザが強制終了した接続は使い回さない。
  // 古い接続から遅れて通知されても、新しい接続は残す。
  function release() {
    if (main === opening) main = undefined;
  }

  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(name, 1);

    req.onupgradeneeded = () => {
      req.result.createObjectStore('posts', { keyPath: 'id' });
      req.result.createObjectStore('pending', { keyPath: 'id' });
      // 新規端末で最初に大量のデータを同期しても、初回保存で全件を読み直さない。
      req.result.createObjectStore('meta').put(true, savedLinkReady);
    };

    // 別タブがデータベースを更新できるよう、版が変わるときは接続を手放す。
    req.onsuccess = () => {
      const database = req.result;
      database.onclose = release;
      database.onversionchange = () => {
        database.close();
        release();
      };
      resolve(database);
    };

    req.onerror = () => reject(req.error);
  });

  // open() がリクエストを返す前に例外を投げた場合も、次の操作で開き直せる。
  void opening.catch(release);
  return opening;
}
