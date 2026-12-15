import { UserError } from '../../lib/user-error';
import { uiText } from '../../lib/i18n';
import type { TransferFormat } from './format';

export const jsonFormat: TransferFormat = {
  label: 'JSON',
  extension: 'json',
  mimeType: 'application/json',

  encode(posts) {
    return JSON.stringify(
      {
        app: 'TrueFav',
        version: 1,
        exportedAt: new Date().toISOString(),
        posts,
      },
      null,
      2,
    );
  },

  decode(text) {
    const data = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (data?.app === 'TrueFav' && data.version === 1 && Array.isArray(data.posts)) return data.posts;
    throw new UserError(
      uiText('TrueFavのJSONバックアップを選んでください。', 'Choose a TrueFav JSON backup.'),
    );
  },
};
