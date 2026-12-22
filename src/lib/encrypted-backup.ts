import { writeBackup, type BackupExtras } from './backup';
import { uiText } from './i18n';
import { deriveProfileKey, openProfile, profileSalt, sealProfile } from './profile-crypto';
import { UserError } from './user-error';

export type BackupKey = { key: CryptoKey; salt: string; id: string };
type Secret = string | BackupKey;
type Write = (part: Blob) => Promise<void>;
const prefix = 'TrueFav-Backup-1 ';
const manual = 'truefav:manual-backup:1';
const block = 512 * 1024;
const utf8 = () => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('Invalid encrypted backup');
}

export async function isEncryptedBackup(file: Blob) {
  return (await file.slice(0, prefix.length).text()) === prefix;
}

function header(id: string, salt: string, uuid: string) {
  check(typeof id === 'string' && id.length > 0 && id.length <= 128);
  check(typeof salt === 'string' && /^[A-Za-z0-9+/]{22}==$/.test(salt));
  check(typeof uuid === 'string' && /^[a-f0-9-]{36}$/.test(uuid));
  return prefix + JSON.stringify([id, salt, uuid]);
}

// 手動ファイルは毎回新しいソルトを使う。自動保存で同じ鍵を使う場合もファイルごとに
// 識別子を変え、先頭行と順番を各ブロックに結び付ける。末尾の空ブロックも必ず認証する。
const context = (line: string, index: number) => 'truefav:backup:1:' + JSON.stringify([line, index]);

async function writer(secret: Secret, write: Write) {
  const manualPassword = typeof secret === 'string';
  if (manualPassword) check(secret.trim().length >= 12 && secret.length <= 1024);
  const id = manualPassword ? manual : secret.id;
  const salt = manualPassword ? profileSalt() : secret.salt;
  const first = header(id, salt, crypto.randomUUID());
  const key = manualPassword ? await deriveProfileKey(id, secret, salt) : secret.key;
  let index = 0;
  await write(new Blob([first, '\n']));

  async function send(text: string) {
    const encrypted = await sealProfile(key, context(first, index++), text);
    await write(new Blob([encrypted, '\n']));
  }

  return {
    // writeBackup は完全な行のまとまりを渡す。文字の途中で区切らないようにする。
    async append(part: Blob) {
      const decoder = utf8();
      for (let start = 0; start < part.size; start += block) {
        const end = start + block;
        const bytes = await part.slice(start, end).arrayBuffer();
        const text = decoder.decode(bytes, { stream: end < part.size });
        if (text) await send(text);
      }
    },
    end: () => send(''),
  };
}

// 保存先には暗号文だけを書き込む。平文の一時ファイルを作成しない。
export async function writeEncryptedBackup(
  secret: Secret,
  write: Write,
  progress?: (count: number) => void,
  fingerprint?: (hash: string) => void,
  options?: BackupExtras,
) {
  const out = await writer(secret, write);
  const stats = await writeBackup(out.append, progress, fingerprint, undefined, options);
  await out.end();
  return stats;
}

// 既存の自動バックアップを保護するときは元のJSONLの内容と時刻をそのまま使う。
export async function encryptBackup(file: Blob, secret: Secret): Promise<Blob> {
  const parts: Blob[] = [];
  const out = await writer(secret, async (part) => {
    parts.push(part);
  });
  await out.append(file);
  await out.end();
  return new Blob(parts, { type: 'application/octet-stream' });
}

async function* lines(file: Blob) {
  const decoder = utf8();
  let rest = '';
  let limit = 1024;
  for (let at = 0; at < file.size; at += block) {
    const end = at + block;
    const data = await file.slice(at, end).arrayBuffer();
    const chunk = rest + decoder.decode(data, { stream: end < file.size });
    let start = 0;
    for (;;) {
      const newline = chunk.indexOf('\n', start);
      if (newline === -1) break;
      check(newline > start && newline - start <= limit);
      yield chunk.slice(start, newline);
      start = newline + 1;
      limit = block * 2;
    }
    rest = chunk.slice(start);
    check(rest.length <= limit);
  }
  check(!rest);
}

// 全ブロックの認証が済むまで復元処理には渡さない。復号後も既存のJSONL全件検査と
// 利用者の取り込み確認を通す。ファイル由来の文字列や復号エラーの詳細は表示しない。
export async function decryptBackup(file: Blob, secret: Secret): Promise<Blob> {
  try {
    let key: CryptoKey | undefined;
    let first = '';
    let index = 0;
    let done = false;
    const parts: string[] = [];
    for await (const line of lines(file)) {
      check(!done);
      if (!first) {
        check(line.startsWith(prefix));
        const [id, salt, uuid] = JSON.parse(line.slice(prefix.length));
        check(line === header(id, salt, uuid));
        first = line;
        if (typeof secret === 'string') {
          check(secret && secret.length <= 1024);
          key = await deriveProfileKey(id, secret, salt);
        } else {
          check(id === secret.id && salt === secret.salt);
          key = secret.key;
        }
        continue;
      }
      check(key);
      const text = await openProfile(key, context(first, index++), line);
      if (!text) done = true;
      else parts.push(text);
    }
    check(done && parts.length);
    return new Blob(parts, { type: 'application/x-ndjson' });
  } catch {
    throw new UserError(
      uiText(
        'バックアップを開けませんでした。パスワードとファイルを確認してください。',
        'Could not open the backup. Check the password and file.',
      ),
    );
  }
}
