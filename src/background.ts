// 右クリックやショートカットからの保存は capturePage、サイト上の操作は handleRequest が入口。
// 保存済みのページを開き直したときは、記事の再訪処理とSNSの情報補完を個別に実行する。

import {
  captureDefault,
  profileSaved,
  deliverCapture,
  type CaptureInput,
  type CaptureReceipt,
  type ChooseDestination,
} from './lib/profile-capture';
import { prepareCapture } from './lib/profile-capture-draft';
import { dailyText } from './lib/daily-text';
import { invalidQuote, quoteMenu } from './lib/quote';
import { isLibrarySession, type OpenLibrary } from './lib/profile-search';
import { profiles } from './lib/profiles';
import { UserError, userErrorMessage } from './lib/user-error';
import { articles } from './integrations/articles';
import { hasCaptureAdapter } from './integrations/available';
import { webext } from './lib/extension';
import { updatedKey } from './lib/release-notice';
import { hasPagePanel, panelSender, registerPagePanel } from './lib/page-panel';
import { watchPagePanelAuto } from './lib/page-panel-auto';
import { openSearchWindow } from './lib/search-window';
import { initializeSearchSettings, registerSearch } from './lib/search-command';
import { removeLegacySearchRanking } from './lib/card-local';
import { registerNewTab } from './lib/new-tab';
import { validateCaptureRecovery } from './lib/capture-recovery';
import { detailVisit, isDetailVisit, visitLibrary } from './lib/library-visit';
import { SavedLinkError } from './lib/saved-link';
import { registerLibraryLauncher } from './lib/extension-launcher';
import { languageKey, setLanguage, uiText } from './lib/i18n';
import { getSettings, reviewYoutubeChannel } from './lib/repository';
import { handleSocialRequest } from './lib/social-capture';
import { readPageMetadata } from './lib/bookmark';
import { normalizePageImage, pageImageTarget, readPageImage } from './lib/page-image';
import { pixivInTab, postInfoInTab, videoThumbnailInTab } from './lib/tab-metadata';
import { refreshSocialItem } from './lib/social-revisit';
import type { ArticleText } from './lib/article';
import { safeUrl } from './lib/validation';
import { firstPublication } from './lib/publication';
import type { BookmarkDraft, ExtensionRequest, ExtensionResponse, Reviewable } from './lib/types';
import { isManualOnlyUrl, manualOnlyDomains } from './lib/domain-tags';
import { cloudFileTitle } from './lib/cloud-file';
import { isFileService } from './lib/file-links';
import { isSocialBookmark } from './lib/post-details';
import { clipPost, clipTabTitle, selectedMediaText, socialOrigins } from './lib/social';
import { isPixivWorkBookmark } from './lib/pixiv';
import { youtubeChannelDraft, youtubeDescriptionDraft } from './lib/youtube';
import {
  dropRevokedSocialSites,
  enabledNetwork,
  offerSocialStart,
  restoreSocialSites,
} from './lib/social-sites';

// 拡張機能の起動時に各リスナーを登録する。言語の読み込みは表示が必要な時点で待つ。
function reportSocialFailure() {
  console.warn('TrueFav: SNS連携の設定を確認できませんでした。');
}

webext().permissions?.onRemoved?.addListener((removed) => {
  void dropRevokedSocialSites(removed).catch(reportSocialFailure);
});
webext().runtime.onStartup?.addListener(() => {
  // 更新時に端末の終了などで集計を消せなかった場合も、次の起動で再試行する。
  void removeLegacySearchRanking().catch(() => {});
  void restoreSocialSites().catch(reportSocialFailure);
});

const bookmarkCommand = 'save-bookmark';
const laterCommand = 'save-for-later';
const quoteCommand = 'save-quote';
const manualLinkCommand = 'save-manual-link';
const descriptionCommand = 'save-youtube-description';
const channelCommand = 'save-youtube-channel';
const captionCommand = 'save-social-caption';

const languageReady = webext().storage?.local?.get
  ? webext()
      .storage.local.get(languageKey)
      .then((data) => setLanguage(data?.[languageKey]))
      .catch(() => {})
  : Promise.resolve();

