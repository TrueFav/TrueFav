import { phixivAvailable } from '../src/lib/phixiv';
import { manageGrants } from './grants';
import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import type { D1Database, KVNamespace, RateLimit } from '@cloudflare/workers-types';
import { isLanguage, type Language } from './languages';
import { removedWithoutReport, reportResults, reports } from './change-status';
import {
  authorizeUrl,
  exchangeCode,
  openCloud,
  type CloudStore,
  type Provider,
  type Receipts,
} from './cloud';
import { shareDaysOptions, sharingExpiresAt, type ShareDays } from '../src/lib/mcp-duration';
import { parseRemoteIndex } from '../src/lib/mcp-remote-index';
import { openVerifiedCatalog, parseCatalog, verifyPage, type Catalog } from '../src/lib/mcp-catalog';
import {
  maxParts,
  openVerifiedSplitIndex,
  parseSplitIndex,
  parseSplitPart,
  splitDigest,
  type SplitIndex,
} from '../src/lib/mcp-split';

export type Env = {
  DB: D1Database;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER?: OAuthHelpers;
  AUTH_LIMIT: RateLimit;
  TOOL_LIMIT: RateLimit;
  ORIGIN: string;
  CLIENT_REDIRECTS: string;
  PUBLISHER_ORIGINS: string;
  GOOGLE_ID?: string;
  GOOGLE_SECRET?: string;
  DROPBOX_ID?: string;
  WRAPPING_KEY: string;
};

export type Connection = {
  id: string;
  encrypted: string;
  provider: Provider;
  digest: string | null;
  published: number;
  share_days: ShareDays;
  upload: string | null;
  pending_digest: string | null;
  part_mask: number;
  part_owners: string;
  part_checks: string;
  reuse_mask: number;
  snapshot_owner: string | null;
};

const minute = 60_000;
const day = 86_400_000;
const lifetime = 90 * day;
const cookie = '__Host-truefav-link';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export class Fault extends Error {
  constructor(public status: number) {
    super('Request rejected');
  }
}

export class LinkFailure extends Fault {
  constructor(
    status: number,
    readonly language?: Language,
    readonly cancelled = false,
  ) {
    super(status);
  }
}

export function requireValid(value: unknown, status = 400): asserts value {
  if (!value) throw new Fault(status);
}

function base64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
function token() {
  return base64(crypto.getRandomValues(new Uint8Array(32)));
}
async function hash(input: string) {
  return base64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(input))));
}
function secret(value: unknown) {
  requireValid(typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value));
  return value;
}

// 用途と接続先ごとに暗号文を束縛。D1から別アカウントの認証情報を移しても復号できない。
async function key(env: Env) {
  requireValid(/^[0-9a-f]{64}$/i.test(env.WRAPPING_KEY), 503);
  const raw = Uint8Array.from(env.WRAPPING_KEY.match(/../g)!, (c) => parseInt(c, 16));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env: Env, label: string, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(env.ORIGIN + ' ' + label) },
    await key(env),
    encoder.encode(text),
  );
  return base64(new Uint8Array([...iv, ...new Uint8Array(payload)]));
}
async function unseal(env: Env, label: string, box: string) {
  const bytes = Uint8Array.from(atob(box.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  const payload = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: encoder.encode(env.ORIGIN + ' ' + label) },
    await key(env),
    bytes.slice(12),
  );
  return decoder.decode(payload);
}

function config(env: Env, provider: Provider) {
  const clientId = provider === 'google' ? env.GOOGLE_ID : env.DROPBOX_ID;
  const clientSecret = provider === 'google' ? env.GOOGLE_SECRET : '';
  requireValid(clientId && (provider === 'dropbox' || clientSecret), 503);
  return { clientId, clientSecret: clientSecret ?? '', redirectUri: env.ORIGIN + '/callback/' + provider };
}

function linkCookie(value: string) {
  return cookie + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + (value ? 600 : 0);
}

