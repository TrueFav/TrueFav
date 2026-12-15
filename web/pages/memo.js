// このモジュールは編集版にだけ同梱する。Drive のファイル ID は確認し直した一覧から取得する。
import { maxCardBytes, readJson, readTestRecord, validMemo } from './drive.js';

export { validMemo };

const api = 'https://www.googleapis.com';
const encoder = new TextEncoder();

function conflict() {
  throw Object.assign(new Error('試験カードの版を確認できません。再取得してください。'), { status: 409 });
}

function invalidMemo() {
  throw Object.assign(new Error('メモの文字やサイズを確認してください。'), { status: 422 });
}

async function checksum(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}

function isTimestamp(value) {
  return (
    typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
  );
}

async function currentRecord(options) {
  const record = await readTestRecord(options, true);
  if (!record) return null;

  const { card, file, view, postsId } = record;
  if (!isTimestamp(card.savedAt) || !isTimestamp(card.updatedAt) || card.savedAt > card.updatedAt) conflict();
  if (typeof file.version !== 'string' || !/^[1-9]\d*$/.test(file.version)) conflict();

  // 本体が書き出した JSON と同じ形式に限る。重複キーや、一覧取得後の差し替えもここで止める。
  const bytes = encoder.encode(JSON.stringify(card));
  if (bytes.length !== Number(file.size) || (await checksum(bytes)) !== file.sha256Checksum) conflict();

  const snapshot = {
    ...view,
    fileId: file.id,
    postsId,
    version: file.version,
    checksum: file.sha256Checksum,
  };
  return { card, file, snapshot };
}

export async function readEditableCard(options) {
  const record = await currentRecord(options);
  return record?.snapshot ?? null;
}

export function sameFile(a, b) {
  return a && b && a.fileId === b.fileId && a.postsId === b.postsId && a.url === b.url;
}

// 応答が途切れた場合も、通常の保存後と同じ条件で照合する。
// メモの文面だけでは、別端末で同じ文を保存した場合を区別できない。
export function matchesUpload(before, after, checksum) {
  if (!sameFile(before, after) || after.checksum !== checksum) return false;
  return BigInt(after.version) > BigInt(before.version);
}

function request({ token, signal }, path, body, etag) {
  signal?.throwIfAborted();
  const headers = { Authorization: 'Bearer ' + token };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    headers['If-Match'] = etag;
  }
  return fetch(api + path, {
    method: body === undefined ? 'GET' : 'PUT',
    headers,
    body,
    signal,
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
}

// v3 で読み取ったカードと、更新に使う v2 の ETag が同じ版を指すことを確かめる。
async function readEtag(options, { file, snapshot }) {
  const fields = 'id,title,mimeType,fileSize,parents(id),labels(trashed),etag,version';
  const response = await request(options, '/drive/v2/files/' + file.id + '?fields=' + fields);
  const info = await readJson(response, 8192);
  if (
    info?.id !== file.id ||
    info.title !== file.name ||
    info.mimeType !== file.mimeType ||
    info.fileSize !== file.size ||
    info.version !== file.version ||
    info.labels?.trashed !== false ||
    info.parents?.length !== 1 ||
    info.parents[0]?.id !== snapshot.postsId ||
    typeof info.etag !== 'string' ||
    !/^"[\x21\x23-\x7e]+"$/.test(info.etag)
  )
    conflict();
  return info.etag;
}

export async function saveMemo(options, snapshot, memo, onSend) {
  if (!validMemo(memo)) invalidMemo();
  const text = memo.trim();
  if (!snapshot || snapshot.memo === text) invalidMemo();

  // 編集を始めた時点から、保存先・内容・版のどれかが変わっていれば送信しない。
  const record = await currentRecord(options);
  const latest = record?.snapshot;
  if (
    !sameFile(snapshot, latest) ||
    latest.version !== snapshot.version ||
    latest.checksum !== snapshot.checksum
  ) {
    conflict();
  }

  // 本体のメモ更新と同じく、取り消すときも日時を進めて他の端末に変更を伝える。
  const next = { ...record.card };
  if (text) next.memo = text;
  else delete next.memo;
  next.updatedAt = new Date(Math.max(Date.now(), Date.parse(next.updatedAt) + 1)).toISOString();
  const body = JSON.stringify(next);
  const bytes = encoder.encode(body);
  if (bytes.length > maxCardBytes) invalidMemo();
  const expected = await checksum(bytes);
  const etag = await readEtag(options, record);

  // 確認中に別の端末が保存した場合は If-Match で止める。応答が途切れても再送しない。
  const path = '/upload/drive/v2/files/' + record.file.id + '?uploadType=media&fields=id';
  options.signal?.throwIfAborted();
  onSend?.(expected);
  const response = await request(options, path, body, etag);
  const saved = await readJson(response, 4096);
  if (saved?.id !== record.file.id) throw new Error('保存結果を確認できませんでした。');

  const after = await readEditableCard(options);
  if (!matchesUpload(latest, after, expected)) {
    throw new Error('送信後のカードを再取得してください。');
  }
  return after;
}
