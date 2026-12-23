import { deliverCapture, type ChooseDestination } from '../lib/profile-capture';
import { prepareCapture } from '../lib/profile-capture-draft';
import { profiles } from '../lib/profiles';
import { UserError, userErrorMessage } from '../lib/user-error';
import { webext } from '../lib/extension';
import { currentLanguage, uiText } from '../lib/i18n';
import { CapturePopover } from '../content/popover';
import { commitReview, listLibraryPosts } from '../lib/repository';
import { tagSuggestions } from '../lib/query';
import { authorHistory } from '../lib/author-history';
import { youtubeVideoId } from '../lib/social';
import type { Reviewable } from '../lib/types';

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
// 保存先の決定前にメインの既存カードや候補を読まない。今回の選択は既定値に書き戻さない。
async function chooseLibrary(request: ChooseDestination) {
  const panel = document.createElement('form');
  panel.id = 'capture-destination';
  const heading = document.createElement('label');
  heading.htmlFor = 'capture-library';
  heading.textContent = uiText('今回の保存先', 'Destination for this save');
  const choices = document.createElement('select');
  choices.id = heading.htmlFor;
  choices.append(new Option(uiText('メイン', 'Main'), ''));
  for (const { descriptor } of await profiles()) choices.append(new Option(descriptor.name, descriptor.id));
  choices.value = request.defaultId;
  const address = document.createElement('div');
  address.dir = 'auto';
  address.textContent =
    request.choose.kind === 'bookmark' ? request.choose.draft.url : request.choose.post.url;
  const hint = document.createElement('div');
  hint.textContent = uiText(
    '追加プロファイルは、一覧を開いてロックを解除してから選んでください。既定の保存先は変わりません。',
    'Open and unlock an additional profile before choosing it. Your default stays the same.',
  );
  const submit = document.createElement('button');
  submit.textContent = uiText('保存内容を確認', 'Review item');
  submit.disabled = choices.selectedIndex < 0;
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = uiText('キャンセル', 'Cancel');
  cancel.onclick = () => window.close();
  const alert = document.createElement('div');
  alert.setAttribute('role', 'alert');
  choices.onchange = () => {
    submit.disabled = false;
    alert.textContent = '';
  };
  panel.append(heading, choices, address, hint, alert, submit, cancel);
  document.querySelector('p')!.hidden = true;
  document.body.append(panel);
  choices.focus();
  return new Promise<Reviewable>((resolve) => {
    panel.onsubmit = (event) => {
      event.preventDefault();
      if (submit.disabled || choices.selectedIndex < 0) return;
      const id = choices.value;
      submit.disabled = choices.disabled = true;
      void (async () => {
        if (id) {
          await deliverCapture(id, request.choose, true);
          finished = true;
          outcome.postMessage({ status: 'profile-review' });
          window.close();
          return;
        }
        const preview = await prepareCapture(request.choose, true);
        if (!preview.review) throw new Error('No preview');
        panel.remove();
        resolve(preview);
      })().catch((error) => {
        alert.textContent = userErrorMessage(error, uiText('保存できませんでした。', 'Couldn’t save.'));
        submit.disabled = choices.disabled = false;
      });
    };
  });
}
async function start() {
  // URLの末尾に付けた識別子を使って、この確認画面に対応する下書きを受け取る。
  const request: Reviewable | ChooseDestination | undefined = await webext().runtime.sendMessage({
    type: 'GET_MANUAL_DRAFT',
    token: location.hash,
  });
  const draft = request && 'choose' in request ? await chooseLibrary(request) : request;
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
