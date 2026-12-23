// サイトから届いた保存・確認・編集の要求。送信元と連携の登録は background.ts が照合済み。
import { captureDetails, type CapturePage } from '../integrations/capture-details';
import { authorHistory } from './author-history';
import { uiText } from './i18n';
import { publicationDate } from './publication';
import { tagSuggestions } from './query';
import {
  commitReview,
  getCaptureActions,
  getSettings,
  listLibraryPosts,
  saveBookmark,
  savePost,
  updateAnnotations,
} from './repository';
import { clipPost, socialLink, type CaptureService, type SocialNetwork } from './social';
import { readPublicPost } from './social-api';
import { enabledNetwork } from './social-sites';
import { postInfoInTab, videoThumbnailInTab } from './tab-metadata';
import type { Annotations, CapturedPost, ExtensionRequest, Reviewable } from './types';
import { UserError } from './user-error';
import { normalizeCapture } from './validation';

type SocialRequest = Exclude<ExtensionRequest, { type: 'RECOVER_CAPTURE' }>;
type SocialSave = Extract<SocialRequest, { type: 'SOCIAL_SAVE' }>;

interface CaptureContext {
  route?: (
    input: import('./profile-capture').CaptureInput,
    preview: boolean,
  ) => Promise<import('./profile-capture').CaptureReceipt | undefined>;
  origin: string;
  service: CaptureService;
  pageUrl: string;
  tab?: Pick<chrome.tabs.Tab, 'id' | 'url' | 'title'>;
  documentId?: string;
}

function actionDisabled() {
  return new UserError(uiText('この操作の連携はオフです。', 'This action is disabled.'));
}

function attachmentsNotAllowed() {
  return new UserError(uiText('添付画像はTrueFavの画面で編集してください。', 'Edit attachments in TrueFav.'));
}

// XはURLだけでなく投稿そのものを受け取る。許可された操作と投稿の形式を確かめてから保存する。
async function captureXPost(post: CapturedPost, { origin, service, route }: CaptureContext) {
  if (service !== 'x') throw new UserError(uiText('保存元が正しくありません。', 'Invalid source.'));

  const [settings, actions] = await Promise.all([getSettings(), getCaptureActions('x', origin)]);
  const source = post?.source;
  if (source !== 'like' && source !== 'bookmark') {
    throw new UserError(uiText('保存元が正しくありません。', 'Invalid source.'));
  }
  if (!settings.captureEnabled || !actions.includes(source)) throw actionDisabled();

  const normalized = normalizeCapture(post);
  return (
    (await route?.({ kind: 'post', post: normalized }, settings.confirmBeforeSave)) ??
    savePost(normalized, settings.confirmBeforeSave)
  );
}

// 一覧で操作した投稿と、ブラウザで表示中のページは異なることがある。
// ページの日時は操作元のURLで、動画の画像は現在のタブのURLで照合する。
function pageForCapture(
  { url, postedAt }: SocialSave,
  network: SocialNetwork,
  { origin, pageUrl, tab, documentId }: CaptureContext,
): CapturePage {
  const tabId = tab?.id;
  const current = tab?.url ?? pageUrl;
  // ニコニコの短縮URLも同じ作品と確認できればタイトルを使える。
  const samePost =
    tab?.url && (socialLink(origin, tab.url, network) === url || clipPost(tab.url)?.url === url);
  return {
    url,
    network,
    cardDate: publicationDate(postedAt),
    tab: samePost ? { url, title: tab.title } : undefined,
    async readInfo() {
      if (tabId == null || socialLink(origin, pageUrl, network) !== url) return;
      return postInfoInTab(tabId, url, { documentId, network });
    },
    async readThumbnail() {
      if (tabId == null || socialLink(origin, current, network) !== url) return;
      return videoThumbnailInTab(tabId, current, url, documentId);
    },
    async readWork(reader) {
      if (tabId != null) return reader(tabId, url, documentId);
    },
    readPublicPost: () => readPublicPost(url, network),
  };
}

async function captureSocialPost(message: SocialSave, context: CaptureContext) {
  const { origin, service: network, pageUrl } = context;
  const { url, action } = message;
  if (network === 'x' || typeof url !== 'string' || socialLink(origin, url, network) !== url) {
    throw new UserError(uiText('投稿のリンクを確認できませんでした。', 'Couldn’t verify the post link.'));
  }

  const actionEnabled = async () => (await getCaptureActions(network, origin)).includes(action);
  if (!(await actionEnabled())) throw actionDisabled();

  const details = await captureDetails(pageForCapture(message, network, context));

  // 情報の取得中に操作やサイトの連携がオフになった場合は保存しない。
  if ((await enabledNetwork(origin)) !== network || !(await actionEnabled())) throw actionDisabled();
  const { confirmBeforeSave } = await getSettings();

  // URLと保存元は本体で決める。外部の情報にマイタグやメモが混ざっても取り込まない。
  const { title = '', text = '', postedAt, pageImage, pixiv, nicoTags, nicoAuthor, author } = details;
  const draft = { url, title, text, postedAt, pixiv, nicoTags, nicoAuthor, ...(pageImage && { pageImage }) };
  const source = { network, author, pageUrl };
  return (
    (await context.route?.({ kind: 'bookmark', draft, action, source }, confirmBeforeSave)) ??
    saveBookmark(draft, 'capture', undefined, action, source, confirmBeforeSave)
  );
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

export async function handleSocialRequest(message: SocialRequest, context: CaptureContext) {
  const { origin, service } = context;
  switch (message.type) {
    case 'GET_SETTINGS': {
      const [settings, actions] = await Promise.all([getSettings(), getCaptureActions(service, origin)]);
      return { ...settings, network: service === 'x' ? undefined : service, actions };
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
      return captureSocialPost(message, context);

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
