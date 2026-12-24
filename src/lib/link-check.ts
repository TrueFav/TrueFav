import type { Favorite } from './types';
import { isManualOnlyUrl } from './domain-tags';
import { isFileService } from './file-links';

export type LinkVerdict = 'ok' | 'broken' | 'unknown';
export type LinkResult = { verdict: LinkVerdict; code: number; at: number };

export const WEEK = 7 * 86400_000;

// 問い合わせるのはカードに保存された URL だけ。
// 本文のリンクや画像、転送先をたどらず、外部の確認サービスも使わない。
export function checkTarget(value: string, automatic = false): URL | undefined {
  // 共有リンクは認証が必要なことがある。定期確認だけでリンク先にアクセスしない。
  if (automatic && isFileService(value)) return;
  if (value.length > 8192 || !/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) return;

  try {
    const url = new URL(value);
    if (
      url.username ||
      url.password ||
      url.port ||
      url.hostname.endsWith('.') ||
      !/^[a-z0-9.-]+\.[a-z][a-z0-9-]+$/i.test(url.hostname) ||
      /(?:^|\.)(localhost|local|internal|intranet|home|lan|corp|invalid|test|example|onion|arpa)$/i.test(
        url.hostname,
      ) ||
      isManualOnlyUrl(url.href)
    )
      return;

    // 定期確認では HTTPS に限定し、検索条件などを含む URL は送信しない。
    if (automatic && (url.protocol !== 'https:' || url.search)) return;
    url.hash = '';
    return url;
  } catch {
    return;
  }
}

// アクセス制限や一時的な障害をリンク切れと誤判定しないよう、404 と 410 だけを候補にする。
export function classify(code: number): LinkVerdict {
  if (code === 404 || code === 410) return 'broken';
  return code >= 200 && code < 300 ? 'ok' : 'unknown';
}

// 不明の理由だけを細分化し、以前の確認記録やリンク切れの絞り込みは変えない。
export function linkIssue(code: number) {
  if (code === 410) return 'gone';
  if (code === 404) return 'notFound';
  if ([401, 403, 407, 451].includes(code)) return 'restricted';
  if (code === 429) return 'limited';
  if (code === 408 || (code >= 500 && code < 600)) return 'temporary';
  if (code === 405) return 'unsupported';
  if (code === 0) return 'unreadable';
}

export async function probe(
  value: string,
  signal: AbortSignal,
  timeout = 9000,
): Promise<LinkResult | undefined> {
  const url = checkTarget(value);
  if (!url || signal.aborted) return;

  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(stop, timeout);

  let code = 0;
  try {
    const response = await fetch(url.href, {
      method: 'HEAD',
      credentials: 'omit',
      redirect: 'manual',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    if (!response.redirected && !controller.signal.aborted) code = response.status;
  } catch {
    // 通信エラーや時間切れ、ブラウザの制限で応答が読めない場合は判定を保留する。
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }

  // 利用者が中止した場合は結果を返さず、以前の判定を残す。
  if (!signal.aborted) return { code, verdict: classify(code), at: Date.now() };
}

export type Target = Pick<Favorite, 'id' | 'url' | 'trashedAt' | 'deletedAt'>;

// 定期確認では、選択したサイトにある未確認または前回から1週間を過ぎたカードだけを扱う。
export function planChecks(
  items: readonly Target[],
  due?: { results: Map<string, LinkResult>; origins: Set<string>; now: number },
) {
  const plan = new Map<string, string[]>();

  for (const item of items) {
    if (item.trashedAt || item.deletedAt) continue;
    const url = checkTarget(item.url, !!due);
    if (
      !url ||
      (due && (!due.origins.has(url.origin) || (due.results.get(item.id)?.at ?? 0) > due.now - WEEK))
    )
      continue;

    // 同じ URL を持つカードはまとめ、問い合わせを1回に抑える。
    if (plan.has(url.href)) plan.get(url.href)!.push(item.id);
    else plan.set(url.href, [item.id]);
  }

  return plan;
}

function pause(signal: AbortSignal, ms: number) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

// URL を1件ずつ確認する。拒否や混雑、サーバー障害などで応答を確認できなかったら、
// そのサイトへの問い合わせは今回の処理が終わるまで休む。
export async function runChecks(
  plan: Map<string, string[]>,
  signal: AbortSignal,
  keep: (ids: string[], value: LinkResult) => Promise<void>,
  active: (id: string) => boolean,
  delay = 1100,
) {
  const paused = new Set<string>();
  let first = true;

  for (const [url, ids] of plan) {
    if (signal.aborted) break;
    const origin = new URL(url).origin;
    if (paused.has(origin) || !ids.some(active)) continue;

    // 待ち時間にカードが削除されたり、確認が中止されたりすることもある。
    if (!first) await pause(signal, delay);
    if (signal.aborted) break;
    if (!ids.some(active)) continue;
    first = false;

    const result = await probe(url, signal);
    if (!result || signal.aborted) break;
    if ([0, 401, 403, 429].includes(result.code) || result.code >= 500) paused.add(origin);
    await keep(ids.filter(active), result);
  }
}

// 判定と日時はカード ID と一緒に、端末内の別のデータベースに記録する。
// バックアップ、同期、MCP の共有対象には含めない。
async function local<T>(work: (store: IDBObjectStore) => () => T): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('truefav-link-checks', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('checks');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('checks', 'readwrite');
      tx.onabort = () => reject(tx.error);
      const read = work(tx.objectStore('checks'));
      tx.oncomplete = () => resolve(read());
    });
  } finally {
    db.close();
  }
}

export function loadChecks(active: Set<string>) {
  return local((store) => {
    const results = new Map<string, LinkResult>();
    const keys = store.getAllKeys(),
      values = store.getAll();

    // ライブラリに残っていないカードの結果は、読み込み時に片付ける。
    values.onsuccess = () => {
      values.result.forEach((result, i) => {
        const key = String(keys.result[i]);
        if (!active.has(key)) store.delete(key);
        else results.set(key, result);
      });
    };

    return () => results;
  });
}

export function writeChecks(ids: string[], value: LinkResult) {
  return local((store) => {
    for (const id of ids) store.put(value, id);
    return () => undefined;
  });
}

export function clearChecks() {
  return local((store) => {
    store.clear();
    return () => undefined;
  });
}
