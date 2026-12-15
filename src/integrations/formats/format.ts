import type { Favorite } from '../../lib/types';

// カードをファイルと相互変換する。取り込んだ値の検査と保存は本体だけが行う。
export interface TransferFormat {
  readonly label: string;
  readonly extension: string;
  readonly mimeType: string;
  encode(posts: readonly Favorite[]): string;
  decode(text: string): unknown[];
}
