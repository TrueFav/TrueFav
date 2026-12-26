// chrome-extension: からのフレームには通常 Referer がない。拡張自身が開く公式プレーヤーだけを識別する。
// 一般の閲覧、YouTubeのサイト内操作や別の拡張の通信には適用しない。
export async function identifyYoutubePlayer(userAction: boolean) {
  const api = globalThis.chrome;
  const id = api?.runtime?.id;
  const permission: chrome.permissions.Permissions = {
    origins: ['https://www.youtube.com/*'],
  };
  if (!id || !/^[a-p]{32}$/.test(id)) return false;
  try {
    const granted = userAction
      ? await api.permissions.request(permission)
      : await api.permissions.contains(permission);
    if (!granted) return false;
    const rules = api.declarativeNetRequest;
    const ruleId = 25501;
    const update = rules.updateSessionRules({
      removeRuleIds: [ruleId],
      addRules: [
        {
          id: ruleId,
          action: {
            type: rules.RuleActionType.MODIFY_HEADERS,
            requestHeaders: [
              {
                header: 'Referer',
                operation: rules.HeaderOperation.SET,
                value: 'https://truefav-likes-notes-and-bookmarks.' + id + '/',
              },
            ],
          },
          condition: {
            initiatorDomains: [id],
            requestDomains: ['www.youtube.com'],
            regexFilter: '^https://www\\.youtube\\.com/embed/[a-zA-Z0-9_-]{11}$',
            resourceTypes: [rules.ResourceType.SUB_FRAME],
          },
        },
      ],
    });
    // 任意権限を新たに許可した直後に、ブラウザから応答がない場合にも元のリンクに戻れるようにする。
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        update.then(() => true),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), 5000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // 許可がない・対応していない場合には、元ページへの導線だけを残す。
    return false;
  }
}
