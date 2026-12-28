import { uiText } from '../../lib/i18n';
import { officialServer } from '../../lib/mcp-publisher';
import { button, el } from '../elements';
import { hint, sourceNotice, type Remote } from './common';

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
    statusHelp(),
    hint(
      uiText(
        'メモを共有すると、チェックの変更（set_checklist_item）だけを許可できます。「メモを置き換え」（replace_memo）にはチェックの変更も含まれます。公式MCPで本文を置き換えるには、AIが読んだ版を示す readVersion が必要です。',
        'When sharing notes, you can allow just checkbox changes (set_checklist_item). Replace note (replace_memo) includes checkbox changes. The official MCP server requires readVersion to verify the version the AI read before replacing text.',
      ),
    ),
  );
  return help;
}

// 共有元やサーバーの情報はAI側に尋ねる。カード・接続コード・設定は質問に埋め込まない。
function comparisonQuestion() {
  const question = el('textarea', 'text-input');
  question.value = uiText(
    'TrueFav MCPの get_statistics だけを呼び出し、接続ごとに serverVersion、toolRevision、sharing の source・updatedAt・expiresAt を教えてください。サーバーの availableTools と toolInputs を、この会話から呼び出せるTrueFavの操作名・引数と比較し、差を示してください。特に get_change_status と set_checklist_item の有無、replace_memo に readVersion があるかを両方で確認し、古い一覧の可能性と確認できない点を区別してください。統計の数値やカード内容は表示せず、書き込みはしないでください。書き込み操作の retryKey も比較し、入力欄が欠けている場合は共有設定の変更や再送では解決しないことを伝えてください。',
    'Call only get_statistics on TrueFav MCP. For each connection, report serverVersion, toolRevision and the source, updatedAt and expiresAt fields in sharing. Compare the server’s availableTools and toolInputs with the TrueFav tools and inputs callable in this chat. Report differences, especially the presence of get_change_status, set_checklist_item and the readVersion input to replace_memo on each side. Distinguish a possibly outdated list from anything you cannot verify. Do not show statistics or card contents or write anything. Also compare retryKey on write tools. If an input is missing from the chat only, explain that changing sharing settings or retrying the write will not add it.',
  );
  question.readOnly = true;
  question.rows = 5;
  question.spellcheck = false;
  question.setAttribute('aria-label', uiText('AIが使える操作を確認', 'Check which tools AI can use'));
  const status = el('span', 'field-hint');
  status.setAttribute('role', 'status');
  const copy = button(uiText('確認用の質問をコピー', 'Copy question'), 'button secondary small', async () => {
    try {
      await navigator.clipboard.writeText(question.value);
      status.textContent = uiText('質問をコピーしました。', 'Question copied.');
    } catch {
      status.textContent = uiText(
        '下の質問を選択してコピーしてください。',
        'Select and copy the question below.',
      );
      question.focus();
      question.select();
    }
  });
  copy.id = 'remote-copy-question';
  return [copy, status, question];
}

export function toolDiagnostics(state: Remote) {
  const help = el('details', 'remote-tool-help');
  help.id = 'remote-tool-diagnostics';
  const content = el('div', 'inbox-body');
  content.append(
    hint(
      uiText(
        '接続先によって使える操作が異なります。確認したいAIとの会話に次の質問を貼り付けてください。',
        'Tools vary by connection. Paste this question into the chat with the AI app you want to check.',
      ),
    ),
  );
  if (state.source) content.append(hint(sourceNotice(state.source)));
  else if (state.origin === officialServer)
    content.append(
      hint(
        uiText(
          '共有元の種類は未登録です。「共有設定を変更」で内容を確認し、反映すると登録できます。',
          'No source app is recorded. Review and apply your sharing settings to register it.',
        ),
      ),
    );
  content.append(
    ...comparisonQuestion(),
    hint(
      uiText(
        'サーバーにだけある操作は、AIアプリの操作一覧が古いか無効になっている可能性があります。両方にない場合は接続先と共有設定を確認してください。確認のために書き込みを許可する必要はありません。',
        'A tool listed only by the server may be disabled or missing from an outdated list in the AI app. If both lists omit it, check the connection and sharing settings. No write access is needed to compare the lists.',
      ),
    ),
    refreshHelp(),
  );
  if (state.allowed.length) {
    content.append(
      statusHelp(),
      hint(
        uiText(
          '受付後に自動で反映されることがあります。再送する前に、通知と「AIの変更履歴」を確認してください。',
          'An accepted change may apply automatically. Check notifications and AI change history before sending it again.',
        ),
      ),
    );
  }
  help.append(el('summary', '', uiText('AIが使える操作を確認', 'Check which tools AI can use')), content);
  return help;
}