// クラウド認証を開始したブラウザと、共有を設定するTrueFavの端末を別々に確認する。
export async function connect(env: Env, url: URL, provider: Provider, language: Language) {
  const state = token(),
    verifier = token(),
    challenge = secret(url.searchParams.get('challenge'));
  const to = authorizeUrl(provider, config(env, provider), state, await hash(verifier));
  // 戻り先のURLは受け取らない。接続開始時の選択だけを認証済みのCookieで引き継ぐ。
  const androidReturn = url.searchParams.getAll('returnTo').join(',') === 'android';
  const box = await seal(
    env,
    'link ' + provider,
    JSON.stringify({ state, verifier, challenge, until: Date.now() + 10 * minute, language, androidReturn }),
  );
  return new Response(null, { status: 302, headers: { Location: to, 'Set-Cookie': linkCookie(box) } });
}

export async function callback(env: Env, request: Request, provider: Provider) {
  const url = new URL(request.url);
  const box = request.headers
    .get('Cookie')
    ?.split(/;\s*/)
    .find((v) => v.startsWith(cookie + '='))
    ?.slice(cookie.length + 1);
  requireValid(box, 403);
  const flow = await unseal(env, 'link ' + provider, box)
    .then(JSON.parse)
    .catch(() => null);
  requireValid(flow && flow.until > Date.now() && flow.state === url.searchParams.get('state'), 403);
  // 言語を引き継ぐのはこの認証中だけ。旧版で開始した場合はブラウザの言語で表示する。
  const language = isLanguage(flow.language) ? flow.language : undefined;
  if (url.searchParams.has('error'))
    throw new LinkFailure(400, language, url.searchParams.get('error') === 'access_denied');
  try {
    const code = url.searchParams.get('code');
    requireValid(code && code.length <= 8192);
    const refresh = await exchangeCode(provider, config(env, provider), code, flow.verifier);
    const id = crypto.randomUUID(),
      pair = token(),
      expires = Date.now() + 10 * minute;
    const encrypted = await seal(env, provider + ' ' + id, refresh);
    await env.DB.prepare(
      'INSERT INTO connections(id,provider,encrypted,pair,challenge,pair_until,active_until) VALUES (?,?,?,?,?,?,?)',
    )
      .bind(id, provider, encrypted, await hash(pair), flow.challenge, expires, expires)
      .run();
    return { pair, cookie: linkCookie(''), language, androidReturn: flow.androidReturn === true };
  } catch (error) {
    throw new LinkFailure(
      error instanceof Fault ? error.status : error instanceof SyntaxError ? 400 : 503,
      language,
    );
  }
}

// 本文をサーバーに残さず、接続と用途を区別する。読み取り時の版を依頼の受領証には使わない。
export function receipts(env: Env, row: Connection, purpose: 'inbox' | 'memo-read'): Receipts {
  const label = purpose + ' ' + row.id;
  return {
    issue: async (text) => seal(env, label, await hash(text)),
    verify: async (text, receipt) =>
      (await unseal(env, label, receipt).catch(() => null)) === (await hash(text)),
  };
}

export function cloud(env: Env, row: Connection) {
  return unseal(env, row.provider + ' ' + row.id, row.encrypted).then((refresh) =>
    openCloud(row.provider, config(env, row.provider), refresh, row.id, receipts(env, row, 'inbox')),
  );
}

export async function consumeInvite(env: Env, invite: string) {
  const fingerprint = await hash(secret(invite));
  const now = Date.now();
  const row = await env.DB.prepare(
    'UPDATE connections SET invite=NULL,invite_until=NULL WHERE invite=? AND invite_until>? AND active_until>? AND digest IS NOT NULL AND published + share_days * ? > ? RETURNING id',
  )
    .bind(fingerprint, now, now, day, now)
    .first<{ id: string }>();
  requireValid(row, 403);
  return row.id;
}

function requireCurrent(row: Connection) {
  requireValid(
    row.digest && sharingExpiresAt({ updatedAt: row.published, shareDays: row.share_days }) > Date.now(),
    409,
  );
}
export async function lookup(env: Env, id: string) {
  const row = await env.DB.prepare('SELECT * FROM connections WHERE id=? AND active_until>?')
    .bind(id, Date.now())
    .first<Connection>();
  requireValid(row, 401);
  requireCurrent(row);
  return row;
}

