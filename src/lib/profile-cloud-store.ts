import { CloudUnauthorized, type CloudCredentials } from './cloud-auth';
import { driveFolderType, isDriveId, waitForDriveId } from './drive-creation';
import { uiText } from './i18n';
import { UserError } from './user-error';
import { profileSyncLimit as limit } from './profile-usage';

export interface ProfileStore {
  list(): Promise<string[]>;
  read(name: string): Promise<string | undefined>;
  write(name: string, data: string): Promise<void>;
}

// 通常同期とは別の非共有フォルダーだけを扱う。名前にメールアドレスや表示名は使わない。
const folder = 'TrueFav-Profiles';
const uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
const filename = new RegExp('^' + uuid + '\\.(?:profile|' + uuid + '\\.(?:data|views|searches))$');
const binary = 'application/octet-stream';
const jsonType = 'application/json; charset=UTF-8';
const drive = 'https://www.googleapis.com/drive/v3/files';
const upload = 'https://www.googleapis.com/upload/drive/v3/files';
const dropbox = 'https://api.dropboxapi.com/2/files/';
const content = 'https://content.dropboxapi.com/2/files/';

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Could not verify profile storage');
}

type Send = (url: string, init?: RequestInit) => Promise<Response>;

function transport(token: string, cancel?: AbortSignal): Send {
  check(typeof token === 'string' && /^[\x21-\x7e]{1,32768}$/.test(token));
  return async (url, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', 'Bearer ' + token);
    const timeout = AbortSignal.timeout(
      url.startsWith(upload) || url.startsWith(content) || url.includes('?alt=media') ? 120_000 : 20_000,
    );
    cancel?.throwIfAborted();
    const response = await fetch(url, {
      ...init,
      headers,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      signal: cancel ? AbortSignal.any([cancel, timeout]) : timeout,
    });
    if (response.status === 401) {
      throw new CloudUnauthorized(
        uiText(
          '保存先の認証が切れました。もう一度接続してください。',
          'Authorization expired. Reconnect to storage.',
        ),
      );
    }
    if (response.status === 403)
      throw new UserError(uiText('保存先へのアクセス許可が必要です。', 'Storage permission required.'));
    check(!response.redirected);
    return response;
  };
}

