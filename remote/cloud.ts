import { MAX_REQUEST_BYTES, parseRemoteRequest, type McpRequest } from '../src/lib/mcp-request';
import { checkSharingSize, maxParts, memoBaseDigest, splitDigest } from '../src/lib/mcp-split';

export type Provider = 'google' | 'dropbox';
export class CloudStorageFull extends Error {}
class LostResponse extends Error {}
export type CloudConfig = { clientId: string; clientSecret: string; redirectUri: string };
type PartFile = { owner: string; revision?: string };
type Reserve = (owner: string) => Promise<void>;
export type Receipts = {
  issue(text: string): Promise<string>;
  verify(text: string, receipt: string): Promise<boolean>;
};
export type CloudStore = {
  read(owner?: string | null): Promise<string | null>;
  write(text: string, owner?: string | null, reserve?: Reserve): Promise<string>;
  clear(owner?: string | null): Promise<void>;
  readPart(part: number, owner: string): Promise<string>;
  readParts(owners: Record<number, string>, slots: number[]): Promise<Map<number, string>>;
  writePart(part: number, text: string, owner?: string, reserve?: Reserve): Promise<PartFile>;
  inspectParts(parts: number[]): Promise<Map<number, PartFile>>;
  clearPart(part: number, owner: string): Promise<void>;
  clearParts(owners: Record<number, string>, slots: number[]): Promise<void>;
  enqueue(row: McpRequest, originalMemo?: string): Promise<void>;
  pending(
    id?: string,
    verified?: Set<string>,
    versionVerified?: Record<string, string>,
  ): Promise<McpRequest[]>;
  remove(id: string): Promise<void>;
};

const scopes = {
  google: ['https://www.googleapis.com/auth/drive.file'],
  dropbox: ['files.content.read', 'files.content.write', 'files.metadata.read'],
};
const google = 'https://www.googleapis.com';
const drive = google + '/drive/v3/files';
const upload = google + '/upload/drive/v3/files';
const dropbox = 'https://api.dropboxapi.com/2/files/';
const content = 'https://content.dropboxapi.com/2/files/';
const maxBytes = 4 * 1024 * 1024;
const snapshot = 'snapshot.json';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const rowName = (id: string) => 'request-' + id + '.json';
const encoder = new TextEncoder();

function check(value: unknown): asserts value {
  if (!value) throw new Error('Cloud storage unavailable');
}

// 旧端末の受信上限（依頼 + 160バイト）に収めるため、元のメモの照合値はBase64で受領証に含める。
// 版の接頭辞と照合値も検証する。付け外ししても、通常の受領証とは取り替えられない。
const versionPrefix = 'v1.';
async function issueVersion(receipts: Receipts, id: string, originalMemo: string, text: string) {
  const digest = await memoBaseDigest(id, originalMemo);
  const binary = digest.replace(/../g, (pair) => String.fromCharCode(parseInt(pair, 16)));
  const prefix = versionPrefix + btoa(binary) + '.';
  return prefix + (await receipts.issue(prefix + text));
}

async function verifyVersion(receipts: Receipts, receipt: string, text: string) {
  const [, encoded, proof, extra] = receipt.split('.');
  if (extra !== undefined || !proof || !/^[a-zA-Z0-9+/]{43}=$/.test(encoded)) return;
  if (!(await receipts.verify(versionPrefix + encoded + '.' + text, proof))) return;
  return Array.from(atob(encoded), (ch) => ch.charCodeAt(0).toString(16).padStart(2, '0')).join('');
}

