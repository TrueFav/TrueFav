import { UserError } from './user-error';
import { hasCaptureAdapter } from '../integrations/available';
import { webext } from './extension';
import { uiText } from './i18n';
import { networkForOrigin, socialInfo, socialOrigin, type SocialNetwork } from './social';
import { verifyMastodon, verifyMisskey } from './social-api';
import { isManualOnlyUrl } from './domain-tags';

// サイトごとに登録したスクリプトが、利用者の選んだ連携先を示す。
// クラウド同期や本文更新のためにサイトへのアクセスを許可しても、SNS 連携は始まらない。
const prefix = 'truefav-social-';
const scriptId = (origin: string, network: SocialNetwork) =>
  prefix +
  (networkForOrigin(origin) ? '' : network === 'mastodon' ? 'mastodon-' : 'instance-') +
  new URL(origin).hostname;
const pattern = (origin: string) => origin + '/*';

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
  if (site && (await webext().permissions.contains({ origins: [pattern(origin)] }))) return site.network;
}

export async function socialEnabled(origin: string) {
  return !!(await enabledNetwork(origin));
}

export async function listSocialSites() {
  if (!webext().scripting?.getRegisteredContentScripts) return [];
  const scripts = await webext().scripting.getRegisteredContentScripts();
  return scripts
    .map(registration)
    .filter((site) => site !== undefined)
    .sort((a, b) => a.origin.localeCompare(b.origin));
}

// 更新前の監視登録はブラウザに残る。外した連携の登録だけを消し、カードとユーザーの設定を残す。
export async function removeInactiveRegistrations() {
  if (!webext().scripting?.getRegisteredContentScripts) return;
  const scripts = await webext().scripting.getRegisteredContentScripts();

  const ids = scripts
    .filter((script) => script.id.startsWith(prefix) && !registration(script))
    .map((s) => s.id);
  if (ids.length) await webext().scripting.unregisterContentScripts({ ids });
}

export async function setSocialSite(value: string, enabled: boolean, network?: SocialNetwork) {
  const origin = socialOrigin(value, network);
  const service = networkForOrigin(origin, network)!;
  if (!hasCaptureAdapter(service) || isManualOnlyUrl(origin) || !webext()?.scripting?.registerContentScripts)
    throw new UserError(
      uiText('このサービスはURLを手動で保存できます。', 'Save URLs from this service manually.'),
    );

  const matches = [pattern(origin)];
  const id = scriptId(origin, service);
  if (enabled && !(await webext().permissions.request({ origins: matches })))
    throw new UserError(uiText('このサイトへのアクセスが許可されませんでした。', 'Site access denied.'));

  const [current] = await webext().scripting.getRegisteredContentScripts({ ids: [id] });
  if (enabled && !current) {
    // 利用者が指定したサーバーは、登録する前にサービスの種類を確かめる。
    if (!networkForOrigin(origin)) {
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

    await webext().scripting.registerContentScripts([
      { id, matches, js: ['content.js'], runAt: 'document_idle', persistAcrossSessions: true },
    ]);
  } else if (!enabled && current) {
    await webext().scripting.unregisterContentScripts({ ids: [id] });
  }

  // 開いているタブにも設定を反映する。途中で閉じたり移動したりしたタブの失敗は無視する。
  const tabs = await webext()
    .tabs.query({ url: matches })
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

export async function dropRevokedSocialSites() {
  for (const { origin, network } of await listSocialSites()) {
    if (!(await socialEnabled(origin))) await setSocialSite(origin, false, network);
  }
}
