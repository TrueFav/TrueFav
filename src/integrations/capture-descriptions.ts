import { uiText } from '../lib/i18n';
import type { CaptureService, InstanceNetwork } from '../lib/social';

// 何を取得するかを設定画面で案内する。ここに説明を足しても自動保存は有効にならない。
// 画面を開いたときの言語で、表示対象のサービスだけ文言を組み立てる。
export const socialDescriptions: Record<CaptureService, () => string> = {
  x: () =>
    uiText(
      '表示中の投稿から本文、投稿者、画像のURLなどを保存します。',
      'Save text, author and image URLs from the visible post.',
    ),
  pixiv: () => uiText('作品名、作者、タグを保存します。', 'Save the title, creator and tags.'),
  youtube: () =>
    uiText(
      '動画のURLとタイトルを保存します。再生ページでチャンネルのリンクを右クリックすると、投稿者を登録できます。',
      'Save the video URL and title. Right-click a channel link on the video page to set the creator.',
    ),
  bluesky: () =>
    uiText(
      'ログインなしで表示できるBlueskyの投稿から本文、投稿者、投稿日時を取得します。',
      'Get text, author and date from Bluesky posts visible without signing in.',
    ),
  misskey: () =>
    uiText(
      '「パブリック」「ホーム」でログインなしに読めるノートの本文、投稿者、投稿日時を取得します。',
      'Get text, author and date from Public and Home notes available without signing in.',
    ),
  instagram: () =>
    uiText(
      '投稿やリールのURLを手動で保存します。再生時にInstagramから投稿を読み込みます。',
      'Save post and reel URLs manually. Playback loads content from Instagram.',
    ),
  tiktok: () =>
    uiText('動画や写真のURLと操作の種類を記録します。', 'Save the video or photo URL and action type.'),
  niconico: () =>
    uiText(
      '視聴ページから動画のURL、タイトル、投稿者名と検索用のタグを保存します。再訪時に不足している投稿者情報を補います。',
      'Save the video URL, title, creator and searchable tags. Reopen to fill in missing creator details.',
    ),
  seiga: () =>
    uiText(
      '個別ページからイラストのURL、タイトル、投稿者名と検索用のタグを保存します。再訪時に不足している投稿者情報を補います。',
      'Save the illustration URL, title, creator and searchable tags. Reopen to fill in missing creator details.',
    ),
  mastodon: () =>
    uiText(
      'ログインなしに読める公開・未収載の投稿は本文、投稿者、投稿日時も取得します。',
      'Get text, author and date from public and unlisted posts available without signing in.',
    ),
  threads: () => uiText('投稿のURLを手動で保存します。', 'Save post URLs manually.'),
  reddit: () => uiText('投稿のURLを手動で保存します。', 'Save post URLs manually.'),
};

// 独自サーバーの入力例。接続先の検証は本体の instanceOrigin で行う。
export const instanceExamples: Record<InstanceNetwork, () => string> = {
  misskey: () => uiText('例）misskey.design', 'e.g. misskey.design'),
  mastodon: () => uiText('例）mstdn.jp', 'e.g. mstdn.jp'),
};

// 特定のサーバーだけに適用される案内は、他の同種サービスには表示しない。
export function captureTerms(network: CaptureService, origin: string) {
  if (network !== 'misskey' || new URL(origin).hostname !== 'misskey.io') return;
  return {
    label: uiText('Misskey.ioの利用規約', 'Misskey.io terms'),
    href: 'https://support.misskey.io/ja/articles/14193143-%E5%88%A9%E7%94%A8%E8%A6%8F%E7%B4%84',
    notice: uiText(
      'では、個人利用の範囲を超えるデータ収集を禁止し、年間500件以上の収集には事前連絡を求めています。',
      ' prohibit collecting data beyond personal use and require advance contact for 500 or more items per year.',
    ),
  };
}
