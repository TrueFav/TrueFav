import { type ArticleBody, type ArticleIndex } from '../lib/article-search';
import { type CloudProvider } from '../lib/cloud-auth';
import { tagGroups, type ArticleMatch } from '../lib/query';
import { type SyncState } from '../lib/sync';
import type { Favorite, Query, Settings } from '../lib/types';
import { DEFAULT_SETTINGS } from '../lib/types';
import { isWebApp } from '../lib/web-auth';

// 画面で使うデータ。ここを書き換えただけでは端末に保存されない。
// 開いたままの編集画面も最新の一覧を参照できるよう、各画面でこのオブジェクトを共有する。
export const library = {
  posts: [] as Favorite[],
  trash: [] as Favorite[],

  settings: { ...DEFAULT_SETTINGS } as Settings,
  sync: { status: 'local' } as SyncState,
  revisitSites: [] as string[],

  // カードの一覧が変わると、タグの集計と投稿・リンク先の対応も変わる。
  groups: tagGroups([]),
  relations: new Map<string, Favorite[]>(),

  // indexes は端末にある記事の索引。bodyHits は今回の本文検索で一致した箇所だけを持つ。
  indexes: new Map<string, ArticleIndex>(),
  bodyHits: new Map<string, ArticleMatch>(),
  searched: '',

  loadFailed: false,
  transferring: false,
};

export interface LibraryView {
  startGuide?(): HTMLElement;
  refresh(): Promise<void>;
  render(): void;
  renderGrid(): void;
}

function defaultQuery(): Query {
  return { text: '', tags: [], kind: 'all', sort: 'saved-desc' };
}

export let query = defaultQuery();

export function resetQuery() {
  query = defaultQuery();
}

export const selected = new Set<string>();

// 再描画や絞り込みで画面から外れたフォームも、編集中は保持して認証画面への移動を防ぐ。
export const memoEditors = new Map<string, HTMLFormElement>();

// デモ用の本文は、利用者の保存データと混ざらないようにメモリ内だけに置く。
export const sampleBodies = new Map<string, ArticleBody>();

// 単体のデモ HTML には、Web 版の共有やログイン機能を表示しない。
export const standaloneDemo = document.documentElement.dataset.demo === 'true';
export const isDemo = standaloneDemo || new URLSearchParams(location.search).get('demo') === '1';
export const web = isWebApp() && !standaloneDemo;

export const providerNames: Record<CloudProvider, string> = {
  remotestorage: 'remoteStorage',
  googledrive: 'Google Drive',
  dropbox: 'Dropbox',
};