webext().runtime.onInstalled.addListener((details) => {
  // 初回設定の書き込みが始まる前に、既存の保存領域が空か確認する。
  void initializeSearchSettings(webext(), details).catch(() => {});
  if (details?.reason === 'update') void removeLegacySearchRanking().catch(() => {});
  if (details?.reason === 'update' && details.previousVersion && webext().storage?.local) {
    const current = webext().runtime.getManifest().version;
    if (details.previousVersion !== current)
      void webext()
        .storage.local.set({ [updatedKey]: current })
        .catch(() => {});
  }
  void offerSocialStart(details?.reason).catch(reportSocialFailure);
  void restoreSocialSites(details?.reason === 'update').catch(reportSocialFailure);
  void languageReady.then(installMenus);
});

webext().storage?.onChanged?.addListener((changes, area) => {
  if (area === 'local' && changes[languageKey]) {
    setLanguage(changes[languageKey].newValue);
    void installMenus();
  }
});

function installMenus() {
  if (!webext().contextMenus) return;

  return Promise.resolve(webext().contextMenus.removeAll()).then(() => {
    webext().contextMenus.create({
      id: bookmarkCommand,
      title: uiText('このページをTrueFavに保存', 'Save this page to TrueFav'),
      contexts: ['page', 'selection', 'link', 'image', 'video', 'audio'],
      documentUrlPatterns: ['https://*/*', 'http://*/*'],
    });

    webext().contextMenus.create({
      id: laterCommand,
      title: dailyText('savePageForLater'),
      contexts: ['page', 'selection', 'link', 'image', 'video', 'audio'],
      documentUrlPatterns: ['https://*/*', 'http://*/*'],
    });

    webext().contextMenus.create({
      id: quoteCommand,
      title: quoteMenu(),
      contexts: ['selection'],
      documentUrlPatterns: ['https://*/*', 'http://*/*'],
    });

    webext().contextMenus.create({
      id: manualLinkCommand,
      title: uiText('このリンクをTrueFavに保存', 'Save this link to TrueFav'),
      contexts: ['link'],
      targetUrlPatterns: manualOnlyDomains.map((host) => '*://*.' + host + '/*'),
    });

    const videoPages = ['/watch?*', '/shorts/*', '/live/*'].map((path) => socialOrigins.youtube + path);
    webext().contextMenus.create({
      id: descriptionCommand,
      title: uiText('選択した文章を動画の説明に追加', 'Add selection to video description'),
      contexts: ['selection'],
      documentUrlPatterns: videoPages,
    });

    webext().contextMenus.create({
      id: channelCommand,
      title: uiText('このチャンネルを動画の投稿者に登録', 'Set this channel as the video creator'),
      contexts: ['link'],
      documentUrlPatterns: videoPages,
      targetUrlPatterns: [socialOrigins.youtube, 'https://youtube.com', 'https://m.youtube.com'].flatMap(
        (origin) => [origin + '/@*', origin + '/channel/*'],
      ),
    });

    webext().contextMenus.create({
      id: captionCommand,
      title: uiText('選択した文章を投稿の説明に追加', 'Add selection to post description'),
      contexts: ['selection'],
      documentUrlPatterns: [
        ...['p', 'reel', 'reels', 'tv'].flatMap((type) => [
          socialOrigins.instagram + '/' + type + '/*',
          socialOrigins.instagram + '/*/' + type + '/*',
        ]),
        socialOrigins.tiktok + '/@*/video/*',
        socialOrigins.tiktok + '/@*/photo/*',
        socialOrigins.niconico + '/watch/*',
        socialOrigins.seiga + '/seiga/im*',
        socialOrigins.threads + '/@*/post/*',
        'https://*.reddit.com/*/comments/*',
        'https://*.reddit.com/comments/*',
      ],
    });
  });
}

// 手動保存では専用の確認画面に一度だけ下書きを渡す。
// ブラウザの履歴に本文や保存先の URL が残らないよう、画面にはトークンだけを渡す。
async function openReview(draft: Reviewable | ChooseDestination, requestId?: string) {
  const page = webext().runtime.getURL('review.html');
  const token = '#' + (requestId ?? crypto.randomUUID());

  const receive = (
    message: { type?: string; token?: string },
    sender: chrome.runtime.MessageSender,
    respond: (value: Reviewable | ChooseDestination) => void,
  ) => {
    if (
      message?.type !== 'GET_MANUAL_DRAFT' ||
      message.token !== token ||
      sender.id !== webext().runtime.id ||
      sender.url?.split('#')[0] !== page
    )
      return;

    cleanup();
    respond(draft);
  };

  const cleanup = () => {
    clearTimeout(timer);
    webext().runtime.onMessage.removeListener(receive);
  };

  // 確認画面が開かず下書きが受け取られない場合にも、待ち受けを終了する。
  const timer = setTimeout(cleanup, 20000);
  webext().runtime.onMessage.addListener(receive);

  try {
    await webext().windows.create({ url: page + token, type: 'popup', width: 410, height: 690 });
  } catch (error) {
    cleanup();
    throw error;
  }
}

