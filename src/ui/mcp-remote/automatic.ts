import { uiText } from '../../lib/i18n';
import { setRemoteAutoApply, supportedAutoOps, type AutoOp } from '../../lib/mcp-remote';
import type { WriteOp } from '../../lib/mcp-request';
import { panelUpdates } from '../dialogs';
import { el } from '../elements';
import { library } from '../library-state';
import { label } from '../mcp-review';
import { hint, remoteOption, type PanelActions, type Remote } from './common';

function operationName(op: AutoOp) {
  return op === 'check'
    ? uiText('Markdownのチェックを付ける・外す', 'Check or uncheck Markdown tasks')
    : label(op);
}

const title = () => uiText('AIの変更を自動で反映', 'Apply AI changes automatically');
const timing = () =>
  uiText(
    'この端末で一覧を開いたときや同期時に、設定後に届いた変更を反映します。過去の変更・競合・発行元を確認できない変更は手動で確認します。',
    'This device applies new changes when you open your library or sync. Earlier changes, conflicts and unverified changes need your review.',
  );

export function automaticConsent(ops: readonly AutoOp[]) {
  return uiText(
    'この接続を使うすべてのAIから、次の新しい変更を確認せずに反映しますか？\n{0}',
    'Apply these new changes from all AI apps on this connection without asking?\n{0}',
    ops.map(operationName).join(' / '),
  );
}

// 接続前と接続後で権限の対応を共用する。「置き換え」全体の自動許可は作らない。
function automaticOptions(parent: HTMLElement, setup?: 'new' | 'edit') {
  const choices = new Map<AutoOp, HTMLInputElement>();
  const suggested = new Set<AutoOp>();
  for (const op of ['bookmark', 'note', 'tags', 'append', 'check'] as const) {
    const input = remoteOption(parent, operationName(op), (setup ? 'setup-auto-' : 'auto-') + op);
    choices.set(op, input);
  }
  let enabled: AutoOp[] = [];
  function update(allowed: readonly WriteOp[], memos: boolean, saved?: readonly AutoOp[]) {
    enabled = supportedAutoOps(allowed).filter((op) => op !== 'check' || memos);
    for (const [op, input] of choices) {
      input.disabled = !enabled.includes(op);
      input.parentElement!.hidden = !!setup && input.disabled;
      if (input.disabled) input.checked = false;
      else if (!setup) input.checked = !!saved?.includes(op);
      else if (setup === 'new' && !suggested.has(op)) {
        // 初回のみ候補を選んで見せ、送信前に対象の操作名を列挙して同意を取る。
        suggested.add(op);
        input.checked = true;
      }
    }
    return enabled.length;
  }
  const read = () => enabled.filter((op) => choices.get(op)?.checked);
  return { update, read, count: choices.size };
}

export function setupAutomaticOptions(existing: boolean) {
  const group = el('div', 'inbox-options');
  group.append(
    el('strong', '', title()),
    hint(
      uiText(
        'チェックを外すと毎回確認します。自動反映した変更も通常の設定に従って同期・共有されます。',
        'Clear a checkbox to review each change. Automatic changes follow your sync and sharing settings.',
      ),
    ),
  );
  const options = automaticOptions(group, existing ? 'edit' : 'new');
  group.append(hint(timing()));
  function update(allowed: readonly WriteOp[], memos: boolean) {
    group.hidden = !options.update(allowed, memos);
    return options.read();
  }
  return { group, update };
}

// 接続後は、保存した設定と編集中の選択を分ける。
export function automaticControls(state: Remote, { task }: PanelActions) {
  const box = el('details');
  box.id = 'remote-auto-apply';
  const notify = (name: string) => {
    const view = box.ownerDocument.defaultView;
    if (view && box.isConnected) box.dispatchEvent(new view.Event(name, { bubbles: true }));
  };
  const summary = el('summary');
  const body = el('div', 'inbox-body');
  const options = el('div', 'inbox-options');
  const choices = automaticOptions(options);
  const enabled = choices.update(state.allowed, state.memos, state.automaticOps);
  const feedback = hint('');
  feedback.setAttribute('role', 'status');
  function changed(ops: AutoOp[]) {
    const current = state.automaticOps ?? [];
    return current.length !== ops.length || ops.some((op) => !current.includes(op));
  }
  const save = task(
    uiText('自動反映の設定を保存', 'Save automatic approval settings'),
    async () => {
      const ops = choices.read();
      if (!changed(ops) || library.loadFailed || library.transferring) return;
      const additions = ops.filter((op) => !state.automaticOps?.includes(op));
      if (additions.length && !window.confirm(automaticConsent(additions))) return;
      await setRemoteAutoApply(state.key, ops, state);
      // 接続コードや確認中の依頼を消さず、保存した選択だけを更新する。
      state.automaticOps = ops.length ? ops : undefined;
      update();
      panelUpdates.remote?.();
      notify('truefav-auto-saved');
      feedback.textContent = uiText('自動反映の設定を保存しました。', 'Settings saved');
    },
    true,
  );
  save.id = 'remote-save-auto';
  function update() {
    const current = state.automaticOps ?? [];
    summary.textContent =
      title() + ' · ' + (current.length ? current.map(operationName).join(' / ') : uiText('オフ', 'Off'));
    save.disabled = library.loadFailed || !changed(choices.read());
    feedback.textContent = '';
  }
  options.onchange = update;
  update();
  body.append(hint(timing()), options);
  if (enabled < choices.count)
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
  // Androidでは端末固有のバックグラウンド設定を同じ欄に追加する。
  queueMicrotask(() => notify('truefav-auto-ready'));
  return box;
}