// URLや応答にコードやトークンが含まれることがある。転送せず、エラーにも含めない。
async function send(url: string, init: RequestInit) {
  let response: Response;
  try {
    // Workers の古い互換日でも有効な manual を指定し、転送先に認証情報を渡さない。
    response = await fetch(url, {
      ...init,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new LostResponse('Cloud network error');
  }
  if (response.status >= 300 && response.status < 400) throw new Error('Cloud network error');
  return response;
}

// 複数の索引を並行して読むときは、同じ上限から受信したバイト数を引く。
type ReadLimit = number | { remaining: number };
async function readText(response: Response, limit: ReadLimit) {
  check(response.ok && response.body);
  const budget = typeof limit === 'number' ? { remaining: limit } : limit;
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let result = '';
  try {
    check(Number(response.headers.get('content-length')) <= budget.remaining);
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return result + decoder.decode();
      budget.remaining -= value.byteLength;
      check(budget.remaining >= 0);
      result += decoder.decode(value, { stream: true });
    }
  } catch {
    await reader.cancel().catch(() => {});
    throw new Error('Invalid cloud response');
  }
}

function decode(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Invalid cloud data');
  }
}

async function json(response: Response) {
  return decode(await readText(response, 1024 * 1024));
}

// 書き込み結果が不明な場合だけ、読み取りによる再照合を許す。権限や競合エラーは対象外。
async function savedMetadata(response: Response) {
  if (response.status >= 500) throw new LostResponse();
  check(response.ok);
  try {
    return await json(response);
  } catch {
    throw new LostResponse();
  }
}

export function authorizeUrl(provider: Provider, config: CloudConfig, state: string, challenge: string) {
  const url = new URL(
    provider === 'google'
      ? 'https://accounts.google.com/o/oauth2/v2/auth'
      : 'https://www.dropbox.com/oauth2/authorize',
  );
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: scopes[provider].join(' '),
    state,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    ...(provider === 'google'
      ? { access_type: 'offline', prompt: 'consent' }
      : { token_access_type: 'offline' }),
  }).toString();
  return url.href;
}

async function token(provider: Provider, config: CloudConfig, params: Record<string, string>) {
  // Dropbox は既存のブラウザ版と同じ PKCE 方式。Google は Web アプリ用の秘密鍵も必要。
  const endpoint =
    provider === 'google' ? 'https://oauth2.googleapis.com/token' : 'https://api.dropboxapi.com/oauth2/token';
  const body = new URLSearchParams({ client_id: config.clientId, ...params });
  if (provider === 'google') body.set('client_secret', config.clientSecret);
  const data = await json(await send(endpoint, { method: 'POST', body }));
  check(typeof data.token_type === 'string' && data.token_type.toLowerCase() === 'bearer');
  if (data.scope !== undefined || params.grant_type === 'authorization_code') {
    check(
      typeof data.scope === 'string' && scopes[provider].every((s) => data.scope.split(/\s+/).includes(s)),
    );
  }
  const result = params.grant_type === 'authorization_code' ? data.refresh_token : data.access_token;
  check(typeof result === 'string' && /^[\x21-\x7e]{1,8192}$/.test(result));
  return result;
}

export function exchangeCode(provider: Provider, config: CloudConfig, code: string, verifier: string) {
  return token(provider, config, {
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: config.redirectUri,
  });
}

type Entry = {
  name: string;
  id: string;
  rev?: string;
  parent?: string;
  mimeType?: string;
  contentHash?: string;
};
type Directory = {
  list(name?: string | string[]): Promise<Entry[]>;
  read(file: Entry, limit: ReadLimit): Promise<string>;
  save(name: string, text: string, existing?: Entry): Promise<Entry>;
  remove(file: Entry): Promise<void>;
};

function only(files: Entry[]) {
  check(files.length <= 1);
  return files[0] as Entry | undefined;
}

// 検索結果への反映が遅れることがある。欠落時だけ読み直し、重複や検証エラーは通さない。
async function retryMissing(find: () => Promise<Entry | undefined>) {
  let file = await find();
  for (const delay of [150, 450]) {
    if (file) break;
    await new Promise((resolve) => setTimeout(resolve, delay));
    file = await find();
  }
  return file;
}

function requestId(name: string) {
  const id = name.slice(8, -5);
  if (uuid.test(id) && name === rowName(id)) return id;
}