// 既定の保存先は操作開始時に固定。確認にはサイトのスクリプトから独立した拡張画面を使う。
type CaptureTarget = string | Pick<OpenLibrary, 'id' | 'session'>;
async function routeCapture(
  defaultId: CaptureTarget,
  input: CaptureInput,
  preview: boolean,
  requestId?: string,
): Promise<CaptureReceipt | undefined> {
  // サイドバーで指定した一覧に直接送る。閉じてから開き直した同じ一覧には渡さない。
  if (typeof defaultId !== 'string') return deliverCapture(defaultId.id, input, preview, defaultId.session);
  if (preview && (defaultId || (await profiles()).length)) {
    await openReview({ choose: input, defaultId }, requestId);
    return { routed: 'review' };
  }
  if (defaultId) return deliverCapture(defaultId, input, false);
}

// ページに新しくUIを挿入せず、拡張アイコンの保存結果にも行き先を明示する。
const feedback = new Map<number, ReturnType<typeof setTimeout>>();
async function showBadge(tabId: number, text: string, saved: boolean | 'profile' = false, hint = '') {
  clearTimeout(feedback.get(tabId));
  const action = webext().action;
  const label =
    hint ||
    (saved === 'profile'
      ? uiText('追加プロファイルに保存しました。', 'Saved to an additional profile.')
      : saved
        ? text === 'URL'
          ? uiText('メインに投稿のリンクのみ保存しました', 'Only the post link was saved to Main')
          : uiText('メインに保存しました', 'Saved to Main')
        : '');
  if (action.setTitle) void action.setTitle({ tabId, title: label }).catch(() => {});

  await webext()
    .action.setBadgeText({ tabId, text })
    .catch(() => {});

  feedback.set(
    tabId,
    setTimeout(() => {
      feedback.delete(tabId);
      if (action.setTitle) void action.setTitle({ tabId, title: '' }).catch(() => {});
      void webext()
        .action.setBadgeText({ tabId, text: '' })
        .catch(() => {});
    }, 2500),
  );
}

// 手動保存専用のサイトでは、ブラウザが渡した URL と選択された文章だけを使う。
// タブのタイトル、ページのメタデータ、記事本文は取得しない。
function manualDraft(
  url: string,
  tab: chrome.tabs.Tab,
  selection?: chrome.contextMenus.OnClickData,
): BookmarkDraft {
  const selected = selection && selectedMediaText(selection, tab.url);
  if (selection && !selected) {
    throw new UserError(
      uiText('選択した投稿を確認できませんでした。', 'Couldn’t identify the selected post.'),
    );
  }
  return { url, title: '', text: selected?.text ?? '' };
}

function selectionDraft(selection: chrome.contextMenus.OnClickData, tab: chrome.tabs.Tab) {
  const draft =
    selection.menuItemId === captionCommand
      ? selectedMediaText(selection, tab.url)
      : youtubeDescriptionDraft(selection, tab);
  if (!draft) {
    throw new UserError(
      uiText('投稿と選択した文章を確認してください。', 'Check the post and selected text.'),
    );
  }

  if (!draft.title) draft.title = clipTabTitle(draft.url, tab);
  return draft;
}

