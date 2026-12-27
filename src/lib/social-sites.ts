import { UserError } from './user-error';
import { hasCaptureAdapter } from '../integrations/available';
import { webext } from './extension';
import { uiText } from './i18n';
import { networkForOrigin, socialInfo, socialOrigin, socialOrigins, type SocialNetwork } from './social';
import { verifyMastodon, verifyMisskey } from './social-api';
import { isManualOnlyUrl } from './domain-tags';

// 拡張の更新で監視スクリプトの登録が消えても、利用者が選んだ連携先はこの端末に残す。
// 記事の再取得などでもサイト権限を使うため、権限の有無だけで連携を始めない。
type Site = { origin: string; network: SocialNetwork };
const sitesKey = 'truefav-social-sites';
export const socialStartKey = 'truefav-social-start';
const prefix = 'truefav-social-';
const scriptId = (origin: string, network: SocialNetwork) =>
  prefix +
  (networkForOrigin(origin) ? '' : network === 'mastodon' ? 'mastodon-' : 'instance-') +
  new URL(origin).hostname;
const pattern = (origin: string) => origin + '/*';

// 設定画面とバックグラウンドが同時に同じ一覧を書き換えないようにする。
let pending = Promise.resolve();
async function withSiteLock<T>(work: () => Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks) return await navigator.locks.request(sitesKey, work);
  const result = pending.then(work);
  pending = result.then(
    () => {},
    () => {},
  );
  return result;
}

function registration(script: chrome.scripting.RegisteredContentScript) {
  if (!script.id.startsWith(prefix) || script.matches?.length !== 1) return;

  const origin = script.matches[0].replace(/\/\*$/, '');
  const network = networkForOrigin(
    origin,
    script.id.startsWith(prefix + 'mastodon-') ? 'mastodon' : 'misskey',
  );
  if (!network || !hasCaptureAdapter(network) || isManualOnlyUrl(origin)) return;
  if (script.id === scriptId(origin, network) && script.matches[0] === pattern(origin))
    return { origin, network };
}

export async function enabledNetwork(origin: string) {
  if (!webext().scripting?.getRegisteredContentScripts) return;
  if (isManualOnlyUrl(origin)) return;

  // 独自ドメインの場合、Misskey と Mastodon のどちらで登録されたかを調べる。
  const network = networkForOrigin(origin, 'misskey');
  if (!network) return;
  const ids = [scriptId(origin, network)];
  if (!networkForOrigin(origin)) ids.push(scriptId(origin, 'mastodon'));

  const scripts = await webext().scripting.getRegisteredContentScripts({ ids });
  const site = scripts.map(registration).find((item) => item?.origin === origin);
  if (!site || !(await webext().permissions.contains({ origins: [pattern(origin)] }))) return;
  // オフにした直後、スクリプトの解除が終わる前に届いた保存要求も止める。
  if (webext().storage?.local) {
    const { choices } = await readChoices([site]);
    if (choices.get(origin)?.network !== site.network) return;
  }
  return site.network;
}

export async function socialEnabled(origin: string) {
  return !!(await enabledNetwork(origin));
}

export async function listSocialSites(): Promise<Site[]> {
  if (!webext().scripting?.getRegisteredContentScripts) return [];
  const scripts = await webext().scripting.getRegisteredContentScripts();
  return scripts
    .map(registration)
    .filter((site) => site !== undefined)
    .sort((a, b) => a.origin.localeCompare(b.origin));
}

// 更新前の登録が残ったブラウザでは、配布対象から外した連携の監視を解除する。
export async function removeInactiveRegistrations() {
  if (!webext().scripting?.getRegisteredContentScripts) return;
  const scripts = await webext().scripting.getRegisteredContentScripts();

  const ids = scripts
    .filter((script) => script.id.startsWith(prefix) && !registration(script))
    .map((s) => s.id);
  if (ids.length) await webext().scripting.unregisterContentScripts({ ids });
}