// Content-Length がない場合や圧縮されている場合も受信したバイト数で打ち切る。
async function readText(response: Response, max: number) {
  check(response.body);
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let text = '';
  try {
    check(Number(response.headers.get('Content-Length')) <= max);
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      max -= value.byteLength;
      check(max >= 0);
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function metadata(response: Response) {
  check(response.ok);
  return JSON.parse(await readText(response, 1024 * 1024));
}

function driveStore(send: Send): ProfileStore {
  const fields = 'id,name,mimeType,ownedByMe,shared,trashed,appProperties,parents,size';
  const appProperties = { truefavRole: 'profiles-v1' };
  const headers = { 'Content-Type': jsonType };

  function verify(item: Record<string, unknown>, parent: string, name: string) {
    check(
      isDriveId(item.id) &&
        item.id !== 'root' &&
        item.id !== parent &&
        item.name === name &&
        item.ownedByMe === true &&
        item.shared === false &&
        item.trashed === false &&
        item.mimeType === (parent === 'root' ? driveFolderType : binary) &&
        (item.appProperties as typeof appProperties | null)?.truefavRole === appProperties.truefavRole &&
        Array.isArray(item.parents) &&
        item.parents.length === 1 &&
        isDriveId(item.parents[0]) &&
        (parent === 'root' || item.parents[0] === parent),
    );
    return item.id;
  }

  async function find(parent: string, name?: string) {
    const query =
      "'" + parent + "' in parents and trashed = false" + (name ? " and name = '" + name + "'" : '');
    const params = new URLSearchParams({
      q: query,
      spaces: 'drive',
      pageSize: '500',
      fields: 'nextPageToken,incompleteSearch,files(' + fields + ')',
    });
    const items = new Map<string, string>();
    const pages = new Set<string>();
    for (;;) {
      const data = await metadata(await send(drive + '?' + params));
      check(!data.incompleteSearch && Array.isArray(data.files));
      for (const item of data.files) {
        if (!name && !filename.test(item.name)) continue;
        const id = verify(item, parent, name ?? item.name);
        // Drive は同じ名前の項目を複数作れる。書き込み先が曖昧なら中止する。
        check(!items.has(item.name));
        items.set(item.name, id);
      }
      const next = data.nextPageToken;
      if (!next) return items;
      check(typeof next === 'string' && !pages.has(next) && pages.size < 32);
      pages.add(next);
      params.set('pageToken', next);
    }
  }
  const lookup = async (parent: string, name: string) => (await find(parent, name)).get(name);
  const root = () => lookup('root', folder);

  async function createFolder() {
    const item = await metadata(
      await send(drive + '?ignoreDefaultVisibility=true&fields=' + fields, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: folder, mimeType: driveFolderType, parents: ['root'], appProperties }),
      }),
    );
    const id = verify(item, 'root', folder);
    await waitForDriveId(root, id);
    return id;
  }

  async function download(id: string) {
    const response = await send(drive + '/' + id + '?alt=media');
    check(response.status === 200);
    return readText(response, limit);
  }

  return {
    async list() {
      const parent = await root();
      return parent ? Array.from((await find(parent)).keys()) : [];
    },
    async read(name) {
      const parent = await root();
      const id = parent && (await lookup(parent, name));
      if (id) return download(id);
    },
    async write(name, data) {
      const parent = (await root()) ?? (await createFolder());
      const id = await lookup(parent, name);
      if (id && name.endsWith('.profile')) {
        check((await download(id)) === data);
        return;
      }

      // 大きなファイルでも新規作成・更新は同じ手順。Google のセッションだけに送る。
      const endpoint = upload + (id ? '/' + id : '');
      const body = new Blob([data], { type: binary });
      const start = await send(
        endpoint + '?uploadType=resumable&fields=' + fields + (id ? '' : '&ignoreDefaultVisibility=true'),
        {
          method: id ? 'PATCH' : 'POST',
          headers: {
            ...headers,
            'X-Upload-Content-Type': binary,
            'X-Upload-Content-Length': String(body.size),
          },
          body: JSON.stringify(id ? {} : { name, parents: [parent], mimeType: binary, appProperties }),
        },
      );
      check(start.ok);
      const session = new URL(start.headers.get('Location') ?? '');
      check(
        !session.username &&
          !session.password &&
          !session.hash &&
          session.origin + session.pathname === endpoint &&
          session.searchParams.get('uploadType') === 'resumable' &&
          session.searchParams.getAll('upload_id').length === 1 &&
          session.searchParams.get('upload_id'),
      );
      const saved = await metadata(
        await send(endpoint + session.search, {
          method: 'PUT',
          headers: { 'Content-Type': binary },
          body,
        }),
      );
      const result = verify(saved, parent, name);
      check(saved.size === String(body.size));
      if (id) check(result === id);
      else await waitForDriveId(() => lookup(parent, name), result);
    },
  };
}

