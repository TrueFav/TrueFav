import { currentLanguage, uiText } from '../../lib/i18n';
import { officialServer } from '../../lib/mcp-publisher';
import { connectRemoteLinks, pairRemote, remoteOrigin } from '../../lib/mcp-remote';
import { button, el } from '../elements';
import { library } from '../library-state';
import { capacityPreview } from './capacity';
import { field, hint, type PanelActions } from './common';
import { confirmSharing, sharingOptions } from './scope';

// 接続リンクを開いた画面に戻った一度だけ、貼り付け先を示す。入力内容は変えない。
function focusOnReturn(input: HTMLInputElement) {
  const page = input.ownerDocument;
  const controller = new AbortController();
  const { signal } = controller;
  const cancel = () => controller.abort();
  let left = false;
  page.addEventListener('pointerdown', cancel, { signal });
  page.addEventListener('keydown', cancel, { signal });
  page.addEventListener(
    'visibilitychange',
    () => {
      if (page.hidden) {
        left = true;
        return;
      }
      if (!left) return;
      cancel();
      if (!input.isConnected || input.closest('[hidden], [inert], details:not([open]), dialog:not([open])'))
        return;
      input.focus({ preventScroll: true });
      if (page.activeElement === input) input.scrollIntoView?.({ block: 'center' });
    },
    { signal },
  );
  return cancel;
}