async function readPage(tabId: number, tab: chrome.tabs.Tab, pageUrl: string, indexArticles: boolean) {
  const pixivWork = isPixivWorkBookmark({ url: pageUrl });
  const social = isSocialBookmark({ url: pageUrl }) || !!(await enabledNetwork(new URL(pageUrl).origin));
  const readArticle = indexArticles && !pixivWork && !social;

  // ページ情報と本文は別々に取得する。どちらかを読み取れなくても、もう一方は使える。
  const [[metadataFrame], articleFrame, pixiv] = await Promise.all([
    webext()
      .scripting.executeScript({ target: { tabId }, func: readPageMetadata })
      .catch(() => []),
    readArticle ? articles.capture?.read(tabId).catch(() => undefined) : undefined,
    pixivInTab(tabId, pageUrl),
  ]);

  // PDF などページ内で実行できない場合も、ブラウザが持つ情報で保存する。
  const data = metadataFrame?.result;
  const metadata =
    data?.url === pageUrl
      ? {
          ...data,
          postedAt: firstPublication(data.publicationDates),
        }
      : {
          url: pageUrl,
          title: tab.url === pageUrl ? (tab.title?.slice(0, 2048) ?? '') : '',
          text: '',
        };

  const draft = {
    ...metadata,
    title: pixiv?.title || metadata.title,
    text: pixivWork ? '' : metadata.text,
    pixiv,
  };

  // 取得中に再読み込みが入ると、同じ URL でも異なる文書の本文が返ることがある。
  const body = articleFrame?.result;
  const sameDocument = articleFrame?.documentId === metadataFrame?.documentId;
  const article = body?.url === pageUrl && sameDocument ? body : undefined;
  let imageCandidate: string | undefined;
  if (!social && !pixivWork && data?.url === pageUrl && pageImageTarget(pageUrl)) {
    const [frame] = await webext()
      .scripting.executeScript({ target: { tabId }, func: readPageImage, args: [null, pageUrl] })
      .catch(() => []);
    if (frame && frame.documentId === metadataFrame?.documentId)
      imageCandidate = normalizePageImage(pageUrl, frame.result);
  }
  return { draft, social, article, imageCandidate };
}

async function savePageWithArticle(input: Extract<CaptureInput, { kind: 'bookmark' }>) {
  try {
    await prepareCapture(input, false);
    return '✓';
  } catch (error) {
    if (!input.article || error instanceof SavedLinkError) throw error;

    // 容量不足などで記事本文を書き込めない場合は、ブックマークだけを保存する。
    await prepareCapture({ ...input, article: undefined }, false);
    return 'URL';
  }
}

// 通常のページとクラウドファイルは、どちらの保存操作でも同じ設定でマイタグを確認する。
async function submitPage(
  tabId: number,
  draft: BookmarkDraft,
  confirmBeforeSave: boolean,
  article?: ArticleText,
  imageCandidate?: string,
  requestId?: string,
  destination: CaptureTarget = '',
  mode: 'capture' | 'later' | 'quote' = 'capture',
) {
  const input: CaptureInput = { kind: 'bookmark', draft, article, image: imageCandidate, mode };
  const routed = await routeCapture(destination, input, confirmBeforeSave || !!imageCandidate, requestId);
  if (routed) {
    if (routed.routed === 'saved') await showBadge(tabId, '✓', 'profile', profileSaved(routed.name));
    return routed.routed === 'saved' ? 'profile-saved' : 'review';
  }
  if (confirmBeforeSave || imageCandidate) {
    const preview = await prepareCapture(input, true);
    if (!preview.review) {
      await showBadge(tabId, '!');
      return 'failed';
    }

    // 既存のサムネイル・画像なしの指定・手動添付は再保存でも優先する。
    if (confirmBeforeSave || preview.review.pageImageCandidate) {
      try {
        await openReview(preview, requestId);
        return 'review';
      } catch (error) {
        // 確認が必須なら、画面を開けないときも未保存のままにする。
        // 即時保存の設定で画像候補だけを確認する場合は、候補を使わずに保存できる。
        if (confirmBeforeSave) throw error;
      }
    }
  }

  const badge = await savePageWithArticle(input);
  await showBadge(tabId, badge, true);
  return badge === 'URL' ? 'link-only' : 'saved';
}