// OAuthの許可が残っていても、停止・更新中・期限切れ・クラウドで直接編集されたデータを読ませない。
export async function currentSnapshot(env: Env, row: Connection, text: string | null) {
  requireValid(text && (await hash(text)) === row.digest, 409);
  requireValid((await lookup(env, row.id)).digest === row.digest, 409);
  return text;
}

function owners(row: Connection) {
  return JSON.parse(row.part_owners) as Record<number, string>;
}

type UploadIndex = SplitIndex | Catalog;

// 詳細は従来どおり0～7、索引ページは8～15。詳細のないページもあるため、
// 必要な番号はファイル数から推測せず、検証した目次から毎回求める。
function requiredParts(index: UploadIndex) {
  if (index.version === 2) return index.parts.map((_, part) => part);
  const details = index.pages.flatMap((page, part) => (page.detail ? [part] : []));
  return details.concat(index.pages.map((_, page) => page + maxParts));
}

function partMask(parts: number[]) {
  return parts.reduce((mask, part) => mask | (1 << part), 0);
}

// parseSplitPart が照合する権限・順序・記事対象・抜粋と詳細のハッシュを束ねる。
// タイトルなど索引だけの変更は再送不要。カードのタグや共有対象は毎回 parseSplitIndex で検証する。
function partKey(index: UploadIndex, part: number) {
  if (index.version === 3) {
    // 索引ページは絞り込み条件・集計・ファイルのハッシュすべての一致が必要。
    // 詳細の照合値はページ検査時に索引から再計算するので、タイトルの変更に影響されない。
    const page = index.pages[part % maxParts];
    const input = part >= maxParts ? page : [page.detail, page.binding];
    return hash(JSON.stringify([3, part, index.scope, index.details, input]));
  }
  const rows = [];
  for (const row of index.items) {
    if (row.part === part)
      rows.push([
        row.id,
        row.kind,
        row.url,
        row.textTruncated ? row.text : null,
        row.memoTruncated ? row.memo : null,
      ]);
  }
  return hash(JSON.stringify([1, part, index.parts[part], index.scope, index.details, rows]));
}

type PartChecks = Record<number, { key: string; stamp: string }>;
function fileStamp(owner: string, revision: string) {
  return hash(JSON.stringify([owner, revision]));
}

// 開始時と確定直前の両方で、同じ専用ファイルか、クラウド上の版が変わっていないかを確認。
// 版が取得できない場合や欠落時は再送する。差し替えられた別IDは上書きもしない。
async function unchangedParts(
  store: CloudStore,
  row: Connection,
  candidates: number[],
  checks: PartChecks,
  final = false,
) {
  const refs = owners(row);
  let files = await store.inspectParts(candidates);
  // 確定直前に新しいファイルがまだ見えない場合だけ、全件を再照合する。別IDなら待たない。
  if (final) {
    for (const delay of [150, 450]) {
      if (files.size === candidates.length) break;
      for (const [part, file] of files) requireValid(file.owner === refs[part], 409);
      await new Promise((resolve) => setTimeout(resolve, delay));
      files = await store.inspectParts(candidates);
    }
  }
  const unchanged: number[] = [];
  for (const part of candidates) {
    const file = files.get(part);
    if (!file) continue;
    requireValid(file.owner === refs[part], 409);
    // Drive がチェックサムを返さない場合のみ、IDを照合したファイルを1件ずつ読み直す。
    let revision = file.revision;
    if (!revision && row.provider === 'google')
      revision = 'sha256:' + (await splitDigest(await store.readPart(part, file.owner)));
    if (revision && (await fileStamp(file.owner, revision)) === checks[part].stamp) unchanged.push(part);
  }
  return unchanged;
}

async function reusableParts(store: CloudStore, row: Connection, index: UploadIndex) {
  const checks: PartChecks = JSON.parse(row.part_checks);
  const candidates: number[] = [];
  for (const part of requiredParts(index)) {
    if (checks[part]?.key && (await partKey(index, part)) === checks[part].key) candidates.push(part);
  }
  return unchangedParts(store, row, candidates, checks);
}

