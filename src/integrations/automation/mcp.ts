import { currentLanguage, uiText } from '../../lib/i18n';
import {
  changeMcpExport,
  mcpEditLimits,
  mcpState,
  refreshMcpExport,
  startMcpExport,
} from '../../lib/mcp-export';
import { refreshRemote, startRemoteAutoApply } from '../../lib/mcp-remote';
import { matchesMcpTag } from '../../lib/mcp-scope';
import { panelUpdates, toast } from '../../ui/dialogs';
import { button, el } from '../../ui/elements';
import { isDemo, library } from '../../ui/library-state';
import { mcpPaused, mcpWarning } from '../../ui/mcp-panel';
import { phixivPlugin } from '../artwork';
import { pollInbox } from '../../ui/mcp-inbox-panel';
import { remoteWarning } from '../../ui/mcp-remote-panel';
import type { McpJob } from './contract';

let mcpTimer: ReturnType<typeof setTimeout> | undefined;
let stopAutoApply: (() => void) | undefined;
let mcpWriting = false,
  mcpReported = false,
  remoteReported = false;

// ローカルのファイルや受信箱がなくても、設定済みのクラウド共有は更新する。
// 受信箱の定期確認からは呼ばず、一覧を開いたときと変更時にだけ実行する。
async function updateRemote() {
  try {
    await refreshRemote();
    remoteReported = false;
  } catch {
    if (!remoteReported) toast(remoteWarning(), true);
    remoteReported = true;
  } finally {
    panelUpdates.remote?.();
  }
}

function scheduleMcpExport() {
  if (isDemo || !navigator.locks || mcpTimer) return;
  stopAutoApply ??= startRemoteAutoApply(
    () => panelUpdates.remote?.(),
    () => !library.loadFailed && !library.transferring && !document.querySelector('dialog[open]'),
    (count) => {
      if (count)
        toast(
          uiText(
            '確認が必要な変更が{0}件あります。「AI連携」→「変更を確認」を開いてください。',
            '{0} changes need review. Open AI integration and select Review changes.',
            count,
          ),
        );
    },
    // 保存先の設定から「今すぐ同期」を実行できる。編集・確認中のダイアログは中断しない。
    () =>
      !library.loadFailed &&
      !library.transferring &&
      !document.querySelector('dialog[open]:not(:has(.storage-actions))'),
  );

  // 最後の1件を共有対象から外したときも、古いカードがファイルに残らないよう更新する。
  mcpTimer = setTimeout(async () => {
    mcpTimer = undefined;
    // 読み込み失敗は「0件」と区別する。転送中なら、終了を待ってから再試行する。
    if (library.loadFailed) return;
    if (library.transferring || mcpWriting) return scheduleMcpExport();

    mcpWriting = true;
    void updateRemote();
    try {
      const state = await refreshMcpExport();
      panelUpdates.mcp?.(state);

      // 同じ不具合が続いている間は、更新のたびに警告を繰り返さない。
      const warn = !!(state?.problem || state?.paused);
      if (warn && !mcpReported) toast(state?.paused ? mcpPaused() : mcpWarning(), true);
      mcpReported = warn;
    } catch {
      if (!mcpReported) toast(mcpWarning(), true);
      mcpReported = true;
    } finally {
      mcpWriting = false;
    }
  }, 1500);
}

export const mcpUpdates: McpJob = {
  // 受信箱の確認だけで、全カードの書き出しを繰り返さない。
  intervalMs: 15000,
  schedule(periodic) {
    if (periodic) return pollInbox();
    scheduleMcpExport();
  },

  showSettings: showLocalSettings,
};

