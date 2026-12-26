import { uiText } from '../../lib/i18n';
import { setRemoteAutoApply, supportedAutoOps, type AutoOp } from '../../lib/mcp-remote';
import { el } from '../elements';
import { library } from '../library-state';
import { label } from '../mcp-review';
import { hint, remoteOption, type PanelActions, type Remote } from './common';

function operationName(op: AutoOp) {
  return op === 'check'
    ? uiText('Markdownのチェックを付ける・外す', 'Check or uncheck Markdown tasks')
    : label(op);
}

// 書き込みを許可しただけでは自動反映しない。保存した設定と編集中の選択を分ける。
export function automaticControls(state: Remote, { task }: PanelActions) {
  const box = el('details');
  box.id = 'remote-auto-apply';
  const summary = el('summary');
  const body = el('div', 'inbox-body');
  const options = el('div', 'inbox-options');
  const enabled = supportedAutoOps(state.allowed).filter((op) => op !== 'check' || state.memos);
  const choices = new Map<AutoOp, HTMLInputElement>();
  for (const op of ['note', 'append', 'check'] as const) {
    const input = remoteOption(options, operationName(op), 'auto-' + op);
    input.disabled = !enabled.includes(op);
    input.checked = !input.disabled && !!state.automaticOps?.includes(op);
    choices.set(op, input);
  }
  const feedback = hint('');
  feedback.setAttribute('role', 'status');
  function read() {
    return enabled.filter((op) => choices.get(op)?.checked);
  }
  function changed(ops: AutoOp[]) {
    const current = state.automaticOps ?? [];
    return current.length !== ops.length || ops.some((op) => !current.includes(op));
  }
  const save = task(
    uiText('自動反映の設定を保存', 'Save automatic approval settings'),
    async () => {
      const ops = read();
      if (!changed(ops) || library.loadFailed || library.transferring) return;
      const additions = ops.filter((op) => !state.automaticOps?.includes(op));
      if (
        additions.length &&
        !window.confirm(
          uiText(
            'この接続を使うすべてのAIから、次の新しい依頼を確認せずに反映しますか？\n{0}',
            'Apply these new requests from all AI apps on this connection without asking?\n{0}',
            additions.map(operationName).join(' / '),
          ),
        )
      )
        return;
      await setRemoteAutoApply(state.key, ops, state);
      // 接続コードや確認中の依頼を消さず、保存した選択だけを更新する。
      state.automaticOps = ops.length ? ops : undefined;
      update();
      feedback.textContent = uiText('自動反映の設定を保存しました。', 'Settings saved');
    },
    true,
  );
  save.id = 'remote-save-auto';
  function update() {
    const current = state.automaticOps ?? [];
    summary.textContent =
      uiText('AIの依頼を自動で反映', 'Apply AI requests automatically') +
      ' · ' +
      (current.length ? current.map(operationName).join(' / ') : uiText('オフ', 'Off'));
    save.disabled = library.loadFailed || !changed(read());
    feedback.textContent = '';
  }
  options.onchange = update;
  update();
  body.append(
    hint(
      uiText(
        'この端末でTrueFavの一覧やアプリを表示している間だけ、この接続を使うすべてのAIからの新しい依頼が対象になります。すでに届いた依頼は手動で確認してください。',
        'This applies to new requests from all AI apps on this connection, only while the TrueFav library or app is visible on this device. Review earlier requests manually.',
      ),
    ),
    options,
  );
  if (enabled.length < choices.size)
    body.append(
      hint(
        uiText(
          '「共有設定を変更」で許可した操作だけ選べます。チェックの変更には「メモを置き換え」の許可が必要です。',
          'Only operations allowed in Edit sharing settings are available. Checking or unchecking tasks requires permission to replace notes.',
        ),
      ),
    );
  body.append(
    hint(
      uiText(
        'AIの誤った依頼も確認なしで反映され、通常の設定に従って同期・共有されます。本文の書き換えや競合する依頼は確認が必要です。反映後に編集していないカードは変更履歴から取り消せます。',
        'Even mistaken requests can change cards without review. Normal sync and sharing settings apply. Rewriting text and conflicting requests still require review. You can undo changes in history if the card has not been edited since.',
      ),
    ),
    save,
    feedback,
  );
  box.append(summary, body);
  return box;
}