export async function currentPart(
  env: Env,
  row: Connection,
  store: CloudStore,
  part: number,
  expected: string,
) {
  requireValid(Number.isInteger(part) && part >= 0 && part < maxParts, 409);
  const owner = owners(row)[part];
  requireValid(owner, 409);
  const text = await store.readPart(part, owner);
  requireValid((await splitDigest(text)) === expected, 409);
  requireValid((await lookup(env, row.id)).digest === row.digest, 409);
  return text;
}

// 対象ページをまとめて照合する。途中で共有が止まった場合も部分的な結果は返さない。
export async function currentPages(
  env: Env,
  row: Connection,
  store: CloudStore,
  pages: number[],
  expected: string[],
) {
  requireValid(expected.length <= maxParts && new Set(pages).size === pages.length, 409);
  const slots = pages.map((page) => {
    requireValid(Number.isInteger(page) && page >= 0 && page < expected.length, 409);
    return page + maxParts;
  });
  const files = await store.readParts(owners(row), slots);
  const result = new Map<number, string>();
  for (const page of pages) {
    const text = files.get(page + maxParts);
    requireValid(text && (await splitDigest(text)) === expected[page], 409);
    result.set(page, text);
  }
  requireValid((await lookup(env, row.id)).digest === row.digest, 409);
  return result;
}

// 前回の共有より分割数を減らした時も、管理していたファイルだけを片付ける。
async function trimParts(store: CloudStore, row: Connection, keepMask: number) {
  const refs = owners(row);
  const removed = Object.keys(refs)
    .map(Number)
    .filter((part) => !(keepMask & (1 << part)));
  if (removed.length) {
    await store.clearParts(refs, removed).catch(() => {
      throw new Fault(409);
    });
    for (const part of removed) delete refs[part];
  }
  return JSON.stringify(refs);
}

async function commit(env: Env, row: Connection, digest: string, mask: number, owner = row.snapshot_owner) {
  const published = Date.now();
  // 通常形式は転送中の索引を記録する必要がない。従来どおり2回の書き込みで更新する。
  requireValid(
    await env.DB.prepare(
      `UPDATE connections SET digest=?,published=?,active_until=?,snapshot_owner=?,upload=NULL,
        part_owners=CASE WHEN pending_digest IS NULL THEN '{}' ELSE part_owners END,pending_digest=NULL,part_mask=0,reuse_mask=0
       WHERE id=? AND upload=? AND active_until>? AND pending_digest IS ? AND part_mask=? RETURNING id`,
    )
      .bind(
        digest,
        published,
        published + lifetime,
        owner,
        row.id,
        row.upload,
        published,
        row.pending_digest,
        mask,
      )
      .first(),
    409,
  );
  return Response.json({ ok: true });
}