// 旧版で明示的にオンにしたと確認できるのは、実際に登録が残っている連携先だけ。
// 空の配列は「すべてオフ」。設定がまだない初回だけ旧版の登録を引き継ぐ。
async function readChoices(registered: Site[]) {
  const stored: unknown = (await webext().storage.local.get(sitesKey))[sitesKey];
  const entries: unknown[] = stored === undefined ? registered : Array.isArray(stored) ? stored : [];
  const choices = new Map<string, Site>();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const { origin, network } = entry as Partial<Site>;
    if (typeof origin !== 'string' || !network || networkForOrigin(origin, network) !== network) continue;
    if (isManualOnlyUrl(origin) || !hasCaptureAdapter(network)) continue;
    choices.set(origin, { origin, network });
  }
  return { choices, stored };
}

function saveChoices(choices: Map<string, Site>) {
  return webext().storage.local.set({ [sitesKey]: [...choices.values()] });
}

function siteScript({ origin, network }: Site): chrome.scripting.RegisteredContentScript {
  return {
    id: scriptId(origin, network),
    matches: [pattern(origin)],
    js: ['content.js'],
    runAt: 'document_idle',
    persistAcrossSessions: true,
  };
}

function register(site: Site) {
  return webext().scripting.registerContentScripts([siteScript(site)]);
}

// 連携を止めた場合や更新で古くなった場合は、開いている通常タブにも反映する。
async function updateTabs(origin: string, enabled: boolean) {
  const tabs = await webext()
    .tabs.query({ url: [pattern(origin)] })
    .catch(() => []);
  await Promise.all(
    tabs.map(async (tab) => {
      if (tab.id == null || tab.incognito) return;
      if (enabled)
        await webext()
          .scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] })
          .catch(() => {});
      else
        await webext()
          .tabs.sendMessage(tab.id, { type: 'STOP_SOCIAL' })
          .catch(() => {});
    }),
  );
}

// 更新・起動・設定画面の表示時に、必要な登録だけを補う。自動では権限を要求しない。
export async function restoreSocialSites(refreshOpenTabs = false, revoked: string[] = []) {
  if (!webext().scripting?.getRegisteredContentScripts) return [];
  if (!webext().storage?.local) {
    await removeInactiveRegistrations();
    return listSocialSites();
  }

  return withSiteLock(async () => {
    await removeInactiveRegistrations();
    const registered = await listSocialSites();
    const { choices, stored } = await readChoices(registered);
    const current = new Map(registered.map((site) => [site.origin, site.network]));
    const ready: Site[] = [];

    for (const site of choices.values()) {
      const { origin, network } = site;
      try {
        if (
          revoked.includes(pattern(origin)) ||
          !(await webext().permissions.contains({ origins: [pattern(origin)] }))
        ) {
          choices.delete(origin);
          continue;
        }
        const missing = current.get(origin) !== network;
        if (missing) await register(site);
        ready.push(site);
        if (missing || refreshOpenTabs) await updateTabs(origin, true);
      } catch {
        // 一時的に登録できなかった連携は次の起動時に再試行する。
        console.warn('TrueFav: 一部のSNS連携を復元できませんでした。');
      }
    }

    if (JSON.stringify(stored) !== JSON.stringify([...choices.values()])) await saveChoices(choices);
    for (const { origin, network } of registered) {
      if (choices.get(origin)?.network === network) continue;
      await webext().scripting.unregisterContentScripts({ ids: [scriptId(origin, network)] });
      if (!choices.has(origin)) await updateTabs(origin, false);
    }
    return ready;
  });
}

// インストール時だけ案内を予約する。未設定の既存利用者も更新時には対象にしない。
export async function offerSocialStart(reason?: string) {
  if (reason === 'install' && webext().storage?.local)
    await webext().storage.local.set({ [socialStartKey]: true });
}

export class InitialPermissionsDenied extends UserError {}

