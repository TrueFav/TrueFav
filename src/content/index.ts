import { webext } from '../lib/extension';
import { languageKey, setLanguage, uiText } from '../lib/i18n';
import { UserError } from '../lib/user-error';
import type {
  Bookmark,
  ExtensionRequest,
  ExtensionResponse,
  Post,
  CaptureSettings,
  Reviewable,
} from '../lib/types';
import { actionSettingsKey, networkForOrigin, xProbeKey } from '../lib/social';
import { isManualOnlyUrl } from '../lib/domain-tags';
import type { AuthorChoice } from '../lib/author-history';
import { postAdapters } from '../integrations/capture';
import { startSocialCapture } from './social';
import { CapturePopover, SavedLinkNotice } from './popover';
import { captureHealth } from './capture-health';
import { showCaptureWarning } from './capture-warning';

async function request<T>(message: ExtensionRequest): Promise<T> {
  const result = (await webext().runtime.sendMessage(message)) as ExtensionResponse<T> | undefined;
  if (result && !result.ok && result.savedLink) throw new SavedLinkNotice(result.error);
  // 拡張機能の応答には利用者向けの文面だけが入る。ブラウザ自身が投げた例外とは区別する。
  if (!result?.ok)
    throw new UserError(
      result && 'error' in result
        ? result.error
        : uiText('TrueFavとの通信に失敗しました', 'Could not reach TrueFav.'),
    );
  return result.data;
}

// 連携をオンにすると、開いたままのタブにもスクリプトが入る。監視の重複を防ぐ。
const active = globalThis as typeof globalThis & { truefavStop?: () => void };
const onX = ['x.com', 'twitter.com'].includes(location.hostname);

// 起動時に拡張の応答が一度途切れても、開き直すまで監視が止まったままにならないようにする。
// 再試行するのは設定の読み取りだけ。ページを離れた後や、旧版が失効した後は開始しない。
async function initialSettings() {
  let left = false;
  const leave = () => {
    left = true;
  };
  window.addEventListener('pagehide', leave, { once: true });
  try {
    try {
      setLanguage((await webext().storage.local.get(languageKey))[languageKey]);
    } catch {
      /* 設定が読めない場合はブラウザの言語を使う。 */
    }
    for (const wait of [0, 250, 1000]) {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      if (left || active.truefavStop || !webext()?.runtime?.id) return;
      try {
        const settings = await request<CaptureSettings>({ type: 'GET_SETTINGS' });
        return left ? undefined : settings;
      } catch {
        if ((!onX && location.hostname !== 'www.youtube.com') || left || !webext()?.runtime?.id) return;
      }
    }
  } finally {
    window.removeEventListener('pagehide', leave);
  }
}