// 右クリック、キーボード、サイドパネルで同じ保存設定と確認画面を使う。
async function capturePage(
  tab: chrome.tabs.Tab,
  pageUrl = tab.url,
  selection?: chrome.contextMenus.OnClickData,
  requestId?: string,
  panelDestination?: CaptureTarget,
) {
  const tabId = tab.id;
  if (tabId == null) return;

  try {
    if (!pageUrl || !safeUrl(pageUrl))
      throw new UserError(uiText('このページは保存できません。', 'This page can’t be saved.'));

    const destination = panelDestination ?? (await captureDefault());
    // 選択文はブラウザが渡したものだけを使い、即時保存の設定でも内容を確認する。
    if (selection?.menuItemId === quoteCommand) {
      const text = selection.selectionText;
      if (
        !text?.trim() ||
        text.length > 100000 ||
        selection.editable ||
        selection.frameId ||
        tab.incognito ||
        !selection.pageUrl ||
        selection.pageUrl !== tab.url
      )
        throw invalidQuote();
      const title = isManualOnlyUrl(pageUrl) ? '' : (tab.title ?? '');
      return await submitPage(
        tabId,
        { url: pageUrl, title, text },
        true,
        undefined,
        undefined,
        requestId,
        destination,
        'quote',
      );
    }

    // 「あとで見る」はページ保存。選択中の文章や右クリックした画像を説明へ追記しない。
    const pageMode = selection?.menuItemId === laterCommand ? 'later' : 'capture';
    if (pageMode === 'later') selection = undefined;
    // コメント欄など別の人のリンクも選べるため、候補は保存済みの投稿者と分けて必ず確認する。
    if (selection?.menuItemId === channelCommand) {
      const candidate = youtubeChannelDraft(selection, tab);
      if (!candidate) return showBadge(tabId, '!');

      const { youtubeChannel, ...video } = candidate;
      if (
        await routeCapture(
          destination,
          {
            kind: 'bookmark',
            draft: video,
            mode: 'youtube-channel',
            channel: youtubeChannel,
            source: { network: 'youtube', pageUrl },
          },
          true,
          requestId,
        )
      )
        return 'review';
      const draft = await reviewYoutubeChannel(video, pageUrl);
      if (!draft.review) return showBadge(tabId, '!');
      await openReview({ ...draft, review: { ...draft.review, youtubeChannel } });
      return;
    }

    const manualOnly = isManualOnlyUrl(pageUrl);
    const { confirmBeforeSave, indexArticles } = await getSettings();

    // 選択範囲は説明への追記として扱う。手動保存専用のサイトでは必ず確認を挟む。
    const submitPost = async (draft: BookmarkDraft) => {
      const mode = selection ? 'append-description' : pageMode;
      const preview = manualOnly || confirmBeforeSave;
      const source =
        selection?.menuItemId === descriptionCommand ? { network: 'youtube' as const, pageUrl } : undefined;
      const pageImage = await videoThumbnailInTab(tabId, pageUrl, draft.url);
      const content = pageImage ? { ...draft, pageImage } : draft;
      const input: CaptureInput = { kind: 'bookmark', draft: content, mode, source };
      const routed = await routeCapture(destination, input, preview, requestId);
      if (routed) {
        if (routed.routed === 'saved') await showBadge(tabId, '✓', 'profile', profileSaved(routed.name));
        return routed.routed === 'saved' ? 'profile-saved' : 'review';
      }
      const result = await prepareCapture(input, preview);
      if (result.review) {
        await openReview(result, requestId);
        return 'review';
      }
      await showBadge(tabId, '✓', true);
      return isSocialBookmark({ url: draft.url }) ? 'social' : 'saved';
    };

    // 手動保存専用のサイトは、ページ内の情報を読む処理に進ませない。
    if (manualOnly) {
      return await submitPost(manualDraft(pageUrl, tab, selection));
    }

    // クラウドの編集画面には文書の内容も表示される。ページ内を読まず、タブの名前までを使う。
    if (isFileService(pageUrl)) {
      // 別のページで右クリックしたリンクには、そのページのタブ名を流用しない。
      const title = cloudFileTitle(pageUrl, tab.url === pageUrl ? tab.title : undefined);
      return await submitPage(
        tabId,
        { url: pageUrl, title, text: '' },
        confirmBeforeSave,
        undefined,
        undefined,
        requestId,
        destination,
        pageMode,
      );
    }

    if (selection) {
      const draft = selectionDraft(selection, tab);
      await submitPost({ ...draft, ...(await postInfoInTab(tabId, draft.url)) });
      return;
    }

    const media = clipPost(pageUrl);
    if (media) {
      const info = await postInfoInTab(tabId, media.url);
      return await submitPost({ url: media.url, title: clipTabTitle(media.url, tab), text: '', ...info });
    }

    const { draft, social, article, imageCandidate } = await readPage(tabId, tab, pageUrl, indexArticles);
    if (social) return await submitPost(draft);

    return await submitPage(
      tabId,
      draft,
      confirmBeforeSave,
      article,
      imageCandidate,
      requestId,
      destination,
      pageMode,
    );
  } catch (error) {
    if (error instanceof SavedLinkError) {
      await showBadge(tabId, error.trashed ? '!' : '✓');
      return error.trashed ? 'trash' : 'duplicate';
    }
    await showBadge(
      tabId,
      '!',
      false,
      userErrorMessage(error, uiText('保存できませんでした。', 'Couldn’t save.')),
    );
    return 'failed';
  }
}

