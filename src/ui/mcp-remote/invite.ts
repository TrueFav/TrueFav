import { mcpClientGuides, type McpClientGuide } from '../../integrations/mcp-clients';
import { uiText } from '../../lib/i18n';
import { inviteRemote } from '../../lib/mcp-remote';
import { panelUpdates } from '../dialogs';
import { button, el, icon } from '../elements';
import { field, hint, type PanelActions } from './common';

function inviteGuide({ name, url, linkText, first, reconnect }: McpClientGuide) {
  const details = el('details', '');
  const guide = el('div', 'mcp-invite-guide');
  const plugins = el('a', 'guide-link', linkText);
  plugins.href = url;
  plugins.target = '_blank';
  plugins.rel = 'noopener noreferrer';
  plugins.append(icon('external'));
  guide.append(
    plugins,
    el('strong', '', uiText('初回接続', 'First connection')),
    el('span', '', first),
    el('strong', '', uiText('再接続', 'Reconnect')),
    el('span', '', reconnect),
  );
  details.append(el('summary', '', uiText('{0}とつなぐ', 'Connect to {0}', name)), guide);
  return details;
}

function inviteDestination() {
  const destination = el('div', 'mcp-invite-destination');
  destination.id = 'remote-invite-destination';
  // AI側で開く許可画面の見出し・入力欄・ボタンと同じ表記にする。
  destination.append(
    el('strong', '', uiText('AI接続コードの貼り付け先', 'Where to paste the AI connection code')),
    el(
      'span',
      '',
      uiText(
        'MCPの「{0}」画面で「{1}」欄に貼り付け、「{2}」を押します。',
        'On the MCP consent page “{0}”, paste the code into “{1}” and select “{2}”.',
        uiText('AIに共有を許可しますか？', 'Allow AI access to your shared cards?'),
        uiText('TrueFavで発行したAI接続コード', 'AI connection code from TrueFav'),
        uiText('接続を許可', 'Allow connection'),
      ),
    ),
    el(
      'strong',
      '',
      uiText(
        '認証の戻り先はChatGPTなら chatgpt.com、Claudeなら claude.ai です。PCのコマンドから接続した場合は手順のポート番号を確認してください。コードは接続ごとに発行し、チャットには貼らないでください。',
        'Check the return address: chatgpt.com for ChatGPT or claude.ai for Claude. For a CLI, check the port in the guide. Get a new code for each connection. Never paste it into chat.',
      ),
    ),
  );
  return destination;
}

function showInvite(container: HTMLElement, code: string) {
  const { label, input } = field(
    uiText('AI接続コード（10分間有効）', 'AI connection code (valid for 10 minutes)'),
    'invite',
  );
  input.readOnly = true;
  input.value = code;
  input.setAttribute('aria-describedby', 'remote-invite-destination');
  input.onclick = () => input.select();
  const feedback = el('span');
  feedback.setAttribute('role', 'status');
  const copy = button(uiText('コードをコピー', 'Copy code'), 'button secondary small', async () => {
    try {
      await navigator.clipboard.writeText(input.value);
      feedback.textContent = uiText('コピーしました', 'Code copied');
    } catch {
      input.focus();
      input.select();
      feedback.textContent = uiText(
        '選択したコードを手動でコピーしてください。',
        'Select the code and copy it manually.',
      );
    }
  });
  const row = el('div', 'mcp-invite-copy');
  row.append(input, copy);
  container.replaceChildren(label, row, feedback);
}

export function inviteControls(key: string, task: PanelActions['task']) {
  const panel = el('div', 'mcp-invite-panel');
  const invite = el('div', 'mcp-invite-value');
  invite.append(
    hint(
      uiText(
        '許可画面が開いたら、ここでコードを発行してください。発行から10分間有効です。',
        'Generate the code here once the consent page is open. It expires in 10 minutes.',
      ),
    ),
  );
  panel.append(inviteDestination(), invite);
  const inviteActions = el('div', 'recovery-actions');
  inviteActions.append(
    task(
      uiText('AI接続コードを発行', 'Get an AI connection code'),
      async () => {
        showInvite(invite, await inviteRemote(key));
        panelUpdates.remote?.();
        panel.scrollIntoView?.({ block: 'nearest' });
      },
      true,
    ),
  );
  return [...mcpClientGuides().map(inviteGuide), panel, inviteActions];
}
