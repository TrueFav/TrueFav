import { uiText } from '../../lib/i18n';
import type { AutoOp } from '../../lib/mcp-remote';
import { el } from '../elements';
import { label } from '../mcp-review';
import { hint, type Remote } from './common';

function operationName(op: AutoOp) {
  return op === 'check'
    ? uiText('Markdownのチェックを付ける・外す', 'Check or uncheck Markdown tasks')
    : label(op);
}

export function replacementNotice() {
  return uiText(
    'メモを共有して置き換えを許可すると、チェックの変更も反映します。本文や書式の書き換えは、AIが読んだ版と一致する場合だけ自動で反映します。',
    'Sharing notes and allowing replacements also lets AI toggle checkboxes. Text or formatting changes apply automatically only when the note matches the version AI read.',
  );
}

export function automaticNotice() {
  return uiText(
    'この接続で書き込みを許可したすべてのAIから、許可した操作を確認せずに反映します。誤った変更も通常の設定に従って同期・共有されます。',
    'Allowed actions from all AI apps with write access on this connection apply without further approval. Even mistakes can sync and be shared under your usual settings.',
  );
}

// 通常の自動反映は書き込みの許可に従う。Androidだけが、ここに別の端末許可を追加する。
export function automaticControls(state: Remote) {
  const box = el('details');
  box.id = 'remote-auto-apply';
  const title = uiText('AIの変更を自動で反映', 'Apply AI changes automatically');
  const ops = state.automaticOps ?? [];
  const body = el('div', 'inbox-body');
  if (ops.length) {
    body.append(
      hint(ops.map(operationName).join(' / ')),
      hint(
        uiText(
          'この端末で一覧を開いたときや同期時に、開始後に届いた変更を反映します。以前の変更、競合、発行元を確認できない変更は「変更を確認」で確認してください。',
          'When you open your library or sync, this device applies changes received after activation. Use Review changes for earlier changes, conflicts and unverified changes.',
        ),
      ),
    );
    if (state.allowed.includes('replace')) body.append(hint(replacementNotice()));
    body.append(
      hint(
        uiText(
          '操作の許可は「共有設定を変更」で外せます。反映後に編集していないカードは「AIの変更履歴」から取り消せます。',
          'Remove permissions in Edit sharing settings. You can undo a change in AI change history if the card has not been edited since.',
        ),
      ),
    );
  } else {
    body.append(hint(uiText('変更は手動で確認します。', 'Review changes manually.')));
  }
  box.append(el('summary', '', title), body);
  queueMicrotask(() => {
    const view = box.ownerDocument.defaultView;
    if (view && box.isConnected) box.dispatchEvent(new view.Event('truefav-auto-ready', { bubbles: true }));
  });
  return box;
}