function driveStorage(authorization: string, folderName: string): Directory {
  const folderType = 'application/vnd.google-apps.folder';
  const dataType = 'application/json';
  const legacyType = 'application/octet-stream';
  const fields = 'id,name,mimeType,ownedByMe,shared,trashed,appProperties,parents,sha256Checksum';
  const headers = { authorization, 'Content-Type': 'application/json' };
  const appProperties = { truefavMcp: folderName };

  // 同名フォルダーやショートカットは採用しない。所有者・非共有・非公開のアプリ属性を毎回確認する。
  function verify(file: Record<string, any>, parent: string, name?: string): Entry {
    check(
      typeof file.id === 'string' &&
        /^[\w-]+$/.test(file.id) &&
        typeof file.name === 'string' &&
        (name ? file.name === name : requestId(file.name)) &&
        file.ownedByMe === true &&
        file.shared === false &&
        file.trashed === false &&
        (parent === 'root'
          ? file.mimeType === folderType
          : file.mimeType === dataType || file.mimeType === legacyType) &&
        file.appProperties?.truefavMcp === folderName &&
        Array.isArray(file.parents) &&
        file.parents.length === 1 &&
        (parent === 'root' || file.parents[0] === parent),
    );
    // Drive の version は本文が同じでも増える。内容の照合にはファイルの SHA-256 を使う。
    const checksum = file.sha256Checksum;
    check(checksum === undefined || (typeof checksum === 'string' && /^[a-f0-9]{64}$/i.test(checksum)));
    const rev = checksum ? 'sha256:' + checksum.toLowerCase() : undefined;
    return { id: file.id, name: file.name, parent, mimeType: file.mimeType, rev };
  }

  async function find(parent: string, name?: string | string[]) {
    const byName = (value: string) => "name = '" + value + "'";
    const q = [
      "'" + parent + "' in parents",
      'trashed = false',
      "appProperties has { key='truefavMcp' and value='" + folderName + "' }",
      Array.isArray(name)
        ? '(' + name.map(byName).join(' or ') + ')'
        : name
          ? byName(name)
          : "name contains 'request-'",
    ].join(' and ');
    const params = new URLSearchParams({
      q,
      spaces: 'drive',
      pageSize: '1000',
      fields: 'nextPageToken,incompleteSearch,files(' + fields + ')',
    });
    const result: Entry[] = [];
    for (let page = 0; ; page++) {
      check(page < 8);
      const data = await json(await send(drive + '?' + params, { headers }));
      check(!data.incompleteSearch && Array.isArray(data.files));
      for (const file of data.files) {
        if (Array.isArray(name)) check(name.includes(file.name));
        result.push(verify(file, parent, Array.isArray(name) ? file.name : name));
      }
      if (!data.nextPageToken) return result;
      params.set('pageToken', data.nextPageToken);
    }
  }

  // 作成直後に一覧が空のときだけ、同じ検索を短時間待って再試行する。
  // 作成は再送しない。重複・別ID・検証エラーは再試行せず拒否する。
  async function confirmCreated(parent: string, created: Entry) {
    const found = await retryMissing(async () => only(await find(parent, created.name)));
    check(found?.id === created.id);
  }

  async function folder(create: boolean) {
    const existing = only(await find('root', folderName));
    if (existing || !create) return existing;
    const body = JSON.stringify({ name: folderName, mimeType: folderType, parents: ['root'], appProperties });
    const item = await json(await send(drive + '?fields=' + fields, { method: 'POST', headers, body }));
    const result = verify(item, 'root', folderName);
    await confirmCreated('root', result);
    return result;
  }

  return {
    async list(name) {
      const parent = await folder(false);
      return parent ? find(parent.id, name) : [];
    },
    async read(file, limit) {
      return readText(await send(drive + '/' + file.id + '?alt=media', { headers }), limit);
    },
    async save(name, text, existing) {
      const parent = await folder(!existing);
      check(parent);
      let item;
      if (existing) {
        check(existing.parent === parent.id);
        item = await savedMetadata(
          await send(upload + '/' + existing.id + '?uploadType=media&fields=' + fields, {
            method: 'PATCH',
            headers: { authorization, 'Content-Type': existing.mimeType ?? dataType },
            body: text,
          }),
        );
        check(item.id === existing.id);
      } else {
        const boundary = 'truefav-' + crypto.randomUUID();
        const metadata = { name, mimeType: dataType, parents: [parent.id], appProperties };
        const body = [
          '--' + boundary,
          'Content-Type: application/json; charset=UTF-8',
          '',
          JSON.stringify(metadata),
          '--' + boundary,
          'Content-Type: ' + dataType,
          '',
          text,
          '--' + boundary + '--',
          '',
        ].join('\r\n');
        item = await savedMetadata(
          await send(upload + '?uploadType=multipart&fields=' + fields, {
            method: 'POST',
            headers: { authorization, 'Content-Type': 'multipart/related; boundary=' + boundary },
            body,
          }),
        );
      }
      const result = verify(item, parent.id, name);
      if (!existing) await confirmCreated(parent.id, result);
      return result;
    },
    async remove(file) {
      const response = await send(drive + '/' + file.id + '?fields=id,trashed', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ trashed: true }),
      });
      const data = await json(response);
      check(data.id === file.id && data.trashed === true);
    },
  };
}

