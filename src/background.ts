// 右クリックやショートカットからの保存は capturePage、サイト上の操作は handleRequest が入口。
// 保存済みのページを開き直したときは、記事の再訪処理とSNSの情報補完を個別に実行する。

import { UserError, userErrorMessage } from './lib/user-error';
import { articles } from './integrations/articles';
import { hasCaptureAdapter } from './integrations/available';
import { webext } from './lib/extension';
import { updatedKey } from './lib/release-notice';
import { hasPagePanel, panelSender, registerPagePanel } from './lib/page-panel';
import { watchPagePanelAuto } from './lib/page-panel-auto';
import { openSearchWindow } from './lib/search-window';
import { initializeSearchSettings, registerSearch } from './lib/search-command';
import { registerNewTab } from './lib/new-tab';
import { validateCaptureRecovery } from './lib/capture-recovery';
import { visitLibrary } from './lib/library-visit';
import { SavedLinkError } from './lib/saved-link';
import { registerLibraryLauncher } from './lib/extension-launcher';
import { languageKey, setLanguage, uiText } from './lib/i18n';
import {
  commitReview,
  getSettings,
  getCaptureActions,
  listLibraryPosts,
  reviewYoutubeChannel,
  saveBookmark,
  savePost,
  updateAnnotations,
  fillSavedPixiv,
  fillSavedNico,
  fillSavedSocialPost,
  fillSavedPublication,
  fillSavedVideoThumbnail,
} from './lib/repository';
import { readPageMetadata } from './lib/bookmark';
import { normalizePageImage, pageImageTarget, readPageImage } from './lib/page-image';
import { isVideoPage, normalizeVideoThumbnail, readVideoThumbnail } from './lib/video-thumbnail';
import { tagSuggestions } from './lib/query';
import { authorHistory } from './lib/author-history';
import type { ArticleText } from './lib/article';
import { normalizeCapture, safeUrl } from './lib/validation';
import { firstPublication, publicationDate } from './lib/publication';
import type {
  Annotations,
  Bookmark,
  BookmarkDraft,
  CapturedPost,
  ExtensionRequest,
  ExtensionResponse,
  Reviewable,
} from './lib/types';
import { isManualOnlyUrl, manualOnlyDomains } from './lib/domain-tags';
import { cloudFileTitle } from './lib/cloud-file';
import { isFileService } from './lib/file-links';
import { isSocialBookmark } from './lib/post-details';
import {
  clipPost,
  clipTabTitle,
  mastodonStatus,
  selectedMediaText,
  socialLink,
  socialOrigins,
  type CaptureService,
  type SocialNetwork,
} from './lib/social';
import { hasPublicReader, readPublicPost } from './lib/social-api';
import { isPixivWorkBookmark, pixivWorkFromPage, preferredPixivPreview, readPixivWork } from './lib/pixiv';

import { youtubeChannelDraft, youtubeDescriptionDraft, youtubeTabTitle } from './lib/youtube';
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
  void restoreSocialSites().catch(reportSocialFailure);
});

const bookmarkCommand = 'save-bookmark';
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

// executeScript の func はページ側で単独実行される。必要な値は args で渡す。
async function pixivInTab(tabId: number, url: string, documentId?: string) {
  const work = socialLink(socialOrigins.pixiv, url);
  if (!work) return;

  try {
    const [frame] = await webext().scripting.executeScript({
      target: { tabId, ...(documentId ? { documentIds: [documentId] } : {}) },
      func: readPixivWork,
      args: [work],
    });
    return pixivWorkFromPage(work, frame?.result);
  } catch {
    /* タブが閉じてもリンクは保存できる。 */
  }
}

// 開いている動画ページの共有用画像だけを使う。関連動画の保存や、別動画への
// 移動直後に古いメタタグが残っていても、保存対象のIDに一致しなければ採用しない。
async function videoThumbnailInTab(tabId: number, pageUrl: string, savedUrl: string, documentId?: string) {
  if (!isVideoPage(pageUrl) || !isVideoPage(savedUrl)) return;
  try {
    const [frame] = await webext().scripting.executeScript({
      target: { tabId, ...(documentId ? { documentIds: [documentId] } : {}) },
      func: readVideoThumbnail,
      args: [pageUrl],
    });
    const src = normalizeVideoThumbnail(pageUrl, frame?.result);
    if (src) return normalizeVideoThumbnail(savedUrl, src);
  } catch {
    // 画像が取得できない場合も保存やほかの補完は続ける。
  }
}

