import { currentLanguage, uiText } from '../lib/i18n';
import { shareDaysOptions, sharingExpiresAt, type ShareDays } from '../lib/mcp-duration';
import { maxBytes, previewRemoteBytes } from '../lib/mcp-remote-index';
import { targetPartBytes, type SplitOptions } from '../lib/mcp-split';
import { preparePagedIndex } from '../lib/mcp-paged';
import {
  approveRemoteBatch,
  connectRemoteLinks,
  remoteState,
  decideRemote,
  disconnectRemote,
  refreshRemote,
  forgetRemote,
  inviteRemote,
  pairRemote,
  inspectRemote,
  DropboxStorageFull,
  UnsupportedPhixiv,
  UnsupportedSharingPeriod,
  UnsupportedSplit,
  detailUsage,
} from '../lib/mcp-remote';
import type { WriteOp } from '../lib/mcp-request';
import { matchesRemoteCard } from '../lib/mcp-scope';
import { action, panelUpdates } from './dialogs';
import { button, el, guideLink, helpPath, icon } from './elements';
import { library, web } from './library-state';
import { phixivHint, phixivLabel, phixivNotice } from './mcp-phixiv';
import { reviewRequests, label, conflict } from './mcp-review';

type Remote = NonNullable<Awaited<ReturnType<typeof remoteState>>>;
const officialServer = 'https://truefav-mcp.truefav.workers.dev';
const storeOrigin = 'chrome-extension://fccbmenenimjnpoimmbdpjmdbelmikeo';
const siteOrigin = 'https://truefav.github.io';
const hint = (message: string) => el('p', 'field-hint', message);
const dropboxFullMessage = () =>
  uiText(
    'Dropboxの空き容量が不足しています。空き容量を確認し、必要な容量を確保してから「今すぐ更新」を押してください。',
    'There isn’t enough space in Dropbox. Check your available storage, free up space, then select Update now.',
  );
const interval = (days: ShareDays = 7) =>
  uiText(
    '一覧を開いたときと変更時に更新を確認します。AIが検索できるのは最終更新から{0}日間です。AI側で再認証が必要になる場合があります。',
    'Updates are checked when the library opens or changes. Search expires {0} days after the last update. Your AI app may need to reconnect sooner.',
    days,
  );
export const remoteWarning = () =>
  uiText(
    'クラウドのMCP共有を更新できません。古い内容が残っている可能性があります。AI連携で確認してください。',
    'Cloud MCP sharing could not update. Older content may still be available. Check AI settings.',
  );

function field(title: string, id: string) {
  const label = el('label', 'field-label', title);
  const input = el('input', 'text-input');
  input.id = label.htmlFor = 'remote-' + id;
  input.autocomplete = 'off';
  input.spellcheck = false;
  return { label, input };
}

