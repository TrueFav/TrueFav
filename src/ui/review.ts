import { UserError } from '../lib/user-error';
import { webext } from '../lib/extension';
import { currentLanguage, uiText } from '../lib/i18n';
import { CapturePopover } from '../content/popover';
import { commitReview, listLibraryPosts } from '../lib/repository';
import { tagSuggestions } from '../lib/query';
import { authorHistory } from '../lib/author-history';
import { youtubeVideoId } from '../lib/social';
import type { Bookmark, Reviewable } from '../lib/types';

document.documentElement.lang = currentLanguage();
if (currentLanguage() !== 'ja') {
  document.title = uiText('保存内容を確認 · TrueFav', 'Review before saving · TrueFav');
  document.querySelector('p')!.textContent = uiText('保存内容を確認しています…', 'Loading draft…');
}

// 確認画面の識別子ごとに結果を通知する。カード本文やURLは送信しない。
const outcome = new BroadcastChannel('truefav:review:' + location.hash.slice(1));
let finished = false;
addEventListener(
  'pagehide',
  () => {
    if (!finished) outcome.postMessage({ status: 'cancelled' });
    outcome.close();
  },
  { once: true },
);
async function start() {
  // URLの末尾に付けた識別子を使って、この確認画面に対応する下書きを受け取る。
  const draft: Reviewable<Bookmark> | undefined = await webext().runtime.sendMessage({
    type: 'GET_MANUAL_DRAFT',
    token: location.hash,
  });
  if (!draft?.review) throw new UserError(uiText('下書きが見つかりません。', 'Draft not found.'));

  // この画面では利用者が確認したときだけ保存する。即時保存の呼び出しはエラーにする。
  const editor = new CapturePopover({
    standalone: true,
    tags: async () => tagSuggestions(await listLibraryPosts()).slice(0, 100),
    authors: async (query, excludeId, offset) =>
      authorHistory(await listLibraryPosts(), query, excludeId, offset, !!youtubeVideoId(draft.url)),
    confirm: async (post, changes) => {
      try {
        await commitReview(post, changes, draft.review?.article);
        finished = true;
        outcome.postMessage({ status: 'saved', id: post.id });
      } catch (error) {
        outcome.postMessage({ status: 'failed' });
        throw error;
      }
    },
    save: async () => {
      throw new UserError(uiText('保存前に内容を確認してください。', 'Review the item before saving.'));
    },
  });

  editor.showCapture(draft, undefined, true);
  document.querySelector('p')!.remove();
}

void start().catch(() => {
  finished = true;
  outcome.postMessage({ status: 'failed' });
  document.querySelector('p')!.textContent = uiText(
    '下書きを開けませんでした。この画面を閉じて、元のページからもう一度お試しください。',
    'Couldn’t open the draft. Close this window and try again from the original page.',
  );
});