// 拡張のパネルからのみ。クリック時のタブとURLが変わっていたら保存を中止する。
// URLは照合にだけ使い、タブを読めないときにメッセージの値で代用しない。
if (hasPagePanel(webext())) {
  registerPagePanel(webext());
  watchPagePanelAuto(webext());
  webext().runtime.onMessage.addListener((message, sender, reply) => {
    const api = webext();
    if (
      !['truefav:side-panel:save', 'truefav:side-panel:visit'].includes(message?.type) ||
      !panelSender(api, sender)
    )
      return false;
    if (message.type === 'truefav:side-panel:visit') {
      const { kind, id } = message;
      if (
        !isDetailVisit(message) &&
        (!['edit', 'tags', 'search'].includes(kind) || typeof id !== 'string' || !id || id.length > 8500)
      )
        return false;
      const target = kind === 'detail' ? detailVisit(message) : { kind, id };
      launchLibrary(sender.tab)
        .then((tabId) => visitLibrary(tabId, target))
        .then(reply, () => reply('failed'));
      return true;
    }
    if (!Number.isInteger(message.tabId) || message.tabId < 0) return false;
    if (sender.frameId && sender.tab?.id !== message.tabId) return false;
    api.tabs
      .get(message.tabId)
      .then(async (tab) => {
        if (
          !tab.active ||
          tab.incognito ||
          tab.url !== message.url ||
          !safeUrl(tab.url) ||
          tab.windowId !== message.windowId ||
          (sender.tab && tab.windowId !== sender.tab.windowId)
        )
          return 'unavailable';
        const id =
          typeof message.requestId === 'string' && /^[a-f0-9-]{36}$/.test(message.requestId)
            ? message.requestId
            : undefined;
        const destination: unknown = message.destination;
        if (destination !== '' && !isLibrarySession(destination)) return 'unavailable';
        return (await capturePage(tab, tab.url, undefined, id, destination)) || 'failed';
      })
      .then(reply, () => reply('unavailable'));
    return true;
  });
}

webext().contextMenus?.onClicked.addListener((info, tab) => {
  if (!tab) return;
  if (info.menuItemId === bookmarkCommand) void capturePage(tab, info.pageUrl);
  if (info.menuItemId === laterCommand) void capturePage(tab, info.pageUrl, info);
  if (info.menuItemId === manualLinkCommand && info.linkUrl && isManualOnlyUrl(info.linkUrl))
    void capturePage(tab, info.linkUrl);
  if (
    info.menuItemId === quoteCommand ||
    info.menuItemId === descriptionCommand ||
    info.menuItemId === channelCommand ||
    info.menuItemId === captionCommand
  )
    void capturePage(tab, info.pageUrl, info);
});

webext().commands?.onCommand.addListener((command, tab) => {
  if (command === 'quick-search' && hasPagePanel(webext())) {
    void openSearchWindow(webext(), tab).catch(() => {});
    return;
  }
  if (command !== bookmarkCommand) return;
  if (tab) void capturePage(tab);
  else
    void webext()
      .tabs.query({ active: true, currentWindow: true })
      .then(([active]) => {
        if (active) return capturePage(active);
      });
});

// 許可されたサイトで保存済みのページを開いたときだけ、不足した情報を補う。
// タブを閉じた場合や別ページに移動した場合は、進行中の処理を中止する。
const revisits = new Map<number, AbortController>();

