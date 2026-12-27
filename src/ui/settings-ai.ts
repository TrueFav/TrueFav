import { automations } from '../integrations/automation';
import { uiText } from '../lib/i18n';
import { button, el, icon, type IconName } from './elements';
import { isDemo } from './library-state';
import { mcpInboxControls } from './mcp-inbox-panel';
import { mcpControls } from './mcp-panel';
import { remoteControls } from './mcp-remote-panel';

export function showAiSettings(panel: HTMLElement, reviewOnOpen = false) {
  if (isDemo) {
    panel.append(
      el(
        'p',
        'panel-description',
        uiText(
          '自分のライブラリでAI連携を設定すると、保存したカードをAIで検索したり、会話をメモに残したりできます。',
          'Connect AI in your own library to search saved cards and save notes from conversations.',
        ),
      ),
    );
    return;
  }

  // 新しく接続できない版でも、以前の共有を確認・停止できるようにする。
  const job = automations.mcp;
  if (navigator.locks) remoteControls(panel, !!job, false, reviewOnOpen);
  mcpControls(panel, job);
  if (job) mcpInboxControls(panel);
  if (!job || !navigator.locks) {
    panel.prepend(
      el(
        'p',
        'panel-description',
        uiText('この環境では新しいAI連携を設定できません。', 'New AI connections are unavailable here.'),
      ),
    );
    return;
  }

  const remote = panel.querySelector<HTMLDetailsElement>('details.mcp-remote')!;
  const local = panel.querySelector<HTMLDetailsElement>('details.mcp-export')!;
  const setup = el('details', 'ai-setup');
  const choices = el('div', 'ai-choices');
  setup.append(
    el('summary', '', uiText('AIで何をしたいですか？', 'What would you like to do with AI?')),
    choices,
  );
  panel.prepend(setup);

  // 共有状態は各設定画面が読み込む。ここでは設定済みのときだけ初回案内をたたむ。
  const update = () => {
    setup.open = !remote.hasAttribute('data-configured') && !local.hasAttribute('data-configured');
  };
  const observer = new MutationObserver(update);
  for (const box of [remote, local]) observer.observe(box, { attributeFilter: ['data-configured'] });
  update();

  function choice(goal: 'search' | 'note' | 'local', name: IconName, label: string, hint: string) {
    const target = goal === 'local' ? local : remote;
    const start = button(
      label,
      'ai-choice',
      () => {
        // 目的の選択だけでは接続・共有・変更許可を行わない。
        if (goal === 'local') local.open = true;
        else remote.dispatchEvent(new CustomEvent(`truefav-setup-${goal}`));
        target.querySelector('summary')?.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
      },
      name,
    );
    start.id = 'ai-setup-' + goal;
    const description = el('small', '', hint);
    description.id = start.id + '-hint';
    start.setAttribute('aria-label', label);
    start.setAttribute('aria-describedby', description.id);
    start.append(icon('chevron'), description);
    choices.append(start);
  }
  choice(
    'search',
    'search',
    uiText('AIでカードを検索', 'Search cards with AI'),
    uiText(
      'Google DriveかDropboxを通じて、選んだカードをAIと共有します。',
      'Share selected cards with AI through Google Drive or Dropbox.',
    ),
  );
  choice(
    'note',
    'memo',
    uiText('会話をメモに保存', 'Save a chat as a note'),
    uiText(
      '「メモを追加」を許可すると、AIが作成したメモを自動で保存します。',
      'Allow Add note to save new notes from AI automatically.',
    ),
  );
  if ('showSaveFilePicker' in window && typeof window.showSaveFilePicker === 'function')
    choice(
      'local',
      'file',
      uiText('このPCだけで連携', 'Use a local MCP server'),
      uiText(
        'このPCのMCPサーバーでファイルを読みます。共有内容は接続先のAIにも渡ります。',
        'Your MCP server reads a file on this PC. The connected AI can see what you share.',
      ),
    );
}
