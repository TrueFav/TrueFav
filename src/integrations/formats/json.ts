import { UserError } from '../../lib/user-error';
import { uiText } from '../../lib/i18n';
import { noteKey, noteUrl } from '../../lib/note-url';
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
        // 一覧を書き出して別のソフトで開いても、独立メモに架空のリンクを表示させない。
        posts: posts.map((post) => {
          const key = noteKey(post.url);
          return key ? { ...post, url: undefined, noteKey: key } : post;
        }),
      },
      null,
      2,
    );
  },

  decode(text) {
    const data = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (data?.app === 'TrueFav' && data.version === 1 && Array.isArray(data.posts))
      return data.posts.map((post: unknown) => {
        if (!post || typeof post !== 'object' || !('noteKey' in post)) return post;
        if ('url' in post) return;
        return { ...post, url: noteUrl(post.noteKey) };
      });
    throw new UserError(
      uiText('TrueFavのJSONバックアップを選んでください。', 'Choose a TrueFav JSON backup.'),
    );
  },
};
