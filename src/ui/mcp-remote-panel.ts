import { currentLanguage, uiText } from '../lib/i18n';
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
} from '../lib/mcp-remote';
import type { WriteOp } from '../lib/mcp-request';
import { matchesRemoteCard } from '../lib/mcp-scope';
import { action, panelUpdates } from './dialogs';
import { button, el, guideLink } from './elements';
import { library, web } from './library-state';
import { reviewRequests, label, conflict } from './mcp-review';

type Remote = NonNullable<Awaited<ReturnType<typeof remoteState>>>;
const officialServer = 'https://truefav-mcp.truefav.workers.dev';
const storeOrigin = 'chrome-extension://fccbmenenimjnpoimmbdpjmdbelmikeo';
const siteOrigin = 'https://truefav.github.io';
const hint = (message: string) => el('p', 'field-hint', message);
const interval = () =>
  uiText(
    '一覧を開いたときと変更時に更新します。AIが読めるのは最後の更新から7日間です。更新に失敗すると以前の内容が残ります。',
    'Updated when the library opens or changes. AI access expires 7 days after the last update. If an update fails, older data remains.',
  );
export const remoteWarning = () =>
  uiText(
    'クラウドのMCP共有を更新できません。古い内容が残っている可能性があります。データ管理で確認してください。',
    'Cloud MCP sharing could not update. Older content may still be available. Check Data management.',
  );

