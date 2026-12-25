import { isNoteUrl } from './note-url';
import { detailTarget } from './card-detail-target';
import { detailVisit, isDetailVisit, type DetailVisit } from './library-visit';
import { sidePanelCandidates, type SidePanelMode } from './side-panel';
import type { Favorite } from './types';
import type { SearchLink } from './quick-search';
import { quickCardSearch } from './quick-card-search';

// 解除のたびに変わるsessionも照合し、同じ一覧を開き直しても以前の選択を復活させない。
export type OpenLibrary = { id: string; name: string; session: string };
export type ProfileQuery = {
  text: string;
  mode: SidePanelMode;
  tag?: string;
  page?: number;
  showPins?: boolean;
  withDetails?: boolean;
};
export type ProfileResults = {
  links: (SearchLink & { id?: string; pinned?: boolean; note?: boolean })[];
  tags: string[];
  total: number;
};
export type ProfileRequest =
  | { kind: 'query'; query: ProfileQuery }
  | { kind: 'focus'; text?: string; note?: string; detail?: DetailVisit }
  | { kind: 'pin'; id: string; enabled: boolean }
  | { kind: 'check' };
export type ProfileResponse = { ok: boolean; results?: ProfileResults };
export type Availability = { closed: string } | { open: OpenLibrary } | { changed: string } | 'discover';
export const discovery = () => new BroadcastChannel('truefav:profile-search');
export const searchChannel = (session: string) => new BroadcastChannel('truefav:profile-search:' + session);

export function isLibrarySession(value: unknown): value is Pick<OpenLibrary, 'session' | 'id'> {
  if (!value || typeof value !== 'object') return false;
  const valid = (id: unknown) =>
    typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
  return 'session' in value && valid(value.session) && 'id' in value && valid(value.id);
}

// 検索対象の一覧で絞り込みを終え、表示に使う情報だけを拡張内に返す。
// クイック検索ではタグも渡さない。メインの固定リンク、閲覧順位、検索履歴を使わない。
export function profileLinks(
  posts: readonly Favorite[],
  query: ProfileQuery,
  pins: readonly string[] = [],
): ProfileResults {
  const quick = query.page === undefined;
  const start = (query.page ?? 0) * 50;
  if (!Number.isSafeInteger(start) || start < 0 || query.text.length > 512) throw Error('Invalid search');
  if (quick && query.withDetails) return { ...quickCardSearch(posts, query.text, pins), tags: [] };
  const result = sidePanelCandidates(
    posts,
    { mode: query.mode, tag: query.tag },
    {
      query: query.text,
      suggestSimilar: quick,
      links: quick || query.showPins !== false ? pins : [],
      pinnedNotes: !quick && query.showPins !== false,
      limit: quick ? 6 : start + 50,
    },
  );
  return {
    links: result.items.slice(start).map((item) => ({
      url: isNoteUrl(item.url) ? '' : item.url,
      ...(query.withDetails && { detail: detailVisit(item) }),
      ...(!quick && { id: item.id, pinned: pins.includes(item.id), note: isNoteUrl(item.url) }),
      title: (item.kind === 'post' ? item.author.name : item.title).slice(0, 180),
    })),
    tags: quick ? [] : result.tags,
    total: result.total,
  };
}

// 一覧のタブだけが応答する。拡張のフレームとタブは同一オリジンで、閲覧中のサイトには公開しない。
export function serveProfileSearch(
  target: OpenLibrary,
  ready: () => boolean,
  read: () => Promise<readonly Favorite[]>,
  focus: (text?: string, note?: string, detail?: DetailVisit) => Promise<boolean>,
  pins?: { list: () => Promise<string[]>; set: (id: string, enabled: boolean) => Promise<void> },
) {
  const directory = discovery();
  const channel = searchChannel(target.session);
  let active = true;
  const advertise = () => directory.postMessage(ready() ? { open: target } : { closed: target.session });
  directory.onmessage = ({ data }) => {
    if (active && data === 'discover') advertise();
  };
  advertise();

  channel.onmessage = async ({ data }: MessageEvent<{ token: string; request: ProfileRequest }>) => {
    if (!data?.request || !data.token || !active) return;
    const { token, request } = data;
    let reply: ProfileResponse = { ok: false };
    try {
      if (ready()) {
        if (request.kind === 'check') reply = { ok: true };
        if (request.kind === 'query') {
          const [items, ids] = await Promise.all([read(), pins?.list()]);
          if (active && ready()) reply = { ok: true, results: profileLinks(items, request.query, ids) };
        }
        if (
          request.kind === 'pin' &&
          pins &&
          typeof request.id === 'string' &&
          typeof request.enabled === 'boolean'
        ) {
          const item = (await read()).find((p) => p.id === request.id);
          if (item && !item.trashedAt && !item.deletedAt && !item.purged && active && ready()) {
            await pins.set(request.id, request.enabled);
            reply = { ok: true };
          }
        }
        if (request.kind === 'focus') {
          if ('detail' in request) {
            const item = isDetailVisit(request.detail) && detailTarget(await read(), request.detail);
            if (item && active && ready())
              reply = { ok: await focus(undefined, undefined, detailVisit(item)) };
          } else if (!request.note || (pins && (await pins.list()).includes(request.note))) {
            if (active && ready()) reply = { ok: await focus(request.text, request.note) };
          }
        }
      }
    } catch {
      /* 読み込み失敗時も別の一覧に切り替えない。 */
    }
    if (active) channel.postMessage({ token, reply: ready() ? reply : { ok: false } });
  };

  return {
    changed() {
      if (active) directory.postMessage({ changed: target.session });
    },
    stop() {
      if (!active) return;
      active = false;
      directory.postMessage({ closed: target.session });
      channel.close();
      directory.close();
    },
  };
}

export async function askLibrary(target: OpenLibrary, request: ProfileRequest): Promise<ProfileResponse> {
  const channel = searchChannel(target.session);
  const token = crypto.randomUUID();
  try {
    return await new Promise<ProfileResponse>((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false }), request.kind === 'check' ? 1800 : 7000);
      channel.onmessage = ({ data }) => {
        if (data?.token !== token || !data.reply) return;
        clearTimeout(timer);
        resolve(data.reply);
      };
      channel.postMessage({ token, request });
    });
  } finally {
    channel.close();
  }
}
