import type { SocialAction, SocialNetwork, SavedSocialSource } from './social';
import type { PixivWork } from './pixiv';
import type { InstagramInfo } from './instagram';
import type { Attachments } from './attachments';

export interface MediaItem {
  type: 'image' | 'video';
  url: string;
  previewUrl?: string;
}

/** 保存した文中の位置。JavaScript の slice(start, end) と同じく、end の文字は含まない。 */
export interface TextLink {
  start: number;
  end: number;
  url: string;
}

/** 本文は読みやすいMarkdownのまま、解決できた参照だけを同じカードに記録する。 */
export interface NoteLink {
  kind: 'wiki' | 'markdown';
  target: string;
  id: string;
  followTitle?: true;
}

/** 本人がカードに設定した項目だけを同期する。閲覧履歴は含めない。 */
export interface DailyFields {
  journal?: string;
  later?: true;
  remind?: string;
  resume?: string;
}

// 投稿とブックマークで共通の保存項目。種類ごとに異なる部分は下の Post と Bookmark にある。
interface SavedItem {
  id: string;

  /** 投稿の本文またはページの概要。カードで折りたたむ場合も全文を残す。 */
  text: string;
  /** 空欄にした場合も手動編集として扱い、次の自動取得で元に戻さない。 */
  textEdited?: true;
  authorOverride?: string;
  /** 手動で選んだ投稿者アイコン。解除すればサイトから取得したアイコンに戻る。 */
  avatarOverride?: string;

  /** 利用者が書き込んだメモ。サイトから取得した文章とは分けておく。 */
  memo?: string;
  noteLinks?: NoteLink[];
  daily?: DailyFields;
  /** Markdown取り込み元の相対パスと別名。端末の絶対パスは保管しない。 */
  notePath?: string;
  noteAliases?: string[];
  attachments?: Attachments;

  url: string;
  savedAt: string;
  updatedAt: string;
  tags: string[];

  /** ゴミ箱に移した段階では、カードも別に保存した記事本文も復元できる。 */
  trashedAt?: string;
  deletedAt?: string;
  purged?: true;
}

export interface Post extends SavedItem {
  kind: 'post';
  author: { name: string; handle: string; avatarUrl?: string };
  postedAt: string | null;
  media: MediaItem[];
  links: string[];
  textLinks?: TextLink[];
  source: 'like' | 'bookmark' | 'manual' | 'import';
}

// ファイル名と照合用の情報だけをカードに残す。実体と参照先はこの端末の保存領域で管理する。
export interface LocalFileInfo {
  name: string;
  size: number;
  modified: number;
  sha256?: string;
}

export interface Bookmark extends SavedItem {
  kind: 'bookmark';
  title: string;
  /** 共有時に投稿URLへ変換した元のリンク。通常のURLと分け、AIの共有項目には加えない。 */
  originalShortUrl?: string;
  /** ページの共有画像または動画に対応するサムネイルのURL。空文字は利用者による解除。 */
  pageImage?: string;
  file?: LocalFileInfo;
  /** 端末ファイルに手動で関連付けたクラウドのリンク。MCPには共有しない。 */
  fileCloudUrl?: string;

  social?: SavedSocialSource;
  pixiv?: PixivWork;
  /** ニコニコの投稿者情報。ユーザーIDは数字、チャンネルIDは ch で始まる。 */
  nicoAuthor?: { name: string; id?: string };
  /** 保存時に作品に付いていたタグ。利用者が付けたマイタグとは別に扱う。 */
  nicoTags?: string[];
  instagram?: InstagramInfo;
  /** 手動で登録したチャンネルのURL。空文字は投稿者名の @ハンドル もリンクにしない。 */
  youtubeChannel?: string;

  /** 公開日時。時刻が分からないときは日付だけを残す。 */
  postedAt?: string;
  /** 編集画面で削除した公開日時を、次の自動取得で復活させない。 */
  postedAtCleared?: true;
}

export type Favorite = Post | Bookmark;

// 確認画面を開いている間に別のタブで編集・削除されたかを判定するため、編集前の版を渡す。
export type Reviewable<T extends Favorite = Favorite> = T & {
  review?: {
    base: string | null;
    action?: SocialAction;
    /** 右クリックで選んだ候補。確認して保存するまではカードの登録先と区別する。 */
    youtubeChannel?: string;
    /** 引用を確認するときはメモの追記箇所を表示する。永続化しない。 */
    quote?: true;
    /** 拡張の確認画面に一度だけ渡す。未選択の画像や記事本文をカードに含めない。 */
    pageImageCandidate?: string;
    article?: import('./article').ArticleText;
  };
};

export type Annotations = Partial<
  Pick<
    Bookmark,
    'tags' | 'memo' | 'authorOverride' | 'avatarOverride' | 'youtubeChannel' | 'text' | 'attachments'
  >
>;

export type BookmarkDraft = Pick<
  Bookmark,
  | 'url'
  | 'originalShortUrl'
  | 'title'
  | 'pageImage'
  | 'file'
  | 'fileCloudUrl'
  | 'text'
  | 'memo'
  | 'postedAt'
  | 'pixiv'
  | 'nicoAuthor'
  | 'nicoTags'
  | 'instagram'
  | 'youtubeChannel'
  | 'authorOverride'
  | 'avatarOverride'
  | 'textEdited'
  | 'attachments'
> & { tags?: string[] };

export type CapturedPost = Omit<
  Post,
  | 'savedAt'
  | 'updatedAt'
  | 'tags'
  | 'memo'
  | 'daily'
  | 'noteLinks'
  | 'notePath'
  | 'noteAliases'
  | 'authorOverride'
  | 'avatarOverride'
  | 'textEdited'
  | 'attachments'
> & { tags?: string[] };

export interface Settings {
  captureEnabled: boolean;
  confirmBeforeSave: boolean;
  tagPromptEnabled: boolean;
  indexArticles: boolean;
  domainTags: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  captureEnabled: true,
  confirmBeforeSave: true,
  tagPromptEnabled: false,
  indexArticles: true,
  domainTags: true,
};

export type WorkTagSite = 'pixiv' | 'niconico' | 'seiga';
export const QUERY_KINDS = [
  'all',
  'articles',
  'files',
  'image',
  'video',
  'links',
  'text',
  'untagged',
] as const;
export const JOURNAL_MODES = ['include', 'exclude', 'only'] as const;

export interface Query {
  text?: string;
  tags?: string[];
  sourceSite?: string;
  untagged?: boolean;
  journal?: (typeof JOURNAL_MODES)[number];
  author?: { key: string; label: string };
  workTag?: { site: WorkTagSite; name: string };
  kind?: (typeof QUERY_KINDS)[number];
  sort?: 'saved-desc' | 'saved-asc' | 'posted-desc' | 'posted-asc';
}

export type CaptureSettings = Settings & { actions: SocialAction[]; network?: SocialNetwork };

export type ExtensionRequest =
  | { type: 'CAPTURE'; post: CapturedPost }
  | { type: 'SOCIAL_SAVE'; url: string; action: SocialAction; postedAt?: string }
  | { type: 'RECOVER_CAPTURE'; action: SocialAction; url?: string }
  | { type: 'CONFIRM_CAPTURE'; draft: Reviewable; changes: Annotations }
  | { type: 'GET_TAGS' }
  | { type: 'GET_AUTHORS'; query: string; excludeId: string; offset?: number }
  | { type: 'SAVE_ANNOTATIONS'; id: string; changes: Annotations }
  | { type: 'GET_SETTINGS' };

export type ExtensionResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string; savedLink?: 'duplicate' | 'trash' };