// 投稿日時とニコニコの投稿者をまとめて取得する。作品タグは保存時だけ読み取る。
// 一覧ページや移動先の情報が混ざらないよう、取得後に投稿の URL を照合する。
async function postInfoInTab(
  tabId: number,
  expected: string,
  { documentId, network, revisit }: { documentId?: string; network?: SocialNetwork; revisit?: boolean } = {},
) {
  if (isManualOnlyUrl(expected)) return;

  try {
    const [frame] = await webext().scripting.executeScript({
      target: { tabId, ...(documentId ? { documentIds: [documentId] } : {}) },
      func: readPageMetadata,
      args: [null, true, !revisit, true],
    });

    const page = frame?.result;
    if (!page) return;
    if (
      page.url !== expected &&
      socialLink(new URL(expected).origin, page.url, network) !== expected &&
      clipPost(page.url)?.url !== expected
    )
      return;

    return {
      postedAt: firstPublication(page.publicationDates),
      nicoTags: page.nicoTags,
      nicoAuthor: page.nicoAuthor,
    };
  } catch {
    /* タブを読み取れなくてもリンクは保持する。 */
  }
}

// 手動保存では専用の確認画面に一度だけ下書きを渡す。
// ブラウザの履歴に本文や保存先の URL が残らないよう、画面にはトークンだけを渡す。
async function openReview(draft: Reviewable<Bookmark>, requestId?: string) {
  const page = webext().runtime.getURL('review.html');
  const token = '#' + (requestId ?? crypto.randomUUID());

  const receive = (
    message: { type?: string; token?: string },
    sender: chrome.runtime.MessageSender,
    respond: (value: Reviewable<Bookmark>) => void,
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

async function showBadge(tabId: number, text: string) {
  await webext()
    .action.setBadgeText({ tabId, text })
    .catch(() => {});

  setTimeout(() => {
    void webext()
      .action.setBadgeText({ tabId, text: '' })
      .catch(() => {});
  }, 2500);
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

async function savePageWithArticle(draft: BookmarkDraft, article?: ArticleText) {
  try {
    await saveBookmark(draft, 'capture', article);
    return '✓';
  } catch (error) {
    if (!article || error instanceof SavedLinkError) throw error;

    // 容量不足などで記事本文を書き込めない場合は、ブックマークだけを保存する。
    await saveBookmark(draft);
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
) {
  if (confirmBeforeSave || imageCandidate) {
    const preview = await saveBookmark(draft, 'capture', undefined, undefined, undefined, true);
    if (!preview.review) {
      await showBadge(tabId, '!');
      return 'failed';
    }

    // 既存のサムネイル・画像なしの指定・手動添付は再保存でも優先する。
    const offerImage =
      imageCandidate && preview.pageImage === undefined && !preview.attachments?.images.length;
    if (confirmBeforeSave || offerImage) {
      try {
        await openReview(
          {
            ...preview,
            review: {
              ...preview.review,
              ...(offerImage && { pageImageCandidate: imageCandidate }),
              ...(article && { article: { text: article.text, truncated: article.truncated } }),
            },
          },
          requestId,
        );
        return 'review';
      } catch (error) {
        // 確認が必須なら、画面を開けないときも未保存のままにする。
        // 即時保存の設定で画像候補だけを確認する場合は、候補を使わずに保存できる。
        if (confirmBeforeSave) throw error;
      }
    }
  }

  const badge = await savePageWithArticle(draft, article);
  await showBadge(tabId, badge);
  return badge === 'URL' ? 'link-only' : 'saved';
}

// 右クリック、キーボード、サイドパネルで同じ保存設定と確認画面を使う。
async function capturePage(
  tab: chrome.tabs.Tab,
  pageUrl = tab.url,
  selection?: chrome.contextMenus.OnClickData,
  requestId?: string,
) {
  const tabId = tab.id;
  if (tabId == null) return;

  try {
    if (!pageUrl || !safeUrl(pageUrl))
      throw new UserError(uiText('このページは保存できません。', 'This page can’t be saved.'));

    // コメント欄など別の人のリンクも選べるため、候補は保存済みの投稿者と分けて必ず確認する。
    if (selection?.menuItemId === channelCommand) {
      const candidate = youtubeChannelDraft(selection, tab);
      if (!candidate) return showBadge(tabId, '!');

      const { youtubeChannel, ...video } = candidate;
      const draft = await reviewYoutubeChannel(video, pageUrl);
      if (!draft.review) return showBadge(tabId, '!');
      await openReview({ ...draft, review: { ...draft.review, youtubeChannel } });
      return;
    }

    const manualOnly = isManualOnlyUrl(pageUrl);
    const { confirmBeforeSave, indexArticles } = await getSettings();

    // 選択範囲は説明への追記として扱う。手動保存専用のサイトでは必ず確認を挟む。
    const submitPost = async (draft: BookmarkDraft) => {
      const mode = selection ? 'append-description' : 'capture';
      const preview = manualOnly || confirmBeforeSave;
      const source =
        selection?.menuItemId === descriptionCommand ? { network: 'youtube' as const, pageUrl } : undefined;
      const pageImage = await videoThumbnailInTab(tabId, pageUrl, draft.url);
      const result = await saveBookmark(
        pageImage ? { ...draft, pageImage } : draft,
        mode,
        undefined,
        undefined,
        source,
        preview,
      );
      if (result.review) {
        await openReview(result, requestId);
        return 'review';
      }
      await showBadge(tabId, '✓');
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

    return await submitPage(tabId, draft, confirmBeforeSave, article, imageCandidate, requestId);
  } catch (error) {
    if (error instanceof SavedLinkError) {
      await showBadge(tabId, error.trashed ? '!' : '✓');
      return error.trashed ? 'trash' : 'duplicate';
    }
    await showBadge(tabId, '!');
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
      if (!['edit', 'tags', 'search'].includes(kind) || typeof id !== 'string' || !id || id.length > 8500)
        return false;
      launchLibrary(sender.tab)
        .then((tabId) => visitLibrary(tabId, { kind, id }))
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
        return (await capturePage(tab, tab.url, undefined, id)) || 'failed';
      })
      .then(reply, () => reply('unavailable'));
    return true;
  });
}

webext().contextMenus?.onClicked.addListener((info, tab) => {
  if (!tab) return;
  if (info.menuItemId === bookmarkCommand) void capturePage(tab, info.pageUrl);
  if (info.menuItemId === manualLinkCommand && info.linkUrl && isManualOnlyUrl(info.linkUrl))
    void capturePage(tab, info.linkUrl);
  if (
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

async function refreshSocialItem(tabId: number, url: string, signal: AbortSignal) {
  const { origin, pathname } = new URL(url);
  const hint = pathname.startsWith('/notes/') ? 'misskey' : mastodonStatus(pathname) ? 'mastodon' : undefined;
  const canonical = socialLink(origin, url, hint);
  if (!canonical || signal.aborted) return;

  const network = await enabledNetwork(origin);
  if (!network || signal.aborted || socialLink(origin, url, network) !== canonical) return;

  // 処理を待っている間に連携が解除されることもあるため、取得の前後で確認する。
  const enabled = async () =>
    !signal.aborted && (await enabledNetwork(origin)) === network && !signal.aborted;

  // データの補完が必要な場合だけ、ページの描画を一度待つ。
  let settled: Promise<void> | undefined;
  const wait = () => (settled ??= new Promise<void>((resolve) => setTimeout(resolve, 1200)));

  if (network === 'youtube' || network === 'niconico') {
    await fillSavedVideoThumbnail(
      url,
      async () => {
        await wait();
        if (!(await enabled())) return;
        const image = await videoThumbnailInTab(tabId, url, canonical);
        if (image && (await enabled())) return image;
      },
      signal,
    );
  }

  if (network === 'niconico' || network === 'seiga') {
    return fillSavedNico(
      url,
      async () => {
        await wait();
        if (!(await enabled())) return;
        const info = await postInfoInTab(tabId, canonical, { network, revisit: true });
        if (info && (await enabled())) return info;
      },
      signal,
    );
  }

  if (network === 'pixiv') {
    await fillSavedPixiv(
      url,
      async (workUrl) => {
        await wait();
        if (!(await enabled())) return;
        let work = await pixivInTab(tabId, workUrl);
        // 作者欄や作品画像が遅れて表示されることがある。再訪時だけ同じ作品をもう一度確認する。
        const needsImage =
          workUrl.includes('/artworks/') && !work?.previewUrl?.startsWith('https://i.pximg.net/img-master/');
        if (!work?.authorId || needsImage) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          if (signal.aborted || !(await enabled())) return;
          const later = await pixivInTab(tabId, workUrl);
          if (!later) return;
          work = {
            ...(work?.authorId && !later.authorId ? work : later),
            previewUrl: preferredPixivPreview(work?.previewUrl, later.previewUrl),
            coverSource: preferredPixivPreview(work?.coverSource, later.coverSource),
          };
        }
        if (work && (await enabled())) return work;
      },
      signal,
    );
  } else if (network === 'misskey' || network === 'mastodon') {
    await fillSavedSocialPost(
      canonical,
      async () => {
        if (!(await enabled())) return;
        const post = await readPublicPost(canonical, network, signal);
        if (post && (await enabled())) return post;
      },
      signal,
      network,
    );
  }

  await fillSavedPublication(
    [url, canonical],
    async () => {
      await wait();
      if (!(await enabled())) return;
      const date = (await postInfoInTab(tabId, canonical, { network, revisit: true }))?.postedAt;
      if (date && (await enabled())) return date;
    },
    signal,
  );
}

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
interface CaptureContext {
  origin: string;
  service: CaptureService;
}

function actionDisabled() {
  return new UserError(uiText('この操作の連携はオフです。', 'This action is disabled.'));
}

function attachmentsNotAllowed() {
  return new UserError(uiText('添付画像はTrueFavの画面で編集してください。', 'Edit attachments in TrueFav.'));
}

async function captureXPost(post: CapturedPost, { origin, service }: CaptureContext) {
  if (service !== 'x') throw new UserError(uiText('保存元が正しくありません。', 'Invalid source.'));

  const [settings, actions] = await Promise.all([getSettings(), getCaptureActions('x', origin)]);
  const source = post?.source;
  if (source !== 'like' && source !== 'bookmark') {
    throw new UserError(uiText('保存元が正しくありません。', 'Invalid source.'));
  }
  if (!settings.captureEnabled || !actions.includes(source)) throw actionDisabled();

  return savePost(normalizeCapture(post), settings.confirmBeforeSave);
}

async function captureSocialPost(
  message: Extract<ExtensionRequest, { type: 'SOCIAL_SAVE' }>,
  { origin, service: network }: CaptureContext,
  pageUrl: string,
  sender: chrome.runtime.MessageSender,
) {
  const { url, action } = message;
  if (network === 'x' || typeof url !== 'string' || socialLink(origin, url, network) !== url) {
    throw new UserError(uiText('投稿のリンクを確認できませんでした。', 'Couldn’t verify the post link.'));
  }

  const actionEnabled = async () => (await getCaptureActions(network, origin)).includes(action);
  if (!(await actionEnabled())) throw actionDisabled();

  // 投稿日時は公開 API の値を優先し、不明ならクリックしたカードの日時を使う。
  const usePublicApi = hasPublicReader(network);
  const post = usePublicApi ? await readPublicPost(url, network) : undefined;
  const date = publicationDate(post?.postedAt) ?? publicationDate(message.postedAt);

  // 一覧全体の日時が混ざらないよう、投稿の詳細ページでだけ不足分を補う。
  const tabId = sender.tab?.id;
  const needsInfo = !date || network === 'niconico' || network === 'seiga';
  const current = sender.tab?.url ?? pageUrl;
  const [info, pixiv, pageImage] = await Promise.all([
    needsInfo && tabId != null && socialLink(origin, pageUrl, network) === url
      ? postInfoInTab(tabId, url, { documentId: sender.documentId, network })
      : undefined,
    network === 'pixiv' && tabId != null ? pixivInTab(tabId, url, sender.documentId) : undefined,
    (network === 'youtube' || network === 'niconico') &&
    tabId != null &&
    socialLink(origin, current, network) === url
      ? videoThumbnailInTab(tabId, current, url, sender.documentId)
      : undefined,
  ]);

  // 外部 API の応答やページの読み取りを待つ間に、連携が解除されることがある。
  if ((await enabledNetwork(origin)) !== network || !(await actionEnabled())) throw actionDisabled();

  const postedAt = date ?? info?.postedAt;
  const preview = (await getSettings()).confirmBeforeSave;

  // 公開投稿を取得できない場合も、リンクは保存できるようにする。
  if (usePublicApi) {
    const draft = { url, title: '', text: post?.text ?? '', postedAt };
    const source = { network, author: post?.author };
    return saveBookmark(draft, 'capture', undefined, action, source, preview);
  }

  const title =
    network === 'youtube'
      ? youtubeTabTitle(url, sender.tab)
      : (pixiv?.title ?? clipTabTitle(url, sender.tab));
  const draft = {
    url,
    title,
    text: '',
    pixiv,
    ...(pageImage && { pageImage }),
    nicoTags: info?.nicoTags,
    nicoAuthor: info?.nicoAuthor,
    postedAt,
  };
  const source = network === 'youtube' ? { network, pageUrl } : undefined;
  return saveBookmark(draft, 'capture', undefined, action, source, preview);
}

async function confirmCapture(draft: Reviewable, changes: Annotations, { origin, service }: CaptureContext) {
  if (draft.attachments || changes.attachments !== undefined) throw attachmentsNotAllowed();
  const action = draft.review?.action;
  if (!action || !(await getCaptureActions(service, origin)).includes(action)) throw actionDisabled();

  // 下書きと実際に操作されたサイト・ボタンの組み合わせを確定時にも検証する。
  const valid =
    service === 'x'
      ? draft.kind === 'post' && draft.source === action && (await getSettings()).captureEnabled
      : draft.kind === 'bookmark' &&
        draft.social?.network === service &&
        draft.social.actions.includes(action) &&
        (socialLink(origin, draft.url, service) === draft.url ||
          // 既存の手動カードは元のURLと版をcommitReviewでも照合する。
          (service === 'youtube' && !!draft.review?.base && !!socialLink(origin, draft.url, service)));
  if (!valid)
    throw new UserError(
      uiText('保存元または連携の設定を確認してください。', 'Check the source and integration settings.'),
    );

  return commitReview(draft, changes);
}

// サイト上のパネルを開いた後に連携や全操作をオフにした場合も、候補の表示と編集を止める。
async function requirePanelAccess({ origin, service }: CaptureContext) {
  if (service === 'x' && !(await getSettings()).captureEnabled) throw actionDisabled();
  if (!(await getCaptureActions(service, origin)).length) throw actionDisabled();
}

async function panelHistory(context: CaptureContext) {
  await requirePanelAccess(context);
  const posts = await listLibraryPosts();

  // 画像の多い一覧では読み込みに時間がかかる。解除後に候補を返さないよう、完了時にも確認する。
  const { service, origin } = context;
  if (service !== 'x' && (await enabledNetwork(origin)) !== service) throw actionDisabled();
  await requirePanelAccess(context);
  return posts;
}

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
  const context: CaptureContext = { origin, service };

  switch (message.type) {
    case 'RECOVER_CAPTURE': {
      const url = await validateCaptureRecovery(message, sender, context);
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
    case 'GET_SETTINGS': {
      const [settings, actions] = await Promise.all([getSettings(), getCaptureActions(service, origin)]);
      return { ...settings, network: onX ? undefined : service, actions };
    }
    case 'GET_TAGS':
      return tagSuggestions(await panelHistory(context)).slice(0, 100);

    case 'GET_AUTHORS': {
      const { query, excludeId, offset = 0 } = message;
      if (typeof query !== 'string' || query.length > 512 || typeof excludeId !== 'string' || !excludeId)
        return [];
      if (!Number.isSafeInteger(offset) || offset < 0) return [];

      const includeChannels = service === 'youtube' && (await getSettings()).confirmBeforeSave;
      return authorHistory(await panelHistory(context), query, excludeId, offset, includeChannels);
    }

    case 'CAPTURE':
      return captureXPost(message.post, context);
    case 'SOCIAL_SAVE':
      return captureSocialPost(message, context, pageUrl, sender);

    case 'CONFIRM_CAPTURE':
      return confirmCapture(message.draft, message.changes, context);

    // サイト上の編集画面から変更できるのは、そのサイトの投稿だけ。
    case 'SAVE_ANNOTATIONS':
      if (message.changes.attachments !== undefined) throw attachmentsNotAllowed();
      await requirePanelAccess(context);
      return updateAnnotations(message.id, message.changes, (item) =>
        service === 'x'
          ? item.kind === 'post'
          : item.kind === 'bookmark' &&
            item.social?.network === service &&
            new URL(item.url).origin === origin,
      );
  }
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
        // 保存済みの添付画像は、サイト内の編集画面には送らない。
        if (data && 'attachments' in data) delete data.attachments;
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
