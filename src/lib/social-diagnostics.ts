import { webext } from './extension';
import { captureOrigins, type CaptureService, type SocialAction, xProbeKey } from './social';
import { enabledNetwork } from './social-sites';

type Selection = {
  origin: string;
  network: CaptureService;
  enabled: boolean;
  actions: SocialAction[];
};

export type SocialStatus =
  | 'off'
  | 'denied'
  | 'permission'
  | 'unregistered'
  | 'noActions'
  | 'noTabs'
  | 'xUnverified'
  | 'xNoReply'
  | 'xResponded'
  | 'loading'
  | 'ready'
  | 'partial'
  | 'reload'
  | 'unknown';

// ページの情報は受け取らず、対象のタブで現在の保存操作が有効かどうかだけを確認する。
async function checkTab(id: number, { network, actions }: Selection) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const reply = await Promise.race([
      webext().tabs.sendMessage(id, { type: 'CHECK_SOCIAL_CONNECTION' }, { frameId: 0 }),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), 1500);
      }),
    ]);
    return (
      reply?.network === network &&
      Array.isArray(reply.actions) &&
      reply.actions.length === actions.length &&
      actions.every((action) => reply.actions.includes(action))
    );
  } catch {
    // 拡張の更新前に開いたタブ、または確認中に閉じたタブ。
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// 権限を追加せず、応答したXのタブだけに操作設定を問い合わせる。手動操作時のみ実行する。
async function probeX(selection: Selection): Promise<SocialStatus> {
  const api = webext();
  if (!api.runtime?.onMessage || !api.storage?.local) return 'unknown';
  const probe = crypto.randomUUID();
  const tabs = new Set<number>();
  const collect = (message: unknown, sender: chrome.runtime.MessageSender) => {
    if (
      sender.id !== api.runtime.id ||
      sender.frameId !== 0 ||
      sender.tab?.incognito ||
      sender.tab?.id == null
    )
      return;
    if (sender.origin !== captureOrigins.x && sender.origin !== 'https://twitter.com') return;
    if (
      message &&
      typeof message === 'object' &&
      'type' in message &&
      message.type === 'X_CHECK_REPLY' &&
      'probe' in message &&
      message.probe === probe
    )
      tabs.add(sender.tab.id);
  };
  api.runtime.onMessage.addListener(collect);
  try {
    await api.storage.local.set({ [xProbeKey]: probe });
    await new Promise((resolve) => setTimeout(resolve, 650));
  } catch {
    return 'unknown';
  } finally {
    api.runtime.onMessage.removeListener(collect);
    await api.storage.local.remove(xProbeKey).catch(() => {});
  }
  if (!tabs.size) return 'xNoReply';
  const matches = await Promise.all([...tabs].map((id) => checkTab(id, selection)));
  if (!matches.some(Boolean)) return 'reload';
  return matches.every(Boolean) ? 'xResponded' : 'partial';
}

export async function diagnoseSocialSite(
  selection: Selection,
  failedEnable = false,
  manual = false,
): Promise<SocialStatus> {
  const { origin, network, enabled, actions } = selection;
  if (!enabled && !failedEnable) return 'off';
  try {
    const api = webext();
    // X はマニフェストから読み込まれる。ほかのサイトは権限とスクリプトの登録が両方必要。
    if (network !== 'x') {
      if (!(await api.permissions.contains({ origins: [origin + '/*'] })))
        return enabled ? 'permission' : 'denied';
      if (!enabled) return 'off';
      if (!api.scripting?.getRegisteredContentScripts) return 'unknown';
      if ((await enabledNetwork(origin)) !== network) return 'unregistered';
    }
    if (!enabled) return 'off';
    if (!actions.length) return 'noActions';
    if (!api.tabs?.query || !api.tabs.sendMessage) return 'unknown';
    const origins = network === 'x' ? [captureOrigins.x, 'https://twitter.com'] : [origin];
    const tabs = (await api.tabs.query({ url: origins.map((site) => site + '/*') })).filter(
      (tab) => !tab.incognito && tab.id != null && tab.url && origins.includes(new URL(tab.url).origin),
    );
    // X の常時注入だけではタブの URL を参照できないブラウザがある。ほかのタブには問い合わせない。
    if (!tabs.length) {
      if (network !== 'x') return 'noTabs';
      return manual ? await probeX(selection) : 'xUnverified';
    }
    const loaded = tabs.filter((tab) => !tab.discarded && tab.status === 'complete');
    if (!loaded.length) return 'loading';
    const responses = await Promise.all(loaded.map((tab) => checkTab(tab.id!, selection)));
    if (!responses.some(Boolean)) return 'reload';
    return responses.length === tabs.length && responses.every(Boolean) ? 'ready' : 'partial';
  } catch {
    return 'unknown';
  }
}