async function main() {
  if (active.truefavStop || isManualOnlyUrl(location.href) || !webext()?.runtime?.id) return;

  const initial = await initialSettings();
  if (!initial) return;
  let settings: CaptureSettings = initial;

  // 設定の返信を待つ間に拡張が更新されたり、別のスクリプトが先に起動したりする。
  const api = webext();
  if (active.truefavStop || !api?.runtime?.id || !api.storage?.onChanged || !api.runtime.onMessage) return;

  const popover = new CapturePopover({
    tags: () => request<string[]>({ type: 'GET_TAGS' }),
    authors: (query, excludeId, offset) =>
      request<AuthorChoice[]>({ type: 'GET_AUTHORS', query, excludeId, offset }),
    save: (id, changes) => request<void>({ type: 'SAVE_ANNOTATIONS', id, changes }),
    confirm: (draft, changes) => request<void>({ type: 'CONFIRM_CAPTURE', draft, changes }),
  });

  const site = onX ? 'x' : networkForOrigin(location.origin, settings.network);
  const health =
    site && !api.extension?.inIncognitoContext
      ? captureHealth(
          document,
          site,
          (action) =>
            !!webext()?.runtime?.id && (!onX || settings.captureEnabled) && settings.actions.includes(action),
          ({ action, candidate }) =>
            showCaptureWarning(document, {
              candidate,
              open: (url) => request<void>({ type: 'RECOVER_CAPTURE', action, url }),
            }),
        )
      : undefined;

  // X は投稿の内容を、ほかのサイトは投稿の URL と操作の種類を拡張機能に渡す。
  const stop = onX
    ? postAdapters.x?.(document, {
        health,
        settings: () => (webext()?.runtime?.id ? settings : { ...settings, captureEnabled: false }),
        save: (post) =>
          request<Reviewable<Post> | import('../lib/profile-capture').CaptureReceipt>({
            type: 'CAPTURE',
            post,
          }),
        saved: (post, anchor, prompt) =>
          'routed' in post ? popover.showReceipt(post, anchor) : popover.showCapture(post, anchor, prompt),
        failed: (error, retry, anchor) => popover.showError(error, retry, anchor),
      })
    : startSocialCapture(
        document,
        {
          health,
          // 更新前から開いているタブで、新旧の監視が同じクリックに反応するのを防ぐ。
          enabled: (action) => !!webext()?.runtime?.id && settings.actions.includes(action),
          save: (url, action, postedAt) =>
            request<Reviewable<Bookmark> | import('../lib/profile-capture').CaptureReceipt>({
              type: 'SOCIAL_SAVE',
              url,
              action,
              postedAt,
            }),
          saved: (page, anchor) =>
            'routed' in page
              ? popover.showReceipt(page, anchor)
              : popover.showCapture(page, anchor, settings.tagPromptEnabled),
          failed: (error, retry, anchor) =>
            popover.showError(
              error,
              retry,
              anchor,
              uiText('投稿のリンクを保存できませんでした', 'Couldn’t save the post link.'),
            ),
        },
        settings.network,
      );

  if (!stop) return;

  // 開いているタブでも、次のクリックから新しい設定を使えるようにする。
  const settingsChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    // Chromeでは固定のコンテンツスクリプトのみだと、設定画面からXのタブを検索できない。
    // 拡張内の手動診断にだけ応答し、ここではページや投稿の内容は調べない。
    const probe = changes[xProbeKey]?.newValue;
    if (
      onX &&
      area === 'local' &&
      api.runtime?.id &&
      !api.extension?.inIncognitoContext &&
      typeof probe === 'string' &&
      /^[0-9a-f-]{36}$/.test(probe)
    ) {
      void api.runtime.sendMessage({ type: 'X_CHECK_REPLY', probe }).catch(() => {});
    }
    if (area === 'local' && changes[languageKey]) setLanguage(changes[languageKey].newValue);
    if (area !== 'local' || (!changes['truefav-settings'] && !changes[actionSettingsKey(location.origin)]))
      return;

    void request<CaptureSettings>({ type: 'GET_SETTINGS' })
      .then((value) => {
        settings = value;
        health?.refresh();
        if ((onX && !settings.captureEnabled) || !settings.actions.length) popover.close();
      })
      .catch(() => {});
  };

  const handleMessage = (
    message: { type?: string },
    sender: chrome.runtime.MessageSender,
    respond: (result: unknown) => void,
  ) => {
    if (!onX && message?.type === 'STOP_SOCIAL') cleanup();
    // 診断には実行中の設定と自動保存の警告の有無だけを返す。ページや投稿の内容は読まない。
    if (message?.type === 'CHECK_SOCIAL_CONNECTION' && api.runtime?.id && sender.id === api.runtime.id)
      respond({
        network: onX ? 'x' : settings.network,
        actions: onX && !settings.captureEnabled ? [] : settings.actions,
        ...(health?.refresh() ? { captureWarning: true } : {}),
      });
  };

  const cleanup = () => {
    stop();
    health?.stop();
    popover.close();
    window.removeEventListener('pagehide', cleanup);
    delete active.truefavStop;

    // 更新前のタブでも pagehide は届く。失効した拡張 API に解除を依頼しない。
    const current = webext();
    if (!current?.runtime?.id) return;
    current.storage?.onChanged?.removeListener(settingsChanged);
    current.runtime.onMessage?.removeListener(handleMessage);
  };

  active.truefavStop = cleanup;
  api.storage.onChanged.addListener(settingsChanged);
  api.runtime.onMessage.addListener(handleMessage);
  window.addEventListener('pagehide', cleanup, { once: true });
}

void main();

// ブラウザの「戻る」「進む」で DOM が復元されたら、解除したリスナーを再登録する。
window.addEventListener('pageshow', (event) => {
  if (event.persisted) void main();
});