function dropboxStorage(authorization: string, folderName: string): Directory {
  const root = '/' + folderName;
  const headers = { authorization, 'Content-Type': 'application/json' };
  function call(method: string, args: object) {
    return send(dropbox + method, { method: 'POST', headers, body: JSON.stringify(args) });
  }
  async function metadata(path: string) {
    const response = await call('get_metadata', { path, include_has_explicit_shared_members: true });
    if (response.status === 409) {
      const data = decode(await readText(new Response(response.body), 16384));
      check(data.error?.['.tag'] === 'path' && data.error.path?.['.tag'] === 'not_found');
      return;
    }
    const data = await json(response);
    check(data.path_lower === path);
    return data;
  }
  function verify(file: Record<string, any>, name: string): Entry {
    check(
      file.path_lower === root + '/' + name &&
        !file.sharing_info &&
        !file.has_explicit_shared_members &&
        typeof file.id === 'string' &&
        /^id:[\w-]+$/.test(file.id) &&
        typeof file.rev === 'string' &&
        /^[a-f0-9]+$/.test(file.rev),
    );
    return { name, id: file.id, rev: file.rev, contentHash: file.content_hash };
  }
  async function folder(create: boolean) {
    let item = await metadata(root);
    if (!item) {
      if (!create) return false;
      item = (await json(await call('create_folder_v2', { path: root, autorename: false }))).metadata;
    } else check(item['.tag'] === 'folder');
    check(item.path_lower === root && !item.sharing_info && !item.shared_folder_id);
    return true;
  }
  return {
    async list(name) {
      if (!(await folder(false))) return [];
      if (typeof name === 'string') {
        const item = await metadata(root + '/' + name);
        if (!item) return [];
        check(item['.tag'] === 'file');
        return [verify(item, name)];
      }
      const result: Entry[] = [];
      let cursor = '';
      for (let page = 0; ; page++) {
        check(page < 8);
        const data = await json(
          cursor
            ? await call('list_folder/continue', { cursor })
            : await call('list_folder', {
                path: root,
                limit: 1000,
                include_has_explicit_shared_members: true,
              }),
        );
        check(Array.isArray(data.entries));
        for (const file of data.entries) {
          if (name ? name.includes(file.name) : requestId(file.name)) {
            check(file['.tag'] === 'file');
            result.push(verify(file, file.name));
          }
        }
        if (data.has_more === false) return result;
        check(typeof data.cursor === 'string' && data.cursor);
        cursor = data.cursor;
      }
    },
    async read(file, limit) {
      const response = await send(content + 'download', {
        method: 'POST',
        headers: { authorization, 'Dropbox-API-Arg': JSON.stringify({ path: file.id }) },
      });
      const metadata = verify(decode(response.headers.get('Dropbox-API-Result') ?? ''), file.name);
      check(metadata.id === file.id && metadata.rev === file.rev);
      return readText(response, limit);
    },
    async save(name, text, existing) {
      check(await folder(!existing));
      const args = {
        path: root + '/' + name,
        mode: existing ? { '.tag': 'update', update: existing.rev } : 'add',
        autorename: false,
        strict_conflict: true,
        mute: true,
      };
      const response = await send(content + 'upload', {
        method: 'POST',
        headers: {
          authorization,
          'Dropbox-API-Arg': JSON.stringify(args),
          'Content-Type': 'application/octet-stream',
        },
        body: text,
      });
      if (response.status === 409) {
        // 409 には容量不足も含まれる。Dropbox の応答本文は利用者やログに返さない。
        const { error } = decode(await readText(new Response(response.body), 16384));
        const reason = error?.reason ?? error?.path?.reason ?? error?.path;
        check(error?.['.tag'] === 'path');
        if (reason?.['.tag'] === 'insufficient_space') throw new CloudStorageFull();

        // 厳密な競合判定では同一内容の再送も失敗し得る。別の版を上書きしない。
        check(existing && reason?.['.tag'] === 'conflict' && reason.conflict?.['.tag'] === 'file');
        const current = only(await this.list(name));
        check(current && current.id === existing.id && current.rev === existing.rev);
        check((await this.read(current, maxBytes)) === text);
        return current;
      }
      const item = await savedMetadata(response);
      const result = verify(item, name);
      if (existing) check(result.id === existing.id);
      return result;
    },
    async remove(file) {
      // 版を指定しない削除は同名のフォルダーも対象になるため禁止。
      const data = await json(await call('delete_v2', { path: file.id, parent_rev: file.rev }));
      check(data.metadata?.id === file.id);
    },
  };
}

