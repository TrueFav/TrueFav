import { UserError } from '../../lib/user-error';
import { uiText } from '../../lib/i18n';
import type { TransferFormat } from './format';

// 形式を追加するときのひな形。標準版では index.ts に登録しない。
export const exampleFormat: TransferFormat = {
  label: 'TFCARDS',
  extension: 'tfcards',
  mimeType: 'application/vnd.truefav.cards+json',

  encode(posts) {
    return JSON.stringify({ format: 'truefav-example', version: 1, cards: posts });
  },

  decode(text) {
    const data = JSON.parse(text);
    if (data?.format !== 'truefav-example' || data.version !== 1 || !Array.isArray(data.cards)) {
      throw new UserError(uiText('このファイル形式には対応していません。', 'Unsupported file format.'));
    }

    // ここではファイルの構造だけ確認する。カードごとの検査は共通処理に任せる。
    return data.cards;
  },
};