// 既定ドメインだけを対象にし、追加サーバーは従来どおり「SNS連携」で検証する。
// 権限ダイアログは利用者のクリックから直接、選択した分を一度に開く。
export async function enableInitialSites(
  selected: SocialNetwork[],
  { siteIcons, history }: { siteIcons?: boolean; history?: boolean } = {},
) {
  const sites = [...new Set(selected)].map((network) => {
    const origin = socialOrigins[network];
    if (!Object.hasOwn(socialOrigins, network) || !hasCaptureAdapter(network) || isManualOnlyUrl(origin))
      throw new UserError(
        uiText('このサービスはURLを手動で保存できます。', 'Save URLs from this service manually.'),
      );
    return { origin, network };
  });
  const permissions: ('favicon' | 'history')[] = [];
  if (siteIcons) permissions.push('favicon');
  if (history) permissions.push('history');
  if (!sites.length && !permissions.length) return;
  const api = webext();
  const origins = sites.map(({ origin }) => pattern(origin));
  const access: chrome.permissions.Permissions = {};
  if (origins.length) access.origins = origins;
  if (permissions.length) access.permissions = permissions;
  if (!(await api.permissions.request(access)))
    throw new InitialPermissionsDenied(
      siteIcons || history
        ? uiText(
            '許可されませんでした。不要な項目のチェックを外すか、もう一度お試しください。',
            'Permission was denied. Uncheck any options you don’t need or try again.',
          )
        : uiText('このサイトへのアクセスが許可されませんでした。', 'Site access denied.'),
    );
  if (!sites.length) return;

  try {
    await registerInitialSites(sites, origins);
  } catch (error) {
    // 一括許可の後で登録できなかった場合、未設定の履歴権限を残さない。
    if (history) await api.permissions.remove({ permissions: ['history'] });
    throw error;
  }
}

async function registerInitialSites(sites: Site[], origins: string[]) {
  const api = webext();
  await withSiteLock(async () => {
    const registered = await listSocialSites();
    const { choices } = await readChoices(registered);
    if (!(await api.permissions.contains({ origins })))
      throw new UserError(uiText('このサイトへのアクセスが許可されませんでした。', 'Site access denied.'));
    const added = sites
      .filter((site) => !registered.some((row) => row.origin === site.origin))
      .map(siteScript);
    if (added.length) await api.scripting.registerContentScripts(added);
    for (const site of sites) choices.set(site.origin, site);
    try {
      await saveChoices(choices);
    } catch (error) {
      if (added.length) await api.scripting.unregisterContentScripts({ ids: added.map((s) => s.id) });
      throw error;
    }
    await Promise.all(sites.map((site) => updateTabs(site.origin, true)));
  });
}

export async function setSocialSite(value: string, enabled: boolean, network?: SocialNetwork) {
  const origin = socialOrigin(value, network);
  const service = networkForOrigin(origin, network)!;
  if (!hasCaptureAdapter(service) || isManualOnlyUrl(origin) || !webext()?.scripting?.registerContentScripts)
    throw new UserError(
      uiText('このサービスはURLを手動で保存できます。', 'Save URLs from this service manually.'),
    );

  // 権限の要求は、利用者がスイッチを押した時点で行う。
  if (enabled && !(await webext().permissions.request({ origins: [pattern(origin)] })))
    throw new UserError(uiText('このサイトへのアクセスが許可されませんでした。', 'Site access denied.'));

  await withSiteLock(async () => {
    const registered = await listSocialSites();
    const { choices } = await readChoices(registered);
    const current = registered.find((site) => site.origin === origin && site.network === service);
    const id = scriptId(origin, service);
    if (!enabled) {
      choices.delete(origin);
      await saveChoices(choices);
      if (current) await webext().scripting.unregisterContentScripts({ ids: [id] });
      await updateTabs(origin, false);
      return;
    }

    // 利用者が指定したサーバーは、登録する前にサービスの種類を確かめる。
    if (!current && !networkForOrigin(origin)) {
      const verify = service === 'mastodon' ? verifyMastodon : verifyMisskey;
      if ((await enabledNetwork(origin)) || !(await verify(origin))) {
        throw new UserError(
          socialInfo[service].name +
            uiText(
              'のサーバーを確認できませんでした。ドメイン名を確認してください。',
              ' server not found. Check the domain.',
            ),
        );
      }
    }

    const site = { origin, network: service };
    if (!(await webext().permissions.contains({ origins: [pattern(origin)] })))
      throw new UserError(uiText('このサイトへのアクセスが許可されませんでした。', 'Site access denied.'));
    if (!current) await register(site);
    choices.set(origin, site);
    try {
      await saveChoices(choices);
    } catch (error) {
      if (!current) await webext().scripting.unregisterContentScripts({ ids: [id] });
      throw error;
    }
    await updateTabs(origin, true);
  });
}

export async function dropRevokedSocialSites(removed?: chrome.permissions.Permissions) {
  // 解除直後に別の用途で再許可されても、元の連携を勝手に再開しない。
  await restoreSocialSites(false, removed?.origins);
}