export async function openCloud(
  provider: Provider,
  config: CloudConfig,
  refreshToken: string,
  namespace: string,
  receipts?: Receipts,
): Promise<CloudStore> {
  check(typeof namespace === 'string' && uuid.test(namespace));
  const access = await token(provider, config, { grant_type: 'refresh_token', refresh_token: refreshToken });
  const directory = (provider === 'google' ? driveStorage : dropboxStorage)(
    'Bearer ' + access,
    'truefav-mcp-' + namespace,
  );
  const existing = async (name: string) => only(await directory.list(name));
  async function remove(name: string) {
    const file = await existing(name);
    if (file) await directory.remove(file);
  }
  // 名前やパスを外部から受け取らない。同名でも別IDのファイルは読み書き・削除しない。
  function partName(part: number) {
    check(Number.isInteger(part) && part >= 0 && part < maxParts * 2);
    return part < maxParts ? 'detail-' + part + '.json' : 'index-' + (part - maxParts) + '.json';
  }
  async function owned(name: string, owner?: string | null) {
    const file = await existing(name);
    if (file && owner != null) check(owner && (await splitDigest(file.id)) === owner);
    return file;
  }
  async function partFile(file: Entry): Promise<PartFile> {
    return { owner: await splitDigest(file.id), revision: file.rev };
  }

  // POSTの再実行は同名ファイルを増やし得る。応答喪失時だけ一覧から同じ内容を探し直す。
  // 新規作成時はその場で生成した印、更新時は確定済みのIDと送信本文の両方を照合する。
  async function saveChecked(name: string, text: string, prior?: Entry) {
    try {
      return await directory.save(name, text, prior);
    } catch (error) {
      if (!(error instanceof LostResponse)) throw error;
      let checksum: string;
      if (provider === 'google') {
        checksum = 'sha256:' + (await splitDigest(text));
      } else {
        // 全ファイルが4 MiB以下なのでDropboxのcontent_hashは1ブロック分。
        const bytes = encoder.encode(text);
        check(bytes.length > 0 && bytes.length <= maxBytes);
        const block = await crypto.subtle.digest('SHA-256', bytes);
        const hash = await crypto.subtle.digest('SHA-256', block);
        checksum = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
      }
      const current = await retryMissing(async () => {
        const file = await existing(name);
        if (!file) return;
        check(!prior || file.id === prior.id);
        if ((provider === 'google' ? file.rev : file.contentHash) === checksum) return file;
        // 更新前の版が返ったときだけ再照合。別の版や新規作成の不一致は即座に拒否する。
        check(prior && prior.rev && file.rev === prior.rev);
      });
      check(current);
      return current;
    }
  }

  async function save(name: string, text: string, owner?: string | null, reserve?: Reserve) {
    const find = () => owned(name, owner);
    let prior = reserve && owner ? await retryMissing(find) : await find();
    if (!reserve) return directory.save(name, text, prior);
    if (!prior) {
      // 初回は本文を含まない小さな印だけを保存。IDの記録前に中断してもカードは残さない。
      prior = await saveChecked(name, JSON.stringify({ reservation: crypto.randomUUID() }));
      try {
        await reserve(await splitDigest(prior.id));
      } catch (error) {
        await directory.remove(prior).catch(() => {});
        throw error;
      }
    }
    return saveChecked(name, text, prior);
  }

  // 詳細と索引の候補をまとめて列挙する。重複した番号・同名ファイル・IDの重複は拒否する。
  async function partEntries(slots: number[], clearing?: Record<number, string>) {
    check(slots.length <= maxParts * 2 && new Set(slots).size === slots.length);
    const names = new Map<string, number>();
    for (const slot of slots) {
      const name = partName(slot);
      if (!clearing || Object.hasOwn(clearing, slot)) names.set(name, slot);
    }
    const result = new Map<number, Entry>();
    if (!names.size) return result;
    const files = await directory.list([...names.keys()]);
    check(new Set(files.map((file) => file.id)).size === files.length);
    for (const file of files) {
      const slot = names.get(file.name);
      check(slot !== undefined && !result.has(slot));
      result.set(slot, file);
    }
    return result;
  }

  return {
    async read(owner) {
      const file = await owned(snapshot, owner);
      return file ? directory.read(file, maxBytes) : null;
    },
    async write(text, owner, reserve) {
      checkSharingSize(text);
      const file = await save(snapshot, text, owner, reserve);
      return splitDigest(file.id);
    },
    async clear(owner) {
      const file = await owned(snapshot, owner);
      if (file) await directory.remove(file);
    },
    async readPart(part, owner) {
      const file = await owned(partName(part), owner ?? '');
      check(file);
      return directory.read(file, maxBytes);
    },
    async readParts(owners, slots) {
      check(slots.every((slot) => Object.hasOwn(owners, slot)));
      const entries = await partEntries(slots);
      check(entries.size === slots.length);
      for (const [slot, file] of entries) check((await splitDigest(file.id)) === owners[slot]);
      const result = new Map<number, string>();
      const budget = { remaining: maxBytes };
      // 必要な分だけを並行して読み、クラウドの列挙順に依存しない。
      for (let i = 0; i < slots.length; i += 3) {
        const batch = slots.slice(i, i + 3);
        const data = await Promise.all(batch.map((slot) => directory.read(entries.get(slot)!, budget)));
        batch.forEach((slot, j) => result.set(slot, data[j]));
      }
      return result;
    },
    async writePart(part, text, owner, reserve) {
      checkSharingSize(text);
      const name = partName(part);
      const file = await save(name, text, owner ?? '', reserve);
      // 作成応答でチェックサムが省略されても、後の一覧と同じ形式で照合できるようにする。
      if (provider === 'google') {
        const expected = 'sha256:' + (await splitDigest(text));
        check(!file.rev || file.rev === expected);
        file.rev = expected;
      }
      return partFile(file);
    },
    // 内容を取得せずに同名の別ID・改版を検出する。
    async inspectParts(parts) {
      const result = new Map<number, PartFile>();
      for (const [slot, file] of await partEntries(parts)) result.set(slot, await partFile(file));
      return result;
    },
    async clearPart(part, owner) {
      const file = await owned(partName(part), owner ?? '');
      if (file) await directory.remove(file);
    },
    async clearParts(owners, slots) {
      // 別IDに変わったファイルは残す。他の所有ファイルを片付けてから失敗を伝える。
      const entries = await partEntries(slots, owners);
      let failed = false;
      for (const [slot, file] of entries) {
        try {
          check((await splitDigest(file.id)) === owners[slot]);
          await directory.remove(file);
        } catch {
          failed = true;
        }
      }
      check(!failed);
    },
    async enqueue(input, originalMemo) {
      // 依頼を別ファイルにして、複数のAIクライアントによる同時追記で上書きしない。
      const row = parseRemoteRequest(input);
      if ('lines' in row) check(originalMemo !== undefined);
      const name = rowName(row.requestId);
      const text = JSON.stringify(row);
      check(encoder.encode(text).length <= MAX_REQUEST_BYTES && !(await existing(name)));
      // URLやタグの追加も、利用者が許可した端末で発行元と内容を照合できるようにする。
      let receipt: string | undefined;
      if (originalMemo !== undefined) {
        check(row.op === 'replace' && receipts && typeof originalMemo === 'string');
        receipt = await issueVersion(receipts, row.requestId, originalMemo, text);
      } else receipt = await receipts?.issue(text);
      const saved = receipt ? JSON.stringify({ ...row, receipt }) : text;
      check(encoder.encode(saved).length <= MAX_REQUEST_BYTES + 160);
      await directory.save(name, saved);
    },
    async pending(id, verified, versionVerified) {
      // 承認直前は対象の依頼だけを読み直す。一覧の取得範囲が変わっても確認できる。
      if (id !== undefined) check(typeof id === 'string' && uuid.test(id));
      const files = await directory.list(id === undefined ? undefined : rowName(id));
      if (!files.length) return [];
      check(new Set(files.map((f) => f.name)).size === files.length);
      // 1回20件まで。承認待ちの先頭20件だけを毎回取得しないよう、取得する範囲を回す。
      files.sort((a, b) => (a.name < b.name ? -1 : 1));
      const limit = Math.min(files.length, 20);
      const start = (Math.floor(Date.now() / 60000) * limit) % files.length;
      const rows: McpRequest[] = [];
      async function read(file: Entry) {
        const raw = await directory.read(file, MAX_REQUEST_BYTES + 160);
        const data = decode(raw);
        const receipt = data?.receipt;
        if (receipt !== undefined) delete data.receipt;
        const row = parseRemoteRequest(data);
        check(row.requestId === requestId(file.name));
        const text = JSON.stringify(row);
        check(encoder.encode(text).length <= MAX_REQUEST_BYTES);
        // 旧形式や変更済みの依頼は、従来どおり本人の確認を待つ。
        if (verified && receipts && typeof receipt === 'string' && receipt.length <= 144) {
          if (receipt.startsWith(versionPrefix)) {
            const digest = row.op === 'replace' && (await verifyVersion(receipts, receipt, text));
            if (digest) {
              verified.add(row.requestId);
              if (versionVerified) versionVerified[row.requestId] = digest;
            }
          } else if (await receipts.verify(text, receipt)) verified.add(row.requestId);
        }
        return row;
      }
      for (let i = 0; i < limit; i += 5) {
        const batch = Array.from({ length: Math.min(5, limit - i) }, (_, j) =>
          read(files[(start + i + j) % files.length]),
        );
        rows.push(...(await Promise.all(batch)));
      }
      return rows.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    },
    async remove(id) {
      check(typeof id === 'string' && uuid.test(id));
      await remove(rowName(id));
    },
  };
}