function showLocalSettings(
  context: Parameters<McpJob['showSettings']>[0],
  limits?: Awaited<ReturnType<typeof mcpEditLimits>>,
) {
  const { controls, actions, state, run, show, tell } = context;
  const active = !!state && !limits;
  const mcpPicker = (
    window as Window & {
      showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
    }
  ).showSaveFilePicker;

  // 新規作成に必要な機能がなくても、開始済みの共有を停止できるようにする。
  if (!state && (!mcpPicker || !navigator.locks)) {
    tell(
      uiText(
        'この環境では自動更新を使えません。手動のJSONLバックアップには、非共有のメモや添付画像、記事本文も含まれます。--tag や --site で絞らないと全投稿と通常のブックマークが検索対象です。--memos で独立メモ、--files でファイルカードも対象になります。接続前に --check で件数を確認してください。',
        'Automatic updates are unavailable here. Manual JSONL backups include private notes, attachments and article text. Without --tag or --site, all posts and regular bookmarks are searchable. --memos includes standalone notes and --files includes file cards. Check the count with --check before connecting.',
      ),
    );
    return;
  }

  controls.append(
    el(
      'p',
      'field-hint',
      uiText(
        '一覧を開くときと、開いている間に変更があったときに更新します。指定したマイタグのカードだけが対象です。URL、投稿・概要、ほかのタグも暗号化せず保存され、接続先のAIが参照できます。',
        'Updates on opening the library and when it changes while open. Only cards with this tag are included. URLs, posts, summaries and other tags are saved unencrypted and can be read by the connected AI.',
      ),
    ),
  );

  // 閲覧時には全項目を固定し、編集を始めてから変更できる欄だけを開く。
  const label = el('label', 'field-label', uiText('共有するマイタグ', 'Personal tag to share'));
  const tag = el('input', 'text-input');
  tag.id = label.htmlFor = 'mcp-tag';
  tag.value = state?.tag ?? (currentLanguage() === 'ja' ? 'AI用' : 'AI');
  tag.maxLength = 80;
  tag.disabled = active || !!limits?.tag;

  const tags = el('datalist');
  tags.id = 'mcp-tags';
  tag.setAttribute('list', tags.id);
  if (!active) for (const row of library.groups.tags) tags.append(new Option(row.tag));
  controls.append(label, tag, tags);

  const options = el('div', 'recovery-actions');

  function option(title: string, checked = false) {
    const check = el('input');
    check.type = 'checkbox';
    check.checked = checked;
    check.disabled = active;
    const item = el('label');
    item.append(check, title);
    options.append(item);
    return check;
  }

  const articles = option(uiText('記事本文', 'Article text'), state?.articles);
  const memos = option(uiText('メモ', 'My note'), state?.memos);
  if (limits?.memos) memos.disabled = true;
  const images = option(uiText('共有を許可した添付画像', 'Approved attachments'), state?.images);
  const files = option(uiText('ファイルカード', 'File cards'), state?.files);
  const fileHint = el(
    'p',
    'field-hint',
    uiText(
      '共有リンクもAIに渡ります。端末のファイルは中身や保存場所を共有しません。MCPでも --files を指定してください。',
      'AI can see shared links. Local file contents and paths stay private. Also use --files in MCP.',
    ),
  );
  fileHint.id = 'mcp-files-hint';
  fileHint.hidden = !files.checked;
  files.setAttribute('aria-describedby', fileHint.id);
  controls.append(options, fileHint);
  const viewing = phixivPlugin?.mcp.addViewingOption(options, controls, 'mcp', state, !active);

  if (!state || limits) {
    const start = button(
      state
        ? uiText('同じファイルで共有を更新', 'Update this shared file')
        : uiText('新しいファイルを選んで開始', 'Choose a new file to start'),
      'button secondary small',
      () =>
        void run(async () => {
          if (library.loadFailed || library.transferring) throw new Error('Library unavailable');
          const scope = {
            tag: tag.value.trim(),
            articles: articles.checked,
            memos: memos.checked,
            images: images.checked,
            files: files.checked,
            ...viewing?.(),
          };

          if (state) {
            const updated = await changeMcpExport(state, scope);
            show(updated);
            if (!updated.problem) tell(uiText('共有設定を更新しました。', 'Shared file settings updated.'));
            return;
          }
          const file = await mcpPicker!.call(window, { suggestedName: 'truefav-mcp.jsonl' });
          show(await startMcpExport(file, scope));
        }),
    );

    // 保存元サイトのドメインはマイタグに含めず、実際に共有する件数を表示する。
    const preview = () => {
      const name = tag.value.normalize('NFC').trim();
      start.disabled = !name || library.loadFailed;
      fileHint.hidden = !files.checked;
      const count = library.posts.filter((p) => matchesMcpTag(p, name, files.checked, memos.checked)).length;
      if (state)
        return tell(
          uiText(
            '「{0}」を対象{1}件で書き換えます。--follow を指定したAIには次の読み込みから反映されます。',
            '“{0}” will be replaced with {1} matching cards. Clients using --follow will see the changes on their next read.',
            state.name,
            count,
          ),
        );
      tell(
        uiText(
          '現在の対象は{0}件です。既存のバックアップとは別の新しいファイルを選んでください。',
          '{0} matching cards. Choose a new file separate from your backups.',
          count,
        ),
      );
    };

    tag.oninput = preview;
    files.onchange = preview;
    memos.onchange = preview;
    preview();
    if (limits?.tag)
      controls.append(
        el(
          'p',
          'field-hint',
          uiText(
            'このPCで書き込みを許可している間はマイタグを変更できません。メモの置き換えを許可している場合はメモの共有も必要です。',
            'The shared tag is fixed while writing on this PC is enabled. Allowing note replacement also requires sharing notes.',
          ),
        ),
      );
    controls.append(start);
    if (state)
      controls.append(
        button(
          uiText('キャンセル', 'Cancel'),
          'button secondary small',
          () => void run(async () => show(await mcpState())),
        ),
      );
    return;
  }

  const edit = button(
    uiText('PCの共有設定を変更', 'Edit local sharing settings'),
    'button secondary small',
    () =>
      void run(async () => {
        const limits = await mcpEditLimits(state);
        controls.replaceChildren();
        controls.dataset.mcpEditing = 'true';
        showLocalSettings(context, limits);
      }),
  );
  edit.disabled = library.loadFailed;
  actions.append(edit);
  const update = button(
    uiText('今すぐ更新', 'Update now'),
    'button secondary small',
    () => void run(async () => show(await refreshMcpExport(true))),
  );
  update.disabled = library.loadFailed;

  actions.append(update);
}