function field(title: string, id: string) {
  const label = el('label', 'field-label', title);
  const input = el('input', 'text-input');
  input.id = label.htmlFor = 'remote-' + id;
  input.autocomplete = 'off';
  input.spellcheck = false;
  return { label, input };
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
    const guide = guideLink(uiText('ChatGPTとの接続手順', 'ChatGPT setup guide (Japanese)'));
    if (store) guide.href = siteOrigin + '/guide/';
    guide.hash = 'cloud-mcp';
    box.append(guide);
  }
  box.append(body);
  panel.append(box);
  let busy = false;
  function tell(message: string, error = false) {
    status.textContent = message;
    status.className = error ? 'recovery-error' : 'field-hint';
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
        if (entry) connected(entry);
        tell(
          error instanceof RangeError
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
    const tag = field(uiText('共有するマイタグ', 'Personal tag to share'), 'tag');
    const choicesLabel = el(
      'strong',
      '',
      uiText('2. AIと共有する範囲を選ぶ', '2. Choose what to share with AI'),
    );
    choicesLabel.id = 'remote-scope-label';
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
    function option(title: string, id: string) {
      const checkbox = el('input');
      checkbox.type = 'checkbox';
      checkbox.id = 'remote-' + id;
      const row = el('label');
      row.append(checkbox, el('span', '', title));
      options.append(row);
      return checkbox;
    }
    const memos = option(uiText('メモの抜粋と単独メモ', 'Note excerpts and standalone notes'), 'memos');
    const files = option(
      uiText('共有リンクを含むファイルカード', 'File cards including shared links'),
      'files',
    );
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
    const count = el('strong');
    count.setAttribute('aria-live', 'polite');
    function selectedScope(): Pick<Remote, 'tag' | 'all' | 'memos' | 'files'> {
      return {
        ...(all.checked ? { all: true as const, tag: '' } : { tag: tag.input.value.trim().normalize('NFC') }),
        files: files.checked,
        memos: memos.checked,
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
        const allowed = [...choices]
          .filter(([, checkbox]) => checkbox.checked && !checkbox.disabled)
          .map(([op]) => op);
        await pairRemote(server.input.value, code.input.value, {
          ...scope,
          allowed,
        });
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
      replace.disabled = !memos.checked;
      if (replace.disabled) replace.checked = false;
      start.disabled =
        !links.querySelector('a') ||
        !/^[\w-]{43}$/.test(code.input.value.trim()) ||
        (!all.checked && (!tagged.checked || !tag.input.value.trim())) ||
        library.loadFailed;
      count.textContent = uiText('共有対象は{0}件です。', '{0} cards to share.', selectedCount());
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
        const urls = await connectRemoteLinks(origin);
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
    body.append(
      el('strong', '', uiText('1. 保存先に接続する', '1. Connect cloud storage')),
      hint(
        uiText(
          '通常の同期とは別に接続します。サーバーには共有内容とクラウドの認証情報が渡ります。信頼できるサーバーだけを指定してください。',
          'This connection is separate from sync. Use only a trusted server. It receives the shared content and cloud credentials.',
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
      choicesLabel,
      hint(
        uiText(
          '選んだ範囲のURL、タイトル、投稿者、マイタグ、投稿・概要の抜粋を自分のクラウドに保存します（上限4 MiB）。記事本文、添付画像、ファイルの原本は送りません。',
          'Your cloud stores URLs, titles, authors, personal tags and excerpts for the selected cards (up to 4 MiB). Article text, attachments and original files are excluded.',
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
      options,
      hint(interval()),
      count,
      start,
    );
    if (official) server.input.value = officialServer;
    void prepareLinks();
  }

  function connected(state: Remote) {
    const { key } = state;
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
        state.memos && uiText('メモの抜粋と単独メモ', 'Note excerpts and standalone notes'),
        state.files && uiText('共有リンクを含むファイルカード', 'File cards including shared links'),
        state.allowed.length
          ? state.allowed.map(label).join(' / ')
          : uiText('読み取り専用', 'Read-only access'),
      ]
        .filter(Boolean)
        .join(' · ');
      body.append(hint(scope), hint(interval()));
      if (state.updatedAt)
        body.append(
          hint(
            uiText(
              '最終更新 {0}',
              'Last shared {0}',
              new Date(state.updatedAt).toLocaleString(currentLanguage()),
            ),
          ),
        );
      if (state.problem || state.unverified) body.append(el('p', 'recovery-error', remoteWarning()));
      else if (Date.now() >= state.updatedAt + 7 * 86400000)
        body.append(
          hint(uiText('共有を再開するには今すぐ更新してください。', 'Update now to resume sharing.')),
        );
      else {
        body.append(
          hint(
            uiText(
              'AIアプリに上のURLをOAuthで登録します。許可画面を開いたら、ここでコードを発行してください。',
              'Add the URL above to your AI app using OAuth. Generate a code here when the consent page opens.',
            ),
          ),
        );
        const invite = el('div');
        const requests = el('div', 'inbox-body');
        const review = async () => {
          const rows = await inspectRemote(key);
          requests.replaceChildren(
            hint(uiText('確認待ちの依頼 {0}件', 'Pending requests ({0})', rows.length)),
          );
          if (rows.length)
            requests.append(
              reviewRequests(rows, {
                allowed: state.allowed,
                task,
                status,
                decide: async (row, approve) => {
                  const outcome = await decideRemote(key, row, approve);
                  if (outcome === 'conflict') tell(conflict(), true);
                  panelUpdates.inbox?.();
                  await review();
                },
                apply: (selected, progress) => approveRemoteBatch(key, selected, progress),
                refresh: async () => {
                  panelUpdates.inbox?.();
                  await review();
                },
              }),
            );
        };
        actions.append(
          task(
            uiText('AI接続コードを発行', 'Get an AI connection code'),
            async () => {
              const input = field(
                uiText('AI接続コード（10分間有効）', 'AI connection code (valid for 10 minutes)'),
                'invite',
              );
              input.input.readOnly = true;
              input.input.value = await inviteRemote(key);
              input.input.onclick = () => input.input.select();
              invite.replaceChildren(
                hint(
                  uiText(
                    'このコードはMCPサーバーの許可画面にだけ入力してください。チャットには貼らないでください。',
                    'Enter this code only on the MCP consent page. Keep it out of chat.',
                  ),
                ),
                input.label,
                input.input,
              );
            },
            true,
          ),
        );
        if (state.allowed.length)
          actions.append(
            task(uiText('依頼を確認', 'Check requests'), async () => {
              await review();
              requests.firstElementChild?.scrollIntoView?.({ block: 'nearest' });
            }),
          );
        body.append(actions, invite, requests);
      }
      const refresh = task(uiText('今すぐ更新', 'Update now'), async () => {
        if (library.loadFailed || library.transferring) return;
        await refreshRemote(key);
        await draw();
      });
      refresh.disabled = library.loadFailed;
      actions.append(refresh);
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
    body.replaceChildren();
    if (entry) connected(entry);
    else if (enabled) setup();
    else box.remove();
  }
  box.ontoggle = () => {
    if (box.open) run(draw);
    else if (!busy) body.replaceChildren();
  };
  if (!enabled)
    void remoteState()
      .then((entry) => {
        if (!entry) box.remove();
      })
      .catch(() => tell(remoteWarning(), true));
}