function dropboxStore(send: Send): ProfileStore {
  const root = '/' + folder;
  function call(route: string, args: object) {
    return send(dropbox + route, {
      method: 'POST',
      headers: { 'Content-Type': jsonType },
      body: JSON.stringify(args),
    });
  }
  async function info(path: string) {
    const response = await call('get_metadata', { path, include_has_explicit_shared_members: true });
    if (response.status === 409) {
      const { error } = JSON.parse(await readText(response, 16384));
      check(error?.['.tag'] === 'path' && error.path?.['.tag'] === 'not_found');
      return;
    }
    return metadata(response);
  }

  function verify(item: Record<string, unknown>, path: string) {
    check(
      item.path_lower === path.toLowerCase() &&
        !item.sharing_info &&
        !item.shared_folder_id &&
        !item.has_explicit_shared_members &&
        typeof item.id === 'string' &&
        /^id:[\w-]+$/.test(item.id),
    );
    return item.id;
  }

  function file(item: Record<string, unknown>, name: string) {
    const id = verify(item, root + '/' + name);
    check(item.name === name && typeof item.rev === 'string' && /^[a-f0-9]+$/.test(item.rev));
    return { id, rev: item.rev };
  }

  async function directory(create: boolean) {
    let item = await info(root);
    if (item) check(item['.tag'] === 'folder');
    else {
      if (!create) return false;
      item = (await metadata(await call('create_folder_v2', { path: root, autorename: false }))).metadata;
    }
    verify(item, root);
    return true;
  }
  async function lookup(name: string) {
    const item = await info(root + '/' + name);
    if (!item) return;
    check(item['.tag'] === 'file');
    return file(item, name);
  }
  async function download(name: string, target: ReturnType<typeof file>) {
    const response = await send(content + 'download', {
      method: 'POST',
      headers: { 'Dropbox-API-Arg': JSON.stringify({ path: target.id }) },
    });
    check(response.status === 200);
    const saved = file(JSON.parse(response.headers.get('Dropbox-API-Result') ?? ''), name);
    check(saved.id === target.id && saved.rev === target.rev);
    return readText(response, limit);
  }

  return {
    async list() {
      if (!(await directory(false))) return [];
      const items = new Set<string>();
      const pages = new Set<string>();
      let cursor: string | undefined;
      for (;;) {
        const page = await metadata(
          cursor
            ? await call('list_folder/continue', { cursor })
            : await call('list_folder', {
                path: root,
                limit: 500,
                include_has_explicit_shared_members: true,
              }),
        );
        check(Array.isArray(page.entries));
        for (const item of page.entries) {
          if (!filename.test(item.name)) continue;
          check(item['.tag'] === 'file' && !items.has(item.name));
          file(item, item.name);
          items.add(item.name);
        }
        if (page.has_more === false) return Array.from(items);
        check(
          page.has_more === true &&
            typeof page.cursor === 'string' &&
            page.cursor &&
            !pages.has(page.cursor) &&
            pages.size < 32,
        );
        cursor = page.cursor;
        pages.add(page.cursor);
      }
    },
    async read(name) {
      if (!(await directory(false))) return;
      const target = await lookup(name);
      if (target) return download(name, target);
    },
    async write(name, data) {
      await directory(true);
      const target = await lookup(name);
      if (target && name.endsWith('.profile')) {
        check((await download(name, target)) === data);
        return;
      }
      const args = {
        path: root + '/' + name,
        mode: target ? { '.tag': 'update', update: target.rev } : 'add',
        autorename: false,
        strict_conflict: true,
        mute: true,
      };
      const body = new Blob([data], { type: binary });
      const result = await metadata(
        await send(content + 'upload', {
          method: 'POST',
          headers: { 'Dropbox-API-Arg': JSON.stringify(args), 'Content-Type': binary },
          body,
        }),
      );
      const saved = file(result, name);
      check(result.size === body.size && (!target || saved.id === target.id));
    },
  };
}

// 再認証は呼び出し元で行う。アカウントを切り替えても既存の保存先は切り替えない。
export function profileStore(
  account: CloudCredentials,
  signal?: AbortSignal,
  onSyncBytes?: (bytes: number) => void,
): ProfileStore {
  const send = transport(account.token, signal);
  check(account.provider === 'googledrive' || account.provider === 'dropbox');
  const store = account.provider === 'googledrive' ? driveStore(send) : dropboxStore(send);
  return {
    list: store.list,
    async read(name) {
      check(typeof name === 'string' && filename.test(name));
      return store.read(name);
    },
    async write(name, data) {
      check(typeof name === 'string' && filename.test(name) && typeof data === 'string');
      const bytes = data.length > limit ? undefined : new Blob([data]).size;
      if (bytes === undefined || bytes > limit)
        throw new UserError(
          uiText(
            '同期用ファイルが64 MiBを超えました。変更は端末に残っています。バックアップを取り、添付画像などを減らしてください。',
            'The sync file exceeds 64 MiB. Changes remain on this device. Back up the library before reducing attachments.',
          ),
        );
      if (name.endsWith('.data')) onSyncBytes?.(bytes);
      await store.write(name, data);
    },
  };
}