async function beginPublish(
  env: Env,
  previous: Connection,
  body: string,
  split: boolean,
  allowReuse: boolean,
) {
  // 古い共有を先に失効させる。送信中に休止・解除・別の更新があれば確定しない。
  const upload = token();
  const row = await env.DB.prepare(
    `UPDATE connections SET digest=NULL,pending_digest=NULL,part_mask=0,reuse_mask=0,part_checks='{}',upload=?
     WHERE id=? AND active_until>? AND digest IS ? AND upload IS ? AND published IS ? RETURNING *`,
  )
    .bind(await hash(upload), previous.id, Date.now(), previous.digest, previous.upload, previous.published)
    .first<Connection>();
  requireValid(row, 409);
  let index: UploadIndex | undefined;
  try {
    if (split) index = JSON.parse(body)?.version === 3 ? parseCatalog(body) : parseSplitIndex(body);
    else parseRemoteIndex(body);
  } catch {
    throw new Fault(400);
  }
  const store = await cloud(env, row);
  const refs = await trimParts(store, row, index ? partMask(requiredParts(index)) : 0);
  const reuse =
    allowReuse &&
    index &&
    previous.digest &&
    !previous.upload &&
    sharingExpiresAt({ updatedAt: previous.published, shareDays: previous.share_days }) > Date.now()
      ? await reusableParts(store, previous, index)
      : [];
  const mask = partMask(reuse);
  const checks: PartChecks = JSON.parse(previous.part_checks);
  const retained = JSON.stringify(Object.fromEntries(reuse.map((part) => [part, checks[part]])));
  // 分割保存では目次の初回作成時にも、カードを送信する前にファイルIDだけを確定する。
  const reserve = async (ref: string) => {
    requireValid(
      await env.DB.prepare(
        'UPDATE connections SET snapshot_owner=? WHERE id=? AND upload=? AND active_until>? AND snapshot_owner IS ? RETURNING id',
      )
        .bind(ref, row.id, row.upload, Date.now(), row.snapshot_owner)
        .first(),
      409,
    );
  };
  const owner = await store.write(body, row.snapshot_owner, split ? reserve : undefined);
  const digest = await hash(body);
  try {
    if (!split) return await commit(env, row, digest, 0, owner);
    requireValid(
      await env.DB.prepare(
        `UPDATE connections SET pending_digest=?,snapshot_owner=?,part_owners=?,part_checks=?,part_mask=?,reuse_mask=?
         WHERE id=? AND upload=? AND active_until>? RETURNING id`,
      )
        .bind(digest, owner, refs, retained, mask, mask, row.id, row.upload, Date.now())
        .first(),
      409,
    );
    return Response.json({ ok: true, upload, ...(allowReuse && { reuse }) });
  } catch (error) {
    if (!split && error instanceof Fault && row.snapshot_owner !== null && owner !== row.snapshot_owner)
      await store.clear(owner).catch(() => {});
    throw error;
  }
}

// ページは目次の情報を一から再計算して照合する。詳細は、同じ転送で検証または
// 再利用を確認済みのページだけを読み、そのページ内の0番として検証する。
async function verifyUpload(
  store: CloudStore,
  row: Connection,
  index: UploadIndex,
  part: number,
  body: string,
) {
  if (index.version === 3 && part >= maxParts) {
    try {
      await verifyPage(index, part - maxParts, body);
    } catch {
      throw new Fault(400);
    }
    return;
  }
  let page: SplitIndex, local: number;
  if (index.version === 3) {
    const slot = maxParts + part;
    const owner = owners(row)[slot];
    requireValid(owner && row.part_mask & (1 << slot), 409);
    const text = await store.readPart(slot, owner);
    requireValid((await splitDigest(text)) === index.pages[part].hash, 409);
    page = openVerifiedSplitIndex(text);
    local = 0;
  } else {
    page = index;
    local = part;
  }
  requireValid((await splitDigest(body)) === page.parts[local]);
  try {
    parseSplitPart(body, page, local);
  } catch {
    throw new Fault(400);
  }
}

