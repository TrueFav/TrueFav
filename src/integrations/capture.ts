import type { SocialAction, SocialNetwork } from '../lib/social';
import type { CaptureHealth } from '../content/capture-health';
import type { CapturedPost, CaptureSettings, Post, Reviewable } from '../lib/types';
import { startCapture } from './x/capture';
import { pixiv } from './pixiv/capture';
import { youtube } from './youtube/capture';
import { bluesky } from './bluesky/capture';
import { misskey } from './misskey/capture';
import { tiktok } from './tiktok/capture';
import { niconico } from './niconico/capture';
import { seiga } from './seiga/capture';
import { mastodon } from './mastodon/capture';

// X はURLの代わりに投稿そのものを渡す。既存の投稿ID・画像・リンクをそのまま使う。
export interface CaptureHooks {
  health?: CaptureHealth;
  settings(): Pick<CaptureSettings, 'captureEnabled' | 'tagPromptEnabled' | 'actions'>;
  save(post: CapturedPost): Promise<Reviewable<Post> | import('../lib/profile-capture').CaptureReceipt>;
  saved(
    post: Reviewable<Post> | import('../lib/profile-capture').CaptureReceipt,
    anchor: Element,
    prompt: boolean,
  ): void;
  failed(error: unknown, retry: () => Promise<void>, anchor?: Element): void;
}

export const postAdapters: { x?: (doc: Document, hooks: CaptureHooks) => () => void } = {
  x: startCapture,
};

// クリック時に保存候補を作り、保存の直前に active() で選択状態、current() で投稿の一致を再確認する。
export interface SocialIntent {
  url: string;
  action: SocialAction;
  element: Element;
  notice?: RegExp;
  active(): boolean;
  current?(): boolean;
  // 項目が描き直されるメニューでは、選択状態を読み直せる範囲を監視する。
  watchRoot?: Element;
  // 選択済みのボタンでも target() が同じURL・操作を返す場合に使う。
  // 置換時は同じ親の同じ位置に限り、新しい要素の current() と active() で確認する。
  followReplacement?: boolean;
  // メニューを開いた段階では、次の選択にURLだけ引き継ぐ。
  menu?: boolean;
  wait?: number;
}

// 各サービスは操作の判定だけを担当する。保存確認、許可の確認、データベース操作は本体に任せる。
export interface CaptureAdapter {
  target(element: Element, menuUrl?: string): SocialIntent | undefined;

  // 一覧から日時を読むときの、投稿1件の範囲。
  cardSelector?: string;

  // メニューを別の場所に開くサイトだけが使う。
  inMenu?(element: Element): boolean;
  watchBookmarks?(
    document: Document,
    saved: (url: string, element: Element) => void,
    enabled: () => boolean,
  ): () => void;
}

// 自動保存を外すときはここの登録と import を外す。保存済みカードの読み方は本体に残す。
export const captureAdapters: Partial<Record<SocialNetwork, CaptureAdapter>> = {
  pixiv,
  youtube,
  bluesky,
  misskey,
  tiktok,
  niconico,
  seiga,
  mastodon,
};