function inviteGuide(name: string, url: string, linkText: string, first: string, reconnect: string) {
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

function inviteGuides() {
  return [
    inviteGuide(
      'ChatGPT',
      'https://chatgpt.com/plugins',
      uiText('ChatGPTのプラグインを開く', 'Open ChatGPT plugins'),
      uiText(
        '「追加」→「カスタム MCP サーバーを追加」。上のURLをOAuthで登録し、「TrueFav MCP に進む」を選びます。',
        'Choose Add → Add a custom MCP server. Register the URL above with OAuth and continue to TrueFav MCP.',
      ),
      uiText(
        '「TrueFav MCP」の設定を開き、接続するアカウントの「…」→「再接続」を選びます。',
        'Open TrueFav MCP settings. Open the menu (…) for your account and choose Reconnect.',
      ),
    ),
    inviteGuide(
      'Claude',
      'https://claude.ai/customize/connectors',
      uiText('Claudeのコネクタを開く', 'Open Claude connectors'),
      uiText(
        '「追加」→「カスタムコネクタを追加」で上のURLを入力します。OAuthの「自動登録（DCR）」を選び、TrueFav MCPを追加して「接続」を押します。',
        'Choose Add → Add custom connector and enter the URL above. Select OAuth → Automatic registration (DCR), add TrueFav MCP and choose Connect.',
      ),
      uiText(
        'コネクタ一覧で「TrueFav MCP」を開き、もう一度接続します。許可画面が開いたら、新しいAI接続コードを発行してください。',
        'Open TrueFav MCP in Connectors and connect again. Get a fresh AI connection code when the consent page opens.',
      ),
    ),
  ];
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

function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? Math.ceil(bytes / 1024) + ' KiB' : (bytes / 1024 / 1024).toFixed(2) + ' MiB';
}
const capacity = (bytes: number) => fileSize(bytes) + ' / 4 MiB';
const indexLabel = () => uiText('検索索引', 'Search index');
const catalogLabel = () => uiText('索引の目次', 'Search catalog');
const indexSize = (bytes: number, pages?: number) =>
  !pages ? capacity(bytes) : uiText('{0}（{1}ファイル）', '{0} ({1} files)', capacity(bytes), pages);
const detailLabel = () => uiText('詳細データ', 'Card details');
const splitLabel = () => uiText('検索用データを分割保存', 'Split search data into files');
const fullMemoLabel = () => uiText('メモ全文を詳細に含める', 'Include full notes in details');
const articleLabel = () =>
  uiText('取得済みの記事本文を詳細に含める', 'Include captured article text in details');
const splitLimit = () =>
  uiText(
    '索引または詳細の上限を超えています。タグで絞るか、共有する内容を減らしてください。',
    'The index or details exceed the limit. Narrow the tag or share less content.',
  );
const detailSize = (bytes: number, parts: number) =>
  uiText('{0}（{1} / 8ファイル）', '{0} ({1} of 8 files)', fileSize(bytes), parts);

// 容量の上限内でも、件数や1回に処理する量によってサーバーの処理時間を超えることがある。
// 試験時の目安だけを伝え、別の運用環境を使う人の共有は制限しない。
function loadWarning(count = 0, bytes = 0, largest = 0) {
  return count > 120 || bytes > targetPartBytes || largest > targetPartBytes
    ? uiText(
        '容量の上限内でもサーバーの処理時間を超えることがあります。更新や検索に失敗するときは、対象のタグを絞るか、メモ全文や記事本文を外してください。',
        'Large shares may time out even within the storage limits. If updates or searches fail, narrow the tag selection or exclude full notes or articles.',
      )
    : '';
}

function renderStats(
  summary: HTMLElement,
  state?: Remote,
  checked?: { key: string; count: number; time: number },
) {
  summary.replaceChildren();
  summary.hidden = !state;
  if (!state) return;
  const expired = sharingExpiresAt(state) <= Date.now();
  const warning = state.paused || state.problem || state.unverified || expired;
  const title = state.paused
    ? uiText('クラウド共有の解除待ち', 'Cloud disconnection pending')
    : state.problem || state.unverified
      ? uiText('共有の更新に失敗しました', 'Sharing update failed')
      : expired
        ? uiText('検索期限が切れました', 'Search expired')
        : uiText('クラウドの検索データ', 'Cloud search data');
  summary.classList.toggle('is-warning', warning);
  const grid = el('dl');
  const metric = (name: string, value: string) => {
    const item = el('div');
    item.append(el('dt', '', name), el('dd', '', value));
    grid.append(item);
    return item;
  };
  const date = (time: number) =>
    new Date(time).toLocaleString(currentLanguage(), { dateStyle: 'short', timeStyle: 'short' });
  const { sharedCount, totalCount, sharedBytes, updatedAt } = state;
  metric(
    uiText('前回の共有件数 / 全体', 'Last shared / total'),
    sharedCount != null && totalCount != null ? sharedCount + ' / ' + totalCount : '—',
  );
  const size = metric(
    state.split ? indexLabel() : uiText('使用容量', 'Storage used'),
    sharedBytes != null ? indexSize(sharedBytes, state.indexPages) : '—',
  );
  if (state.catalogBytes) metric(catalogLabel(), fileSize(state.catalogBytes));
  if (state.split)
    metric(
      detailLabel(),
      state.detailBytes != null && state.detailParts != null
        ? detailSize(state.detailBytes, state.detailParts)
        : '—',
    );
  if (sharedBytes != null) {
    const meter = el('meter');
    meter.max = maxBytes;
    meter.high = maxBytes * 0.9;
    meter.optimum = 0;
    meter.value = sharedBytes;
    meter.setAttribute('aria-label', uiText('使用容量', 'Storage used'));
    size.append(meter);
  }
  metric(uiText('最終更新', 'Last shared'), updatedAt ? date(updatedAt) : '—');
  metric(uiText('検索期限', 'Search until'), updatedAt ? date(sharingExpiresAt(state)) : '—');
  summary.append(el('strong', '', title), grid);
  if (state.split) {
    const advice = loadWarning(sharedCount, sharedBytes, state.largestPartBytes);
    if (advice) summary.append(hint(advice));
  }
  if (state.allowed.length) {
    summary.append(
      hint(
        checked?.key === state.key
          ? uiText(
              '承認待ち {0}件（{1} 確認・最大20件表示）',
              'Pending: {0} (checked {1}, up to 20 shown)',
              checked.count,
              date(checked.time),
            )
          : uiText(
              '承認待ちは未確認です。「依頼を確認」で取得できます。',
              'Pending requests not checked yet. Select Check requests to load them.',
            ),
      ),
    );
  } else summary.append(hint(uiText('読み取り専用', 'Read-only access')));
}

export function remoteControls(panel: HTMLElement, enabled: boolean) {
  // 公式配布の2つの接続元だけに初期値を用意する。独自配布時は自分で接続先を選ぶ。
  const store = location.origin === storeOrigin;
  const official = store || location.origin === siteOrigin;
  const box = el('details', 'recovery-panel mcp-remote');
  const status = hint('');
  status.setAttribute('role', 'status');
  const body = el('div', 'inbox-body');
  box.append(
    el(
      'summary',
      'panel-title',
      uiText('クラウドでAIと共有（MCP）', 'Share with AI via cloud storage (MCP)'),
    ),
    status,
  );
  if (web || store) {
    const guide = guideLink(
      uiText('ChatGPT・Claude・Claude Code・Codexの接続手順', 'ChatGPT, Claude, Claude Code and Codex setup'),
    );
    if (store) guide.href = new URL(helpPath('guide'), siteOrigin + '/').href;
    guide.hash = 'cloud-mcp';
    box.append(guide);
  }
  box.append(body);
  const summary = el('section', 'mcp-cloud-stats');
  summary.hidden = true;
  summary.setAttribute('aria-live', 'polite');
  panel.append(summary, box);
  let checked: { key: string; count: number; time: number } | undefined;
  let reviewNow: (() => Promise<void>) | undefined;
  let rendered: Remote | undefined;
  let disposeSetup: (() => void) | undefined;
  let noteGoal = false;
  let updateGoal: (() => void) | undefined;
  for (const goal of ['search', 'note'])
    box.addEventListener('truefav-setup-' + goal, () => {
      noteGoal = goal === 'note';
      updateGoal?.();
      box.open = true;
    });
  function updateStats(entry?: Remote) {
    box.toggleAttribute('data-configured', !!entry);
    if (checked?.key !== entry?.key) checked = undefined;
    renderStats(summary, entry, checked);
    if (enabled && entry?.allowed.length && !summary.classList.contains('is-warning')) {
      const quick = task(uiText('依頼を確認', 'Check requests'), async () => {
        // 折りたたまれた状態からでも、利用者が押したときだけ依頼を読み込む。
        if (!box.open || !reviewNow) {
          box.open = true;
          await draw();
        }
        await reviewNow?.();
      });
      quick.id = 'remote-quick-review';
      summary.append(quick);
    }
  }
  panelUpdates.remote = () => {
    void remoteState()
      .then((entry) => {
        updateStats(entry);
        if (!box.open || busy) return;
        // 通常の更新中には入力・発行したコード・承認の選択を残す。
        if (
          entry?.key !== rendered?.key ||
          entry?.paused !== rendered?.paused ||
          entry?.phixiv !== rendered?.phixiv ||
          entry?.problem !== rendered?.problem ||
          entry?.unverified !== rendered?.unverified ||
          (entry &&
            rendered &&
            sharingExpiresAt(rendered) <= Date.now() &&
            sharingExpiresAt(entry) > Date.now())
        )
          run(draw);
      })
      .catch(() => tell(remoteWarning(), true));
  };
  let busy = false;
  function tell(message: string, error = false) {
    status.textContent = message;
    status.className = error ? 'recovery-error' : 'field-hint';
    if (error) status.scrollIntoView?.({ block: 'nearest' });
  }

  function run(work: () => Promise<void>) {
    if (busy) return;
    busy = body.inert = true;
    const working = uiText('処理中…', 'Working…');
    tell(working);
    body.setAttribute('aria-busy', 'true');
    void action(async () => {
      try {
        await work();
      } catch (error) {
        // 初回書き出しの失敗でも接続解除を表示する。コード入力前の失敗ならフォームを残す。
        const entry = await remoteState().catch(() => undefined);
        updateStats(entry);
        if (entry) connected(entry);
        if (error instanceof DropboxStorageFull) {
          tell(dropboxFullMessage(), true);
          return;
        }
        if (error instanceof UnsupportedPhixiv) {
          tell(
            uiText(
              'このサーバーではphixivへのリンクに対応しているか確認できません。画像閲覧用リンクをオフにするか、接続先を確認してください。',
              'Could not verify support for phixiv links. Turn off pixiv viewing links or check the server.',
            ),
            true,
          );
          return;
        }
        tell(
          error instanceof UnsupportedSplit
            ? uiText(
                'このサーバーでは分割保存の対応を確認できません。分割保存をオフにするか、接続先を確認してください。',
                'Could not verify split storage support. Turn off split storage or check the server.',
              )
            : error instanceof RangeError && (entry?.split || body.querySelector('#remote-split:checked'))
              ? splitLimit()
              : error instanceof UnsupportedSharingPeriod
                ? uiText(
                    'このサーバーでは選択した期間の対応を確認できません。7日間を選ぶか、接続先を確認してください。',
                    'Could not verify support for this period. Select 7 days or check the server.',
                  )
                : error instanceof RangeError
                  ? uiText(
                      '検索用データが4 MiBを超えたため、送信しませんでした。マイタグで対象を絞ってください。接続済みの場合は、接続を解除してから範囲を選び直せます。',
                      'Nothing was uploaded. The search index exceeds 4 MiB. Narrow the selection using a personal tag. If already connected, disconnect before choosing a new scope.',
                    )
                  : uiText(
                      'MCPサーバーとの接続を確認できません。設定と通信状況を確認してください。',
                      'Could not verify the MCP connection. Check the settings and network.',
                    ),
          true,
        );
      } finally {
        busy = body.inert = false;
        body.removeAttribute('aria-busy');
        if (status.textContent === working) tell('');
        if (!box.open) body.replaceChildren();
      }
    });
  }
  function task(title: string, work: () => Promise<void>, primary = false) {
    return button(title, primary ? 'button primary small' : 'button secondary small', () => run(work));
  }

  function setup() {
    const server = field(uiText('MCPサーバーのURL', 'MCP server URL'), 'server');
    server.input.type = 'url';
    server.input.placeholder = 'https://mcp.example.org';
    const reset = button(
      uiText('公式サーバーを使う', 'Use official server'),
      'button secondary small',
      () => {
        server.input.value = officialServer;
        void prepareLinks();
      },
    );
    const links = el('div', 'recovery-actions');
    const code = field(uiText('クラウド接続用のワンタイムコード', 'One-time cloud pairing code'), 'code');
    code.input.type = 'password';
    code.input.autocomplete = 'one-time-code';
    const providerStep = el('div', 'inbox-body');
    const scopeStep = el('div', 'inbox-body');
    scopeStep.hidden = true;
    const goalHint = hint('');
    const noteHint = hint('');
    goalHint.classList.add('mcp-goal');
    noteHint.classList.add('mcp-goal');
    updateGoal = () => {
      goalHint.textContent = noteGoal
        ? uiText('会話をメモに保存', 'Save a chat as a note')
        : uiText('AIでカードを検索', 'Search cards with AI');
      noteHint.hidden = !noteGoal;
      noteHint.textContent = uiText(
        '「メモを追加」をオンにすると、AIから保存を依頼できます。保存したメモをAIで検索するには「メモの抜粋と単独メモ」も選び、共有範囲に含めてください。',
        'Enable Add note to receive requests. To search the saved notes, also select Note excerpts and standalone notes and include them in the shared scope.',
      );
    };
    updateGoal();
    const next = button(uiText('次へ', 'Next'), 'button primary small', () => {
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
      measuring?.abort();
      tell('');
      code.input.focus();
    });
    const tag = field(uiText('共有するマイタグ', 'Personal tag to share'), 'tag');
    const choicesLabel = el(
      'strong',
      '',
      uiText('2. AIと共有する範囲を選ぶ', '2. Choose what to share with AI'),
    );
    choicesLabel.id = 'remote-scope-label';
    choicesLabel.tabIndex = -1;
    const selection = el('div', 'inbox-options');
    selection.setAttribute('role', 'radiogroup');
    selection.setAttribute('aria-labelledby', choicesLabel.id);
    function mode(value: string, title: string) {
      const row = el('label');
      const radio = el('input');
      radio.type = 'radio';
      radio.name = 'remote-scope';
      radio.value = value;
      radio.id = 'remote-' + value;
      radio.autocomplete = 'off';
      row.append(radio, el('span', '', title));
      selection.append(row);
      return radio;
    }
    const tagged = mode('tagged', uiText('指定したマイタグのカード', 'Cards with a specific personal tag'));
    const all = mode('all', uiText('すべてのカード', 'All cards'));
    tagged.checked = true;
    const allHint = hint(
      uiText(
        'タグのないカードも、今後保存するカードも対象です。ゴミ箱は除きます。メモとファイルカードは下で選んだ場合だけ共有します。',
        'Includes untagged cards and future saves. Trash is excluded. Notes and file cards are shared only if selected below.',
      ),
    );
    allHint.id = 'remote-all-hint';
    all.setAttribute('aria-describedby', allHint.id);
    tag.input.value = currentLanguage() === 'ja' ? 'AI用' : 'AI';
    tag.input.maxLength = 80;
    const tags = el('datalist');
    tags.id = 'remote-tags';
    tag.input.setAttribute('list', tags.id);
    for (const item of library.groups.tags) tags.append(new Option(item.tag));
    const options = el('div', 'inbox-options');
    function option(title: string, id: string, parent = options) {
      const checkbox = el('input');
      checkbox.type = 'checkbox';
      checkbox.id = 'remote-' + id;
      checkbox.autocomplete = 'off';
      const row = el('label');
      row.append(checkbox, el('span', '', title));
      parent.append(row);
      return checkbox;
    }
    const memos = option(uiText('メモの抜粋と単独メモ', 'Note excerpts and standalone notes'), 'memos');
    const files = option(
      uiText('共有リンクを含むファイルカード', 'File cards including shared links'),
      'files',
    );
    const phixiv = option(phixivLabel(), 'phixiv');
    // 接続前の選択欄のみ。既存の接続・共有ファイルの設定には触れない。
    phixiv.checked = true;
    options.append(phixivHint(phixiv));
    const split = option(splitLabel(), 'split');
    const extra = el('div', 'inbox-options mcp-split-options');
    extra.hidden = true;
    const explain = hint(
      uiText(
        '検索は投稿・概要とメモの先頭各240文字が対象です。AIはカードごとに詳細を取得できます（通常は各2,000文字まで）。索引は4 MiB、詳細は1ファイル4 MiBまで、最大8ファイルです。',
        'Search covers the first 240 characters of each excerpt and note. AI can fetch details per card, normally up to 2,000 characters per field. The index and each of up to 8 detail files are limited to 4 MiB each.',
      ),
    );
    extra.append(
      explain,
      hint(
        uiText(
          'まずマイタグで少数のカードを選んで試してください。対応サーバーでは、大きな索引を最大8ファイルに分け、目次を使って必要なファイルだけを読み込みます。共有するカードの範囲は変わりません。',
          'Start with a few cards selected by tag. Supported servers split a large index into up to 8 files and use a catalog to load only the files needed. The selection of shared cards stays the same.',
        ),
      ),
    );
    const full = option(fullMemoLabel(), 'full-memos', extra);
    const articles = option(articleLabel(), 'articles', extra);
    extra.append(
      hint(
        uiText(
          '選択した内容は共有開始時にクラウドに保存されます。接続したAIは対象の全件を取得できます。メモは最大10万文字、記事は最大5万文字で、ログイン後の情報を含む場合があります。',
          'Selected details are uploaded when sharing starts. Connected AI apps can retrieve them for every shared card. Notes can contain up to 100,000 characters and articles up to 50,000, potentially including private content.',
        ),
      ),
    );
    options.append(extra);
    const splitDetails = (): SplitOptions | undefined =>
      split.checked ? { fullMemos: memos.checked && full.checked, articles: articles.checked } : undefined;
    options.append(
      el('strong', '', uiText('許可する書き込み依頼', 'Allowed write requests')),
      hint(
        uiText(
          'すべてオフなら読み取り専用です。許可した依頼もこの端末で確認してから反映します。',
          'Leave all off for read-only access. Even allowed requests require your approval on this device.',
        ),
      ),
    );
    const choices = new Map<WriteOp, HTMLInputElement>();
    for (const op of ['bookmark', 'note', 'tags', 'append', 'replace'] as const)
      choices.set(op, option(label(op), 'allow-' + op));
    options.append(
      hint(uiText('メモの置き換えには「メモ」の共有が必要です。', 'Share notes to enable replacement.')),
    );
    const periodLabel = el('label', 'field-label', uiText('検索できる期間', 'Search access period'));
    const period = el('select', 'text-input');
    period.id = periodLabel.htmlFor = 'remote-days';
    for (const days of shareDaysOptions)
      period.append(new Option(uiText('{0}日間', '{0} days', days), String(days)));
    period.value = '7';
    const days = () => Number(period.value) as ShareDays;
    const windowHint = hint(interval());
    period.onchange = () => {
      windowHint.textContent = interval(days());
    };
    const count = el('strong');
    count.setAttribute('aria-live', 'polite');
    const usage = hint('');
    usage.id = 'remote-usage';
    usage.setAttribute('aria-live', 'polite');
    let measuring: AbortController | undefined;
    disposeSetup = () => {
      measuring?.abort();
      code.input.value = '';
      updateGoal = undefined;
    };
    const allowedOps = () =>
      [...choices].filter(([, checkbox]) => checkbox.checked && !checkbox.disabled).map(([op]) => op);
    function selectedScope(): Pick<Remote, 'tag' | 'all' | 'memos' | 'files' | 'phixiv'> {
      return {
        ...(all.checked ? { all: true as const, tag: '' } : { tag: tag.input.value.trim().normalize('NFC') }),
        files: files.checked,
        memos: memos.checked,
        ...(phixiv.checked && { phixiv: true as const }),
      };
    }
    function selectedCount() {
      const scope = selectedScope();
      return library.posts.filter((post) => matchesRemoteCard(post, scope)).length;
    }
    const start = task(
      uiText('共有を開始', 'Start sharing'),
      async () => {
        if (library.loadFailed || library.transferring) return;
        const scope = selectedScope();
        if (
          noteGoal &&
          !choices.get('note')!.checked &&
          !window.confirm(
            uiText(
              '「メモを追加」がオフのため、AIからメモの保存を依頼できません。このまま共有を開始しますか？',
              'Add note is off. AI cannot request new notes. Start sharing anyway?',
            ),
          )
        )
          return;
        if (
          scope.all &&
          !window.confirm(
            uiText(
              '現在の対象カード{0}件と今後保存するカードを、タグに関係なく共有しますか？ 接続したAIは対象の全件を取得できます。メモとファイルカードは選択した場合だけ含まれます。',
              'Share all {0} eligible cards and future saves, regardless of tags? Connected AI apps can retrieve every shared card. Notes and file cards are included only if selected.',
              selectedCount(),
            ),
          )
        )
          return;
        const allowed = allowedOps();
        const details = splitDetails();
        if (
          details &&
          (details.fullMemos || details.articles) &&
          !window.confirm(
            uiText(
              '次の内容をクラウドに保存し、接続したAIに取得を許可しますか？\n{0}',
              'Upload these details to your cloud and allow connected AI apps to retrieve them?\n{0}',
              [details.fullMemos && fullMemoLabel(), details.articles && articleLabel()]
                .filter(Boolean)
                .join(' / '),
            ),
          )
        )
          return;
        await pairRemote(
          server.input.value,
          code.input.value,
          {
            ...scope,
            allowed,
          },
          days(),
          details,
        );
        await draw();
        // 短い接続済み画面に切り替わると、次の操作が表示範囲の上に隠れることがある。
        box.querySelector('summary')?.scrollIntoView?.({ block: 'nearest' });
      },
      true,
    );

    function preview() {
      tag.input.disabled = tag.input.hidden = tag.label.hidden = all.checked;
      allHint.hidden = !all.checked;
      const replace = choices.get('replace')!;
      extra.hidden = !split.checked;
      full.disabled = !split.checked || !memos.checked;
      if (full.disabled) full.checked = false;
      articles.disabled = !split.checked;
      if (articles.disabled) articles.checked = false;
      replace.disabled = !memos.checked;
      if (replace.disabled) replace.checked = false;
      next.disabled = !links.querySelector('a') || !/^[\w-]{43}$/.test(code.input.value.trim());
      if (scopeStep.hidden) return;
      start.disabled =
        next.disabled || (!all.checked && (!tagged.checked || !tag.input.value.trim())) || library.loadFailed;
      count.textContent = uiText('共有対象は{0}件です。', '{0} cards to share.', selectedCount());
      measuring?.abort();
      usage.textContent = '';
      if (start.disabled) return;
      const { signal } = (measuring = new AbortController());
      const details = splitDetails();
      if (details) {
        start.disabled = true;
        usage.className = 'field-hint';
        usage.textContent = uiText('処理中…', 'Working…');
        // 連続入力時に古い集計を破棄し、対象のカードと本文だけを端末内で見積もる。
        const timer = setTimeout(async () => {
          try {
            const result = await preparePagedIndex(
              { ...selectedScope(), allowed: allowedOps() },
              details,
              signal,
            );
            if (signal.aborted) return;
            const stats = detailUsage(result.parts);
            const bytes = new TextEncoder().encode(result.text).length;
            const indexBytes = 'indexBytes' in result ? result.indexBytes : bytes;
            count.textContent = uiText('共有対象は{0}件です。', '{0} cards to share.', result.count);
            usage.textContent =
              uiText('検索索引（概算）', 'Estimated index size') +
              ' ' +
              ('pages' in result
                ? indexSize(indexBytes, result.pages.length) + ' · ' + catalogLabel() + ' ' + fileSize(bytes)
                : capacity(indexBytes)) +
              ' · ' +
              detailLabel() +
              ' ' +
              detailSize(stats.detailBytes, stats.detailParts);
            const advice = loadWarning(result.count, indexBytes, stats.largestPartBytes);
            if (advice) usage.append(el('strong', 'recovery-error', ' ' + advice));
            start.disabled = false;
          } catch (error) {
            if (signal.aborted) return;
            usage.className = 'recovery-error';
            usage.textContent =
              error instanceof RangeError
                ? splitLimit()
                : uiText(
                    '共有内容を確認できません。対象を絞るか、選択を確認してください。',
                    'Could not verify the shared data. Narrow the scope or check your selection.',
                  );
          }
        }, 200);
        signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
        return;
      }
      // 開始時には常に保存元から再計算し、プレビュー後に変更されたカードも検査する。
      void previewRemoteBytes(library.posts, { ...selectedScope(), allowed: allowedOps() }, signal)
        .then((bytes) => {
          if (signal.aborted || bytes == null) return;
          start.disabled = bytes > maxBytes;
          usage.className = start.disabled ? 'recovery-error' : 'field-hint';
          usage.textContent = start.disabled
            ? uiText(
                '4 MiBを超えています。共有するマイタグを絞るか、メモやファイルを外してください。',
                'Over 4 MiB. Choose a narrower tag or exclude notes or files.',
              )
            : uiText('使用容量', 'Storage used') + '  ' + capacity(bytes);
        })
        .catch(() => {
          // 見積もり不能時も、開始前の完全検査は省略しない。
          if (!signal.aborted) usage.textContent = '';
        });
    }
    // 接続ボタンの作成は端末内だけで行う。サーバーの変更時は前のコードを引き継がない。
    async function prepareLinks() {
      const origin = server.input.value;
      reset.hidden = origin === officialServer;
      code.input.value = '';
      links.replaceChildren();
      preview();
      if (!origin.trim()) return;
      try {
        const urls = await connectRemoteLinks(origin, currentLanguage());
        if (origin !== server.input.value) return;
        links.replaceChildren();
        for (const provider of ['google', 'dropbox'] as const) {
          const link = el('a', 'button secondary small', provider === 'google' ? 'Google Drive' : 'Dropbox');
          link.id = 'remote-' + provider;
          link.href = urls[provider];
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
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
    selection.onchange = options.onchange = tag.input.oninput = code.input.oninput = preview;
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
      hint(
        uiText(
          '保存先を選び、接続を許可します。表示されたコードを10分以内にこのタブに貼り付けてください。',
          'Choose a provider and authorize access. Paste the code back into this tab within 10 minutes.',
        ),
      ),
      links,
      code.label,
      code.input,
      next,
    );
    const navigation = el('div', 'recovery-actions');
    navigation.append(back, start);
    scopeStep.append(
      choicesLabel,
      hint(
        uiText(
          '対象カードのURL、タイトル、投稿者、マイタグ、投稿・概要の抜粋を自分のクラウドに保存します。通常は4 MiBまでです。記事本文は下で選んだ場合のみ共有し、添付画像とファイルの原本は送りません。',
          'Your cloud stores URLs, titles, authors, personal tags and excerpts, normally up to 4 MiB. Article text is shared only if selected below. Attachments and original files are excluded.',
        ),
      ),
      hint(
        uiText(
          '接続したAIは共有したカードをすべて検索・取得できます。取得した情報は接続を解除してもAI側の履歴に残ることがあります。',
          'Connected AI apps can search and retrieve every shared card. Retrieved information may remain in their history after you disconnect.',
        ),
      ),
      selection,
      allHint,
      tag.label,
      tag.input,
      tags,
      noteHint,
      options,
      periodLabel,
      period,
      windowHint,
      count,
      usage,
      navigation,
    );
    body.append(providerStep, scopeStep);
    if (official) server.input.value = officialServer;
    void prepareLinks();
  }

  function connected(state: Remote) {
    rendered = state;
    const { key } = state;
    reviewNow = undefined;
    const connectionExpired =
      state.updatedAt > 0 && Date.now() >= sharingExpiresAt({ updatedAt: state.updatedAt, shareDays: 90 });
    body.replaceChildren(
      el('strong', '', uiText('AIに登録するMCPサーバーのURL', 'MCP server URL for your AI app')),
      el('code', 'mcp-endpoint', state.origin + '/mcp'),
      el(
        'strong',
        '',
        state.all
          ? uiText('すべてのカード（今後の保存分を含む）', 'All cards, including future saves')
          : '#' + state.tag,
      ),
    );
    const actions = el('div', 'recovery-actions');
    if (state.paused) {
      body.append(
        el(
          'p',
          'recovery-error',
          uiText(
            'この端末からの更新を停止しました。サーバーでは以前の共有が続いている可能性があります。接続解除をやり直してください。',
            'Updates on this device are paused. Previous data may still be shared by the server. Retry disconnecting.',
          ),
        ),
      );
    } else if (enabled) {
      const scope = [
        state.split && splitLabel(),
        state.split?.fullMemos && fullMemoLabel(),
        state.split?.articles && articleLabel(),
        state.memos && uiText('メモの抜粋と単独メモ', 'Note excerpts and standalone notes'),
        state.files && uiText('共有リンクを含むファイルカード', 'File cards including shared links'),
        state.allowed.length
          ? state.allowed.map(label).join(' / ')
          : uiText('読み取り専用', 'Read-only access'),
      ]
        .filter(Boolean)
        .join(' · ');
      body.append(
        hint(scope),
        hint(
          state.phixiv === true
            ? uiText('pixivの画像閲覧用リンクはオンです。', 'Viewing links for pixiv are on.')
            : uiText('pixivの画像閲覧用リンクはオフです。', 'Viewing links for pixiv are off.'),
        ),
      );
      if (state.phixiv === true) body.append(hint(phixivNotice()));
      body.append(
        hint(
          uiText(
            '共有する項目を変更するには、接続を解除し、再接続時に選び直してください。',
            'To change what you share, disconnect and choose again when you reconnect.',
          ),
        ),
        hint(interval(state.shareDays)),
      );
      if (connectionExpired)
        body.append(
          el(
            'p',
            'recovery-error',
            uiText(
              '最終更新から90日が経過しました。接続を解除してから、もう一度接続してください。',
              'It has been 90 days since the last update. Disconnect, then connect again.',
            ),
          ),
        );
      else if (state.problem || state.unverified) body.append(el('p', 'recovery-error', remoteWarning()));
      else if (Date.now() >= sharingExpiresAt(state))
        body.append(
          hint(uiText('共有を再開するには今すぐ更新してください。', 'Update now to resume sharing.')),
        );
      else {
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
        const third = el('strong', '', uiText('3. AIアプリに接続する', '3. Connect your AI app'));
        body.prepend(third);
        const requests = el('div', 'inbox-body');
        // 保存はすでに完了している。共有の更新に失敗しても保存自体をやり直させない。
        async function afterApproval(noteInScope?: boolean) {
          try {
            await refreshRemote(key, false);
            tell(
              noteInScope === false
                ? uiText(
                    'メモを端末に保存しました。共有範囲外のため、AIの検索データには含まれません。',
                    'Note saved on this device. It is outside the shared scope and excluded from AI search.',
                  )
                : noteInScope
                  ? uiText(
                      'メモを保存し、AIの検索データに追加しました。',
                      'Note saved and added to AI search data.',
                    )
                  : uiText(
                      '端末に保存し、共有範囲内の検索データを更新しました。',
                      'Saved on this device. Search data is up to date for the shared scope.',
                    ),
            );
          } catch {
            const current = await remoteState();
            if (current) {
              updateStats(current);
              connected(current);
            }
            tell(
              uiText(
                '端末に保存しましたが、AIとの共有を更新できませんでした。「今すぐ更新」を押してください。',
                'Saved on this device, but sharing failed. Select Update now.',
              ),
              true,
            );
            return;
          }
          status.scrollIntoView?.({ block: 'nearest' });
          await review();
        }
        const review = async () => {
          const rows = await inspectRemote(key);
          checked = { key, count: rows.length, time: Date.now() };
          panelUpdates.remote?.();
          requests.replaceChildren(
            hint(uiText('確認待ちの依頼 {0}件', 'Pending requests ({0})', rows.length)),
          );
          if (rows.length)
            requests.append(
              reviewRequests(rows, {
                scope: state,
                remote: true,
                allowed: state.allowed,
                task,
                status,
                decide: async (row, approve, shareTag) => {
                  const outcome = await decideRemote(key, row, approve, shareTag);
                  checked = undefined;
                  if (outcome === 'conflict') tell(conflict(), true);
                  panelUpdates.inbox?.();
                  if (outcome === 'applied' && approve)
                    await afterApproval(
                      row.op === 'note'
                        ? state.memos && !!(state.all || shareTag || row.tags?.includes(state.tag))
                        : undefined,
                    );
                  else await review();
                },
                apply: async (selected, progress, shareTags) => {
                  const result = await approveRemoteBatch(key, selected, progress, shareTags);
                  checked = undefined;
                  saved = result.applied > 0;
                  return result;
                },
                refresh: async () => {
                  panelUpdates.inbox?.();
                  if (saved) await afterApproval();
                  else await review();
                },
              }),
            );
        };
        let saved = false;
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
        if (state.allowed.length) {
          reviewNow = async () => {
            await review();
            requests.firstElementChild?.scrollIntoView?.({ block: 'start' });
          };
          actions.append(task(uiText('依頼を確認', 'Check requests'), reviewNow));
        }
        body.append(actions, requests, ...inviteGuides(), panel, inviteActions);
      }
      const refresh = task(uiText('今すぐ更新', 'Update now'), async () => {
        if (library.loadFailed || library.transferring) return;
        await refreshRemote(key);
        await draw();
      });
      refresh.disabled = library.loadFailed;
      if (!connectionExpired) actions.append(refresh);
    }
    if (!actions.parentNode) body.append(actions);
    const stop = task(uiText('接続を解除', 'Disconnect'), async () => {
      if (
        !state.paused &&
        !window.confirm(
          uiText(
            'このサーバーとの共有を停止して、クラウドの検索用データを削除しますか？ 未処理の依頼はクラウドに残ります。',
            'Stop sharing with this server and remove the search index from the cloud? Pending requests will remain in cloud storage.',
          ),
        )
      )
        return;
      const cleared = await disconnectRemote(key);
      await draw();
      tell(
        cleared
          ? uiText('接続を解除しました', 'Disconnected')
          : uiText(
              '接続を解除しました。クラウドに残っている検索用データは手動で削除してください。',
              'Disconnected. Remove any remaining cloud search data manually.',
            ),
        !cleared,
      );
    });
    stop.className = 'button danger-quiet small';
    actions.append(stop);
    if (state.paused)
      actions.append(
        task(uiText('この端末の接続設定だけを消す', 'Forget on this device only'), async () => {
          if (
            !window.confirm(
              uiText(
                'ここから解除をやり直せなくなります。クラウド側でMCPのアクセスを取り消し、共有内容を削除しましたか？',
                'You will lose the option to disconnect here. Have you revoked MCP access and removed shared content in your cloud storage?',
              ),
            )
          )
            return;
          await forgetRemote(key);
          await draw();
        }),
      );
  }

  async function draw() {
    const entry = await remoteState();
    updateStats(entry);
    disposeSetup?.();
    disposeSetup = undefined;
    reviewNow = undefined;
    rendered = undefined;
    body.replaceChildren();
    if (entry) connected(entry);
    else if (enabled) setup();
    else box.remove();
  }
  box.ontoggle = () => {
    if (box.open) {
      if (!body.childElementCount) run(draw);
    } else if (!busy) {
      disposeSetup?.();
      disposeSetup = undefined;
      reviewNow = undefined;
      body.replaceChildren();
    }
  };
  void remoteState()
    .then((entry) => {
      updateStats(entry);
      if (!enabled && !entry) box.remove();
    })
    .catch(() => tell(remoteWarning(), true));
}
