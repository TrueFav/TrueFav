// 閲覧版と編集版で共通の読み取り処理。どちらも試験用のカード JSON だけを読む。
const files = 'https://www.googleapis.com/drive/v3/files';
const folderType = 'application/vnd.google-apps.folder';
export const maxCardBytes = 4096;
const fields = 'id,name,mimeType,parents,appProperties,ownedByMe,shared,trashed,size';
const unsafeText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;

export function validMemo(value) {
  return typeof value === 'string' && value.length <= 1024 && !unsafeText.test(value);
}

function check(condition) {
  if (!condition) throw new Error('試験用のフォルダーまたはカードを確認できませんでした。');
}

function validId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(id);
}

// 一覧取得後にファイルが置き換わっても、大きな応答は最後まで読み込まない。
export async function readJson(response, limit) {
  if (!response.ok) {
    const error = new Error('Google Drive から試験データを取得できませんでした。');
    error.status = response.status;
    throw error;
  }

  const reader = response.body.getReader();
  const bytes = new Uint8Array(limit);
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.length > limit) {
      await reader.cancel();
      throw new Error('試験データのサイズが上限を超えました。');
    }
    bytes.set(value, length);
    length += value.length;
  }

  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
  } catch {
    // JSON.parse のエラーにはファイルの中身が含まれる場合がある。
    throw new Error('試験データの形式を確認できませんでした。');
  }
}

async function verifyCard(card, name) {
  const keys = ['kind', 'id', 'url', 'title', 'memo', 'text', 'tags', 'savedAt', 'updatedAt', '@context'];
  check(card?.kind === 'bookmark' && Object.keys(card).every((key) => keys.includes(key)));
  check(card.text === '' && Array.isArray(card.tags));
  // 本体の初期設定では保存時にドメイン名が自動で付く。手動のタグは受け付けない。
  check(card.tags.length === 0 || (card.tags.length === 1 && card.tags[0] === 'drive.google.com'));

  const { title, memo = '', url } = card;
  check(typeof title === 'string' && title.trim() && title.length <= 256);
  check(!unsafeText.test(title) && validMemo(memo));
  check(
    typeof url === 'string' &&
      /^https:\/\/drive\.google\.com\/file\/d\/[a-zA-Z0-9_-]{1,256}\/view$/.test(url),
  );

  // 本体の bookmarkId と同じ規則で、リンク・カード ID・ファイル名の対応を確かめる。
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
  const id = 'web-' + Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
  check(card.id === id && name === id + '.json');
  return { title, memo, url };
}

export async function readTestCard(options) {
  const record = await readTestRecord(options);
  return record?.view ?? null;
}

export async function readTestRecord({ token, code, signal }, includeVersion = false) {
  check(typeof code === 'string' && /^[a-f0-9]{5}$/.test(code));
  check(typeof token === 'string' && token.trim() && token.length <= 16384);

  async function get(path, limit) {
    signal?.throwIfAborted();
    const response = await fetch(files + path, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token },
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal,
    });
    return readJson(response, limit);
  }

  async function child(parent, folderName) {
    let q = `trashed = false and '${parent}' in parents`;
    if (folderName) q += ` and name = '${folderName}' and mimeType = '${folderType}'`;
    const itemFields = includeVersion && !folderName ? fields + ',sha256Checksum,version' : fields;

    // 候補が複数あるときや一覧が不完全なときは、先頭の項目で続行しない。
    const params = new URLSearchParams({
      q,
      spaces: 'drive',
      pageSize: '2',
      fields: `nextPageToken,incompleteSearch,files(${itemFields})`,
    });
    const list = await get('?' + params, 16384);
    check(!list.nextPageToken && !list.incompleteSearch && Array.isArray(list.files));
    if (!folderName && list.files.length === 0) return null;
    check(list.files.length === 1);

    const [item] = list.files;
    check(validId(item?.id) && item.id !== 'root');
    check(item.ownedByMe === true && item.shared === false && item.trashed === false);
    check(Array.isArray(item.parents) && item.parents.length === 1 && validId(item.parents[0]));
    // 'root' は検索用の別名で、応答では実際のルート ID になる。
    if (parent !== 'root') check(item.parents[0] === parent);
    if (folderName) {
      check(item.name === folderName && item.mimeType === folderType);
      if (parent !== 'root') check(item.appProperties?.truefavQA === code);
      // PC が新規作成の予約を解除するまで、編集を開始しない。
      if (includeVersion) {
        check(!Object.keys(item.appProperties ?? {}).some((key) => key.startsWith('tfq1-')));
      }
    }
    return item;
  }

  const base = await child('root', 'remotestorage');
  const trial = await child(base.id, 'truefavqa' + code);
  const posts = await child(trial.id, 'posts');
  const file = await child(posts.id);
  if (!file) return null;

  check(file.mimeType === 'application/json');
  check(typeof file.name === 'string' && /^web-[a-f0-9]{64}\.json$/.test(file.name));
  check(
    typeof file.size === 'string' && /^[1-9]\d{0,3}$/.test(file.size) && Number(file.size) <= maxCardBytes,
  );
  const card = await get('/' + file.id + '?alt=media', maxCardBytes);
  const view = await verifyCard(card, file.name);
  return { file, card, view, postsId: posts.id };
}