export function showSetup(
  body: HTMLElement,
  official: boolean,
  noteGoal: boolean,
  { task, tell, draw }: PanelActions,
) {
  const server = field(uiText('MCPサーバーのURL', 'MCP server URL'), 'server');
  server.input.type = 'url';
  server.input.placeholder = 'https://mcp.example.org';
  const reset = button(uiText('公式サーバーを使う', 'Use official server'), 'button secondary small', () => {
    server.input.value = officialServer;
    void prepareLinks();
  });
  const links = el('div', 'recovery-actions');
  const tabHint = uiText(
    '保存先を選び、接続を許可します。表示されたコードを10分以内にこのタブに貼り付けてください。',
    'Choose a provider and authorize access. Paste the code back into this tab within 10 minutes.',
  );
  const instructions = hint(tabHint);
  let cancelReturn: (() => void) | undefined;
  const code = field(uiText('クラウド接続用のワンタイムコード', 'One-time cloud pairing code'), 'code');
  code.input.type = 'password';
  code.input.autocomplete = 'one-time-code';
  const providerStep = el('div', 'inbox-body');
  const scopeStep = el('div', 'inbox-body');
  scopeStep.hidden = true;
  const goalHint = hint('');
  const options = sharingOptions(preview);
  const { choicesLabel, noteHint } = options;
  goalHint.classList.add('mcp-goal');
  noteHint.classList.add('mcp-goal');
  function updateGoal(goal: boolean) {
    noteGoal = goal;
    goalHint.textContent = noteGoal
      ? uiText('会話をメモに保存', 'Save a chat as a note')
      : uiText('AIでカードを検索', 'Search cards with AI');
    noteHint.hidden = !noteGoal;
    noteHint.textContent = uiText(
      '「メモを追加」をオンにすると、AIから保存を依頼できます。保存したメモをAIで検索するには「メモの抜粋と単独メモ」も選び、共有範囲に含めてください。',
      'Enable Add note to receive requests. To search the saved notes, also select Note excerpts and standalone notes and include them in the shared scope.',
    );
  }
  updateGoal(noteGoal);
  const next = button(uiText('次へ', 'Next'), 'button primary small', () => {
    cancelReturn?.();
    providerStep.hidden = true;
    scopeStep.hidden = false;
    preview();
    tell('');
    choicesLabel.focus();
    choicesLabel.scrollIntoView?.({ block: 'nearest' });
  });
  next.id = 'remote-next';
  const back = button(uiText('戻る', 'Back'), 'button secondary small', () => {
    scopeStep.hidden = true;
    providerStep.hidden = false;
    capacity.cancel();
    tell('');
    code.input.focus();
  });

  const start = task(
    uiText('共有を開始', 'Start sharing'),
    async () => {
      if (library.loadFailed || library.transferring) return;
      const selection = options.read(remoteOrigin(server.input.value));
      if (!confirmSharing(selection, noteGoal)) return;
      await pairRemote(
        server.input.value,
        code.input.value,
        selection.scope,
        selection.days,
        selection.details,
      );
      await draw();
      // 短い接続済み画面に切り替わると、次の操作が表示範囲の上に隠れることがある。
      body.closest('details')?.querySelector('summary')?.scrollIntoView?.({ block: 'nearest' });
    },
    true,
  );
  const capacity = capacityPreview(start);

  function preview() {
    next.disabled = !links.querySelector('a') || !/^[\w-]{43}$/.test(code.input.value.trim());
    if (scopeStep.hidden) return;
    const selected = options.read(remoteOrigin(server.input.value));
    const hasScope = selected.scope.all || !!selected.scope.tag;
    capacity.preview(selected, !next.disabled && hasScope && !library.loadFailed);
  }

  // 接続ボタンの作成は端末内だけで行う。サーバーの変更時は前のコードを引き継がない。
  async function prepareLinks() {
    const origin = server.input.value;
    cancelReturn?.();
    instructions.textContent = tabHint;
    reset.hidden = origin === officialServer;
    code.input.value = '';
    links.replaceChildren();
    preview();
    if (!origin.trim()) return;
    try {
      const urls = await connectRemoteLinks(origin, currentLanguage());
      if (origin !== server.input.value) return;
      if (urls.returnTo)
        instructions.textContent = uiText(
          '保存先を選んで接続を許可し、ブラウザでコードをコピーしてください。「TrueFavに戻る」をタップし、10分以内に下の欄に貼り付けます。アプリが再起動した場合は、保存先を選び直して新しいコードを取得してください。',
          'Choose a provider and allow access. Copy the code in your browser, tap “Return to TrueFav” and paste it below within 10 minutes. If the app restarts, select the provider again to get a new code.',
        );
      links.replaceChildren();
      for (const provider of ['google', 'dropbox'] as const) {
        const link = el('a', 'button secondary small', provider === 'google' ? 'Google Drive' : 'Dropbox');
        link.id = 'remote-' + provider;
        link.href = urls[provider];
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        if (urls.returnTo)
          link.addEventListener('click', () => {
            cancelReturn?.();
            cancelReturn = focusOnReturn(code.input);
          });
        links.append(link);
      }
      preview();
    } catch {
      if (origin === server.input.value)
        links.replaceChildren(
          hint(
            uiText(
              'https:// で始まるサーバーのURLをパスなしで入力してください。',
              'Enter an HTTPS server URL without a path.',
            ),
          ),
        );
    }
  }
  server.input.oninput = prepareLinks;
  code.input.oninput = preview;
  providerStep.append(
    goalHint,
    el('strong', '', uiText('1. 保存先に接続する', '1. Connect cloud storage')),
    hint(
      uiText(
        '通常の同期とは別に接続します。サーバーには共有内容とクラウドの認証情報が渡ります。信頼できるサーバーだけを指定してください。',
        'This connection is separate from sync. Use only a trusted server. It receives the shared content and cloud credentials.',
      ),
    ),
    hint(
      uiText(
        'TrueFavの公式サーバーは、共有内容を一時的に読み取り、AIからの検索や変更依頼を処理します。カードやメモの内容は公式サーバーに保存しません。共有ファイルはご自身のクラウドに保存し、公式サーバーは接続に必要な認証情報や有効期限、ファイルの照合情報などを保管します。',
        'The official TrueFav server reads shared content temporarily to handle AI searches and change requests. It does not store your cards or notes. Shared files stay in your cloud. The server keeps credentials, expiry dates and file verification data for the connection.',
      ),
    ),
    server.label,
    server.input,
    ...(official ? [reset] : []),
    instructions,
    links,
    code.label,
    code.input,
    next,
  );
  const navigation = el('div', 'recovery-actions');
  navigation.append(back, start);
  scopeStep.append(...options.fields, capacity.count, capacity.usage, navigation);
  body.append(providerStep, scopeStep);
  if (official) server.input.value = officialServer;
  void prepareLinks();
  return {
    updateGoal,
    dispose() {
      cancelReturn?.();
      capacity.cancel();
      code.input.value = '';
    },
  };
}
