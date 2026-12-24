import { webext } from './extension';
import type { CardReference } from './card-detail-target';
import type { DailySection } from './daily';

// 詳細は選択時と同じカードに限る。同じURLを削除後に保存し直すとIDが再利用される。
export type DetailVisit = { kind: 'detail' } & CardReference;
export function detailVisit({ id, savedAt }: CardReference): DetailVisit {
  return { kind: 'detail', id, savedAt };
}

export function isDetailVisit(value: unknown): value is DetailVisit {
  if (!value || typeof value !== 'object') return false;
  const { kind, id, savedAt } = value as Partial<DetailVisit>;
  return (
    kind === 'detail' &&
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= 8500 &&
    typeof savedAt === 'string' &&
    savedAt.length > 0 &&
    savedAt.length <= 64
  );
}

// 一覧のURLやタブの履歴には検索条件、カードのID、復旧用のURLを残さない。
// 初回起動時は一覧が読み込まれるまで再送し、タブ番号と依頼番号の両方で応答を照合する。
const channelName = 'truefav:library-visit';
export type PanelVisit = { kind: 'tags' | 'edit' | 'search'; id: string } | DetailVisit;
export type LibraryVisit =
  | PanelVisit
  | { kind: 'lookup'; text: string }
  | { kind: 'recover'; url: string }
  | { kind: 'today'; section: DailySection }
  | { kind: 'new-tab-settings' };
type State = 'opened' | 'busy' | 'missing' | 'failed';

export async function visitLibrary(tabId: number | undefined, target: LibraryVisit): Promise<State> {
  if (tabId == null) return 'failed';
  const bus = new BroadcastChannel(channelName);
  const request = { token: crypto.randomUUID(), tabId, target };
  return new Promise<State>((resolve) => {
    function finish(state: State) {
      clearInterval(retry);
      clearTimeout(timeout);
      bus.close();
      resolve(state);
    }
    const retry = setInterval(() => bus.postMessage(request), 160);
    const timeout = setTimeout(() => finish('failed'), 8000);
    bus.onmessage = ({ data }) => {
      if (data?.token === request.token && data.tabId === tabId && data.state) finish(data.state);
    };
    bus.postMessage(request);
  });
}

export async function listenForVisits(open: (target: LibraryVisit) => Promise<State>) {
  const tab = await webext().tabs.getCurrent();
  if (tab?.id == null || tab.incognito) return;
  const bus = new BroadcastChannel(channelName);
  const replies = new Map<string, Promise<State>>();
  bus.onmessage = async ({ data }) => {
    if (!data?.target || data.tabId !== tab.id || !data.token) return;
    const { token, tabId } = data;
    if (replies.has(token)) return;
    replies.set(
      token,
      open(data.target).catch(() => 'failed'),
    );
    const state = await replies.get(token);
    bus.postMessage({ token, tabId, state });
    setTimeout(() => replies.delete(token), 12000);
  };
}