async function continuePublish(env: Env, row: Connection, request: Request, action: string, body: string) {
  const proof = secret(request.headers.get('X-TrueFav-Upload'));
  requireValid(row.upload && row.pending_digest && !row.digest && (await hash(proof)) === row.upload, 409);
  const store = await cloud(env, row);
  const text = await store.read(row.snapshot_owner);
  requireValid(text && (await hash(text)) === row.pending_digest, 409);
  const parsed = JSON.parse(text);
  const index = parsed.version === 3 ? openVerifiedCatalog(parsed) : openVerifiedSplitIndex(parsed);
  const slots = requiredParts(index);
  if (action === 'split-finish') {
    const mask = partMask(slots);
    requireValid(row.part_mask === mask, 409);
    const checks: PartChecks = JSON.parse(row.part_checks);
    // 目次だけで回答できる集計でも、転送中のページの改変を見落とさない。
    const parts = slots.filter(
      (part) => row.reuse_mask & (1 << part) || (index.version === 3 && checks[part]?.stamp),
    );
    if (parts.length) {
      const unchanged = await unchangedParts(store, row, parts, checks, true);
      requireValid(unchanged.length === parts.length, 409);
    }
    return commit(env, row, row.pending_digest, mask);
  }
  const match = action.match(/^split-part\/(\d|1[0-5])$/);
  requireValid(match && slots.includes(Number(match[1])));
  const part = Number(match[1]);
  requireValid(!(row.reuse_mask & (1 << part)), 409);
  await verifyUpload(store, row, index, part, body);
  if (row.part_mask & (1 << part)) {
    // 端末が応答を失った場合も内容とクラウド上の版を再検査し、二重に書き込まない。
    const checks: PartChecks = JSON.parse(row.part_checks);
    if (checks[part]?.stamp) {
      requireValid((await unchangedParts(store, row, [part], checks, true)).length === 1, 409);
      return Response.json({ ok: true });
    }
  }
  const previous = owners(row)[part];
  const path = '$."' + part + '"';
  // IDを先に記録しておけば本文の転送が中断しても同じ接続で再送・削除できる。
  // この段階では受信済みにしない。休止・解除・競合した古い送信も拒否する。
  const { owner: ref, revision } = await store.writePart(part, body, previous, async (owner) => {
    requireValid(
      await env.DB.prepare(
        `UPDATE connections SET part_owners=json_set(part_owners,?,?)
         WHERE id=? AND upload=? AND pending_digest=? AND active_until>? AND json_extract(part_owners,?) IS ? RETURNING id`,
      )
        .bind(path, owner, row.id, row.upload, row.pending_digest, Date.now(), path, previous ?? null)
        .first(),
      409,
    );
  });
  const check = revision ? { key: await partKey(index, part), stamp: await fileStamp(ref, revision) } : null;
  // 並列送信でも既存の番号と照合値を上書きしない。
  const accepted = await env.DB.prepare(
    `UPDATE connections SET part_mask=part_mask|?,part_checks=json_set(part_checks,?,json(?))
     WHERE id=? AND upload=? AND pending_digest=? AND active_until>? AND json_extract(part_owners,?)=? RETURNING id`,
  )
    .bind(
      1 << part,
      path,
      JSON.stringify(check),
      row.id,
      row.upload,
      row.pending_digest,
      Date.now(),
      path,
      ref,
    )
    .first();
  requireValid(accepted, 409);
  return Response.json({ ok: true });
}