webext().tabs.onUpdated.addListener((id, change, tab) => {
  if (change.status !== 'complete' && !change.url && change.status !== 'loading') return;

  // 同じタブで別の読み込みが始まったら、前のページの処理を止める。
  revisits.get(id)?.abort();
  revisits.delete(id);

  if (
    tab.incognito ||
    tab.status !== 'complete' ||
    !tab.url ||
    !safeUrl(tab.url) ||
    isManualOnlyUrl(tab.url) ||
    isFileService(tab.url)
  )
    return;

  const controller = new AbortController();
  revisits.set(id, controller);
  void Promise.allSettled([
    articles.capture?.revisit(id, tab.url, controller.signal),
    refreshSocialItem(id, tab.url, controller.signal),
  ]).finally(() => {
    // 前の処理が遅れて終了しても、新しいページの監視は解除しない。
    if (revisits.get(id) === controller) revisits.delete(id);
  });
});

webext().tabs.onRemoved.addListener((id) => {
  revisits.get(id)?.abort();
  revisits.delete(id);
});

const launchLibrary = registerLibraryLauncher(webext());
registerNewTab(webext(), launchLibrary);
registerSearch(webext(), launchLibrary);

// コンテンツスクリプトからの要求を受け取る。送信元はブラウザが渡す情報から判定する。
async function handleRequest(
  message: ExtensionRequest,
  sender: chrome.runtime.MessageSender,
  pageUrl: string,
  origin: string,
  onX: boolean,
) {
  await languageReady;
  const service = onX ? 'x' : await enabledNetwork(origin);
  if (!service || !hasCaptureAdapter(service))
    throw new UserError(uiText('このサイトの連携はオフです。', 'This site is disabled.'));
  // 復旧は一覧を開く操作。保存や確認と違い、元の投稿は書き換えない。
  if (message.type === 'RECOVER_CAPTURE') {
    const url = await validateCaptureRecovery(message, sender, { origin, service });
    // 復旧用エディターはメインを使う。追加の一覧を選んでいる間はメインに誘導しない。
    if (await captureDefault())
      throw new UserError(
        uiText(
          '保存先の一覧を開き、URLを追加してください。',
          'Open the destination library and add the URL there.',
        ),
      );
    const tabId = await launchLibrary(sender.tab);
    if (url && (await visitLibrary(tabId, { kind: 'recover', url })) !== 'opened')
      throw new UserError(
        uiText(
          '一覧の編集中の画面を閉じて再試行してください。',
          'Close the editor in the library and try again.',
        ),
      );
    return;
  }

  const destination =
    message.type === 'CAPTURE' || message.type === 'SOCIAL_SAVE' ? await captureDefault() : '';
  return handleSocialRequest(message, {
    route: (input, preview) => routeCapture(destination, input, preview),
    origin,
    service,
    pageUrl,
    tab: sender.tab,
    documentId: sender.documentId,
  });
}

const requestTypes: ExtensionRequest['type'][] = [
  'CAPTURE',
  'SOCIAL_SAVE',
  'RECOVER_CAPTURE',
  'CONFIRM_CAPTURE',
  'GET_TAGS',
  'GET_AUTHORS',
  'SAVE_ANNOTATIONS',
  'GET_SETTINGS',
];

webext().runtime.onMessage.addListener(
  (message: ExtensionRequest, sender, respond: (r: ExtensionResponse) => void) => {
    if (!message || !requestTypes.includes(message.type)) return false;
    if (sender.id !== webext().runtime.id || !sender.url || sender.frameId !== 0 || !sender.tab) return false;

    const pageUrl = sender.url;
    const { protocol, origin } = new URL(pageUrl);
    if (protocol !== 'https:' || !message || typeof message !== 'object' || isManualOnlyUrl(pageUrl))
      return false;

    const onX = origin === 'https://x.com' || origin === 'https://twitter.com';
    if (!onX && sender.tab.incognito) return false;

    handleRequest(message, sender, pageUrl, origin, onX).then(
      (data) => {
        // 保存済みの添付画像、日誌などの指定、内部リンクの識別子はサイト内の編集画面に送らない。
        if (data && 'attachments' in data) delete data.attachments;
        if (data && 'daily' in data) delete data.daily;
        if (data && 'noteLinks' in data) delete data.noteLinks;
        respond({ ok: true, data });
      },
      (error) =>
        respond({
          ok: false,
          ...(error instanceof SavedLinkError
            ? { savedLink: error.trashed ? ('trash' as const) : ('duplicate' as const) }
            : {}),
          error: userErrorMessage(error, uiText('保存できませんでした。', 'Couldn’t save.')),
        }),
    );

    // Chrome で非同期の応答を返すまでメッセージの通信を維持する。
    return true;
  },
);
