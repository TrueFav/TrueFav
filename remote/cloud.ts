import { MAX_REQUEST_BYTES, parseMcpRequest, type McpRequest } from '../src/lib/mcp-request';

export type Provider = 'google' | 'dropbox';
export type CloudConfig = { clientId: string; clientSecret: string; redirectUri: string };
export type CloudStore = {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  clear(): Promise<void>;
  enqueue(row: McpRequest): Promise<void>;
  pending(id?: string): Promise<McpRequest[]>;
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

// URLや応答にコードやトークンが含まれることがある。転送せず、エラーにも含めない。
async function send(url: string, init: RequestInit) {
  try {
    // Workers の古い互換日でも有効な manual を指定し、転送先に認証情報を渡さない。
    const response = await fetch(url, {
      ...init,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    check(response.status < 300 || response.status >= 400);
    return response;
  } catch {
    throw new Error('Cloud network error');
  }
}

async function readText(response: Response, limit: number) {
  check(response.ok && response.body);
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let result = '';
  try {
    check(Number(response.headers.get('content-length')) <= limit);
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return result + decoder.decode();
      limit -= value.byteLength;
      check(limit >= 0);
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

type Entry = { name: string; id: string; rev?: string; parent?: string; mimeType?: string };
type Directory = {
  list(name?: string): Promise<Entry[]>;
  read(file: Entry, limit: number): Promise<string>;
  save(name: string, text: string, existing?: Entry): Promise<void>;
  remove(file: Entry): Promise<void>;
};

function only(files: Entry[]) {
  check(files.length <= 1);
  return files[0] as Entry | undefined;
}

function requestId(name: string) {
  const id = name.slice(8, -5);
  if (uuid.test(id) && name === rowName(id)) return id;
}

function driveStorage(authorization: string, folderName: string): Directory {
  const folderType = 'application/vnd.google-apps.folder';
  const dataType = 'application/json';
  const legacyType = 'application/octet-stream';
  const fields = 'id,name,mimeType,ownedByMe,shared,trashed,appProperties,parents';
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
    return { id: file.id, name: file.name, parent, mimeType: file.mimeType };
  }

  async function find(parent: string, name?: string) {
    const q = [
      "'" + parent + "' in parents",
      'trashed = false',
      "appProperties has { key='truefavMcp' and value='" + folderName + "' }",
      name ? "name = '" + name + "'" : "name contains 'request-'",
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
      for (const file of data.files) result.push(verify(file, parent, name));
      if (!data.nextPageToken) return result;
      params.set('pageToken', data.nextPageToken);
    }
  }

  // 作成直後に一覧が空のときだけ、同じ検索を短時間待って再試行する。
  // 作成は再送しない。重複・別ID・検証エラーは再試行せず拒否する。
  async function confirmCreated(parent: string, created: Entry) {
    let found = only(await find(parent, created.name));
    for (const delay of [150, 450]) {
      if (found) break;
      await new Promise((resolve) => setTimeout(resolve, delay));
      found = only(await find(parent, created.name));
    }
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
        item = await json(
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
        item = await json(
          await send(upload + '?uploadType=multipart&fields=' + fields, {
            method: 'POST',
            headers: { authorization, 'Content-Type': 'multipart/related; boundary=' + boundary },
            body,
          }),
        );
      }
      const result = verify(item, parent.id, name);
      if (!existing) await confirmCreated(parent.id, result);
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
    return { name, id: file.id, rev: file.rev };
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
      if (name) {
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
          if (file['.tag'] === 'file' && requestId(file.name)) result.push(verify(file, file.name));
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
      const item = await json(
        await send(content + 'upload', {
          method: 'POST',
          headers: {
            authorization,
            'Dropbox-API-Arg': JSON.stringify(args),
            'Content-Type': 'application/octet-stream',
          },
          body: text,
        }),
      );
      verify(item, name);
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
  return {
    async read() {
      const file = await existing(snapshot);
      return file ? directory.read(file, maxBytes) : null;
    },
    async write(text) {
      check(encoder.encode(text).length <= maxBytes);
      await directory.save(snapshot, text, await existing(snapshot));
    },
    clear: () => remove(snapshot),
    async enqueue(input) {
      // 依頼を別ファイルにして、複数のAIクライアントによる同時追記で上書きしない。
      const row = parseMcpRequest(input);
      const name = rowName(row.requestId);
      const text = JSON.stringify(row);
      check(encoder.encode(text).length <= MAX_REQUEST_BYTES && !(await existing(name)));
      await directory.save(name, text);
    },
    async pending(id) {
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
        const raw = await directory.read(file, MAX_REQUEST_BYTES);
        const row = parseMcpRequest(decode(raw));
        check(row.requestId === requestId(file.name));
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