export async function publisher(
  env: Env,
  request: Request,
  action: string,
  body: string,
  oauth: () => OAuthHelpers,
) {
  requireValid(request.method === 'POST', 405);
  requireValid(request.headers.get('Content-Type')?.split(';')[0].trim() === 'application/json', 415);
  if (action === 'capabilities')
    return Response.json({
      shareDays: shareDaysOptions,
      split: 2,
      compact: true,
      reuse: true,
      paged: true,
      settings: true,
      checkOnly: true,
      shareSource: true,
      longChecklist: true,
      grantManagement: true,
      ...(phixivAvailable && { phixiv: true, phixivImages: true, phixivPerWork: true }),
    });
  // 旧版はpairの未知のフィールドを無視するため、延長には別の経路を使う。
  // 再送やAIへの認可では共有期間を変更しない。
  if (action === 'pair' || action === 'pair-extended') {
    const input = JSON.parse(body);
    requireValid(input && typeof input === 'object' && !Array.isArray(input));
    const { code, verifier, shareDays } = input;
    const extended = action === 'pair-extended';
    requireValid(
      extended ? shareDays !== 7 && shareDaysOptions.includes(shareDays) : shareDays === undefined,
    );
    const bearer = token();
    const paired = await env.DB.prepare(
      "UPDATE connections SET publisher=?,pair=NULL,challenge=NULL,pair_until=NULL,active_until=?,share_days=?,snapshot_owner='' WHERE pair=? AND challenge=? AND pair_until>? RETURNING id",
    )
      .bind(
        await hash(bearer),
        Date.now() + lifetime,
        extended ? shareDays : 7,
        await hash(secret(code)),
        await hash(secret(verifier)),
        Date.now(),
      )
      .first();
    requireValid(paired, 403);
    return Response.json({ token: bearer, ...(extended && { shareDays }) });
  }
  const bearer = request.headers.get('Authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1];
  requireValid(bearer, 401);
  const fingerprint = await hash(bearer);
  // 解除は外部通信より先に確定。通信障害で再度押しても解除済みなら成功にする。
  if (action === 'disconnect') {
    const row = await env.DB.prepare('DELETE FROM connections WHERE publisher=? RETURNING *')
      .bind(fingerprint)
      .first<Connection>();
    const cleared = row
      ? await cloud(env, row)
          .then(async (store) => {
            const results = await Promise.allSettled([
              store.clear(row.snapshot_owner),
              trimParts(store, row, 0),
            ]);
            requireValid(results.every((r) => r.status === 'fulfilled'));

            // 作成直後に応答を失うと、IDを記録できなかった索引や詳細が残る。
            // 同名だけでは削除せず、残っていれば端末に手動確認を促す。
            const slots = Array.from({ length: maxParts * 2 }, (_, i) => i);
            return (await store.inspectParts(slots)).size === 0;
          })
          .catch(() => false)
      : false;
    return Response.json({ ok: true, cleared });
  }
  const row = await env.DB.prepare('SELECT * FROM connections WHERE publisher=? AND active_until>?')
    .bind(fingerprint, Date.now())
    .first<Connection>();
  requireValid(row, 401);
  // 接続元の所有者による管理操作。共有が休止中でも解除には応じる。
  if (action === 'grants' || action === 'revoke-grant') {
    const result = await manageGrants(oauth(), row.id, action, JSON.parse(body), {
      seal: (label, value) => seal(env, label, value),
      open: (label, value) => unseal(env, label, value).catch(() => undefined),
    });
    requireValid(result);
    return Response.json(result);
  }
  if (action === 'suspend' || action === 'settings') {
    // 新しい期間を単独で適用すると、期限切れの索引まで再公開しかねない。
    // 同じ更新で索引・転送・未使用の招待を無効にし、新しい索引の確定を待つ。
    let days = row.share_days;
    if (action === 'settings') {
      const input = JSON.parse(body);
      requireValid(
        input &&
          typeof input === 'object' &&
          Object.keys(input).length === 1 &&
          shareDaysOptions.includes(input.shareDays),
      );
      days = input.shareDays;
    }
    const changed = await env.DB.prepare(
      "UPDATE connections SET digest=NULL,upload=NULL,pending_digest=NULL,part_mask=0,reuse_mask=0,part_checks='{}',invite=NULL,invite_until=NULL,share_days=COALESCE(?,share_days) WHERE id=? AND active_until>? RETURNING id",
    )
      .bind(action === 'settings' ? days : null, row.id, Date.now())
      .first();
    requireValid(changed, 409);
    return Response.json({ ok: true, ...(action === 'settings' && { shareDays: days }) });
  }
  if (action === 'publish' || action === 'split-start')
    return beginPublish(
      env,
      row,
      body,
      action === 'split-start',
      request.headers.get('X-TrueFav-Reuse') === '1',
    );
  if (action === 'split-finish' || action.startsWith('split-part/'))
    return continuePublish(env, row, request, action, body);
  requireCurrent(row);
  if (action === 'invite') {
    const code = token();
    await env.DB.prepare('UPDATE connections SET invite=?,invite_until=? WHERE id=?')
      .bind(await hash(code), Date.now() + 10 * minute, row.id)
      .run();
    return Response.json({ code });
  }
  if (action === 'pending') {
    const { id, clock, verify } = JSON.parse(body);
    // 端末の時計が遅れていても、設定以前の依頼に遡って同意を適用しない。
    if (clock === true) return Response.json({ serverTime: Date.now() });
    requireValid(
      id === undefined ||
        (typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)),
    );
    const verified = verify === true ? new Set<string>() : undefined;
    const versionVerified: Record<string, string> = {};
    const rows = await (await cloud(env, row)).pending(id, verified, versionVerified);
    return Response.json({
      rows,
      supportsStatus: true,
      ...(verified && {
        verified: [...verified],
        versionVerified,
        serverTime: Date.now(),
      }),
    });
  }
  if (action === 'report') {
    const results = reports(body);
    requireValid(results);
    await reportResults(env.DB, row.id, results);
    return Response.json({ ok: true });
  }
  if (action === 'remove') {
    const { id } = JSON.parse(body);
    requireValid(typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id));
    await (await cloud(env, row)).remove(id);
    await removedWithoutReport(env.DB, row.id, id);
    return Response.json({ ok: true });
  }
  throw new Fault(404);
}
