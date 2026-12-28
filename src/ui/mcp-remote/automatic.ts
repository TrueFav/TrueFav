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

export function automaticPending() {
  return uiText(
    '自動反映はまだ始まっていません。開始前に届いた変更は手動で確認します。',
    'Automatic changes have not started yet. Review earlier changes manually.',
  );
}

// 操作一覧はAIアプリごとに異なるため、表示中の接続からは取得できない。
const statusHelp = () =>
  hint(
    uiText(
      '公式MCPで書き込みを許可したAIは get_change_status で変更の反映結果を確認できます。',
      'On the official MCP server, AI apps with write access can check the outcome of changes with get_change_status.',
    ),
  );
const refreshHelp = () =>
  hint(
    uiText(
      'ChatGPTに直接登録した場合は「プラグイン」で TrueFav MCP を開き、「Refresh（更新）」があれば選んでから新しい会話で確認してください。',
      'If you added the connection directly in ChatGPT, open TrueFav MCP under Plugins, select Refresh if available, then check in a new chat.',
    ),
  );

export function toolPermissionsHelp() {
  const help = el('details', 'remote-tool-help');
  help.append(
    el('summary', '', uiText('AI側の操作名と許可の関係', 'How permissions map to AI tools')),
    hint(
      uiText(
        '以下はAI側の名前です。ここで個別にオンにする項目はありません。確認のために許可を増やす必要はありません。',
        'These names appear on the AI side. They have no separate switches here. You can check them without granting more access.',
      ),
    ),
    statusHelp(),
    hint(
      uiText(
        '「メモの抜粋と単独メモ」と「メモを置き換え」の両方を許可すると、チェックの変更（set_checklist_item）と本文の置き換え（replace_memo）ができます。readVersion は置き換え前にメモの版を照合するための情報です。',
        'Allowing both note sharing and Replace note lets AI change checkboxes (set_checklist_item) and replace text (replace_memo). The readVersion field identifies the version AI read before replacing text.',
      ),
    ),
    refreshHelp(),
  );
  return help;
}

function connectionHelp(state: Remote) {
  const help = el('details', 'remote-tool-help');
  help.append(
    el('summary', '', uiText('AIが「承認待ち」と答えたら', 'If AI says a change is awaiting approval')),
    hint(
      uiText(
        '受付後に自動で反映されることがあります。再送する前に、通知と「AIの変更履歴」を確認してください。',
        'An accepted change may apply automatically. Check notifications and AI change history before sending it again.',
      ),
    ),
    statusHelp(),
    refreshHelp(),
  );
  if (state.memos && state.allowed.includes('replace')) {
    help.append(
      hint(
        uiText(
          'チェック項目専用の set_checklist_item と、本文の自動置換に使う replace_memo の readVersion も確認できます。',
          'Look for set_checklist_item to edit tasks and the readVersion field of replace_memo for automatic text replacement.',
        ),
      ),
    );
  }
  return help;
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
    body.append(hint(automaticPending()));
  }
  body.append(connectionHelp(state));
  box.append(el('summary', '', title), body);
  queueMicrotask(() => {
    const view = box.ownerDocument.defaultView;
    if (view && box.isConnected) box.dispatchEvent(new view.Event('truefav-auto-ready', { bubbles: true }));
  });
  return box;
}
