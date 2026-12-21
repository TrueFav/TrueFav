import { pagePanelKey, pagePanelAutoKey, pagePanelClosedKey } from './page-panel';
export { pagePanelAutoKey };

const id = 'truefav-page-rail';
const origins = ['https://*/*', 'http://*/*'];
const registration = {
  id,
  matches: origins,
  js: ['page-rail.js'],
  runAt: 'document_idle',
  allFrames: false,
  persistAcrossSessions: true,
  world: 'ISOLATED',
} satisfies chrome.scripting.RegisteredContentScript;

async function registered(api: typeof chrome) {
  const [entry] = await api.scripting.getRegisteredContentScripts({ ids: [id] });
  return !!entry;
}

async function permitted(api: typeof chrome) {
  const data = await api.storage.local.get([pagePanelKey, pagePanelAutoKey]);
  return (
    data[pagePanelKey] !== false &&
    data[pagePanelAutoKey] === true &&
    (await api.permissions.contains({ origins }))
  );
}

export async function pagePanelAutoEnabled(api: typeof chrome) {
  return (await permitted(api)) && (await registered(api));
}

// SNSの登録、記事の再取得などとサイト許可を共有する。自分の登録だけを外す。
async function stopAuto(api: typeof chrome) {
  await api.storage.local.set({ [pagePanelAutoKey]: false });
  if (await registered(api)) await api.scripting.unregisterContentScripts({ ids: [id] });
}

async function startAuto(api: typeof chrome) {
  if (!(await registered(api))) await api.scripting.registerContentScripts([registration]);
  if (!(await api.permissions.contains({ origins }))) throw new Error('Site access changed');
}

export async function setPagePanelAuto(api: typeof chrome, enabled: boolean) {
  if (!enabled) {
    await stopAuto(api);
    return true;
  }
  // クリックから直接呼ぶ。過去に許可があっても設定を選ぶまでは登録しない。
  if (!(await api.permissions.request({ origins }))) return false;
  try {
    if ((await api.storage.local.get(pagePanelKey))[pagePanelKey] === false) return false;
    await startAuto(api);
    // 利用者が自分で自動表示をオンにした場合のみ、閉じていた状態を解除する。
    await api.storage.local.set({ [pagePanelAutoKey]: true, [pagePanelClosedKey]: false });
    if (!(await permitted(api))) throw new Error('Sidebar disabled');
    return true;
  } catch (error) {
    await stopAuto(api);
    throw error;
  }
}

export function watchPagePanelAuto(api: typeof chrome) {
  // Chromeでサイトへのアクセスを制限した場合は、再度明示的に選ぶまで無効にする。
  const restore = async () => {
    if (await permitted(api)) await startAuto(api);
    else if ((await api.storage.local.get(pagePanelAutoKey))[pagePanelAutoKey] || (await registered(api)))
      await stopAuto(api);
  };
  const reconcile = () => void restore().catch(() => stopAuto(api).catch(() => undefined));
  api.permissions.onRemoved.addListener((removed) => {
    if (removed.origins?.length) reconcile();
  });
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[pagePanelKey]?.newValue === false) reconcile();
  });
  api.runtime.onStartup?.addListener(reconcile);
  api.runtime.onInstalled.addListener(reconcile);
}
