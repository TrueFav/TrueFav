import { uiText } from '../../lib/i18n';
import { el } from '../elements';
import { label } from '../mcp-review';
import { hint, type Remote } from './common';

export function replacementNotice() {
  return uiText(
    'チェックの変更だけなら「メモの抜粋と単独メモ」とチェック操作を選びます。「メモを置き換え」はチェックの変更に加え、AIが読んだ版と一致する場合に本文や書式全体を書き換えられます。',
    'To allow only checkbox changes, share notes and enable task checkboxes. Replace note includes checkbox changes and allows rewriting the full text and formatting if the version AI read still matches.',
  );
}

export function checkOnlyNotice() {
  return uiText(
    'メモの本文や書式を置き換えることはできません。',
    'This does not allow replacing note text or formatting.',
  );
}

export function automaticNotice() {
  return uiText(
    'この接続で書き込みを許可したすべてのAIから、許可した操作を確認なしで自動反映します。誤った変更も通常の設定に従って同期・共有されます。',
    'Allowed actions from all AI apps with write access on this connection apply automatically without further approval. Even mistakes can sync and be shared under your usual settings.',
  );
}

export function automaticPending() {
  return uiText(
    '自動反映はまだ始まっていません。開始前に届いた変更は手動で確認します。',
    'Automatic changes have not started yet. Review earlier changes manually.',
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
      hint(ops.map(label).join(' / ')),
      hint(
        uiText(
          'この端末で一覧を開いたときや同期時に、開始後に届いた変更を反映します。以前の変更、競合、発行元を確認できない変更は「変更を確認」で確認してください。',
          'When you open your library or sync, this device applies changes received after activation. Use Review changes for earlier changes, conflicts and unverified changes.',
        ),
      ),
    );
    if (state.allowed.includes('check')) body.append(hint(checkOnlyNotice()));
    body.append(
      hint(
        uiText(
          '操作の許可は「共有設定を変更」で外せます。反映後に編集していないカードは「AIの変更履歴」から取り消せます。',
          'Remove permissions in Edit sharing settings. You can undo a change in AI change history if the card has not been edited since.',
        ),
      ),
    );
  } else {
    body.append(hint(automaticPending()));
  }
  box.append(el('summary', '', title), body);
  queueMicrotask(() => {
    const view = box.ownerDocument.defaultView;
    if (view && box.isConnected) box.dispatchEvent(new view.Event('truefav-auto-ready', { bubbles: true }));
  });
  return box;
}
