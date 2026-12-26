import { uiText } from '../lib/i18n';
import { setupInbox, stopInbox, withMcpExport } from '../lib/mcp-export';
import { approveInboxBatch, inspectInbox, decideMcpRequest, receiveMcpRequests } from '../lib/mcp-inbox';
import type { WriteOp } from '../lib/mcp-request';
import { mcpHistory } from '../lib/repository';
import { action, panelUpdates, toast } from './dialogs';
import { button, el } from './elements';
import { library, isDemo } from './library-state';
import { showHistory } from './mcp-history';
import { conflict, label, reviewRequests } from './mcp-review';

let checking = false;
let notice = '';
let localWaiting = 0;
const errorText = () =>
  uiText(
    '変更を読み込めません。書き込み用ファイルとアクセス許可を確認してください。',
    'Could not load changes. Check the file for changes and its permissions.',
  );
const waitingText = (n: number) =>
  uiText(
    'このPCで確認が必要な変更が{0}件あります。「AI連携」→「AIの変更履歴」を開いてください。',
    '{0} local changes need review. Open AI integration and select AI change history.',
    n,
  );

export async function pollInbox() {
  if (isDemo || !navigator.locks || checking || library.loadFailed || library.transferring) return;
  checking = true;
  try {
    const report = await receiveMcpRequests();
    localWaiting = report?.waiting ?? 0;
    const next = report?.waiting ? waitingText(report.waiting) : '';
    if (next && next !== notice) toast(next);
    if (next !== notice || report?.applied) panelUpdates.inbox?.();
    notice = next;
  } catch {
    if (localWaiting) {
      localWaiting = 0;
      panelUpdates.inbox?.();
    }
    if (notice !== errorText()) toast(errorText(), true);
    notice = errorText();
  } finally {
    checking = false;
  }
}

const hint = (value: string) => el('p', 'field-hint', value);
const permissionLabel = (op: WriteOp) =>
  op === 'replace' ? uiText('メモを置き換え（毎回確認）', 'Replace note (always ask)') : label(op);
const flags: [WriteOp[], string][] = [
  [['bookmark', 'note'], '--allow-create'],
  [['tags'], '--allow-tags'],
  [['append'], '--allow-append'],
  [['replace'], '--allow-replace'],
];

export function mcpInboxControls(panel: HTMLElement) {
  const box = el('details', 'recovery-panel mcp-inbox');
  const summary = el('summary', 'panel-title', uiText('AIの変更履歴', 'AI change history'));
  const badge = el('span');
  summary.append(badge);
  const updateBadge = () => {
    badge.textContent = localWaiting
      ? ' · ' + uiText('確認が必要な変更 {0}件', 'Changes to review ({0})', localWaiting)
      : '';
  };
  updateBadge();
  const status = hint('');
  status.setAttribute('role', 'status');
  const content = el('div', 'inbox-body');
  const details = el('details', 'mcp-local-write');
  const body = el('div', 'inbox-body');
  details.append(el('summary', '', uiText('このPCでの書き込み', 'Writes on this PC')), body);
  const history = el('div', 'inbox-body');
  content.append(details, history);
  box.append(summary, status, content);
  panel.append(box);
  let busy = false;
  function run(work: () => Promise<void>) {
    if (busy) return;
    busy = content.inert = true;
    status.textContent = '';
    void action(async () => {
      try {
        await work();
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) status.textContent = errorText();
      } finally {
        busy = content.inert = false;
      }
    });
  }
  function task(title: string, work: () => Promise<void>, primary = false) {
    return button(title, primary ? 'button primary small' : 'button secondary small', () => run(work));
  }
  function setup(memos: boolean) {
    const group = el('div', 'inbox-options');
    const options = new Map<HTMLInputElement, WriteOp[]>();
    const toggle = (name: string) => {
      const row = el('label');
      const checkbox = el('input');
      checkbox.type = 'checkbox';
      row.append(checkbox, el('span', '', name));
      group.append(row);
      return checkbox;
    };
    for (const [ops] of flags) {
      const control = toggle(ops.map(permissionLabel).join(' / '));
      if (ops.includes('replace') && !memos) control.disabled = true;
      options.set(control, ops);
    }
    if (!memos)
      group.append(
        hint(uiText('メモの置き換えには「メモ」の共有が必要です。', 'Share notes to enable replacement.')),
      );
    const auto = toggle(
      uiText('追加と追記は確認せずに反映する', 'Apply additions and appends without asking'),
    );
    const start = task(
      uiText('書き込み用ファイルを作る', 'Create a file for changes'),
      async () => {
        const allowed = [...options].flatMap(([input, ops]) => (input.checked && !input.disabled ? ops : []));
        if (!allowed.length) return;
        const picker = (
          window as Window & {
            showSaveFilePicker?: (o: { suggestedName: string }) => Promise<FileSystemFileHandle>;
          }
        ).showSaveFilePicker!;
        const file = await picker.call(window, { suggestedName: 'truefav-inbox.jsonl' });
        await setupInbox(file, allowed, auto.checked);
        await draw();
      },
      true,
    );
    start.disabled = true;
    group.onchange = () => {
      start.disabled = ![...options.keys()].some((input) => input.checked);
    };
    body.append(
      hint(
        uiText(
          '許可する操作を選び、共有用とは別の空の .jsonl ファイルを作ります。このファイルに書き込めるアプリはすべて対象です。',
          'Choose permissions and create a separate empty .jsonl file. Any app that can write to this file can send changes.',
        ),
      ),
      group,
      start,
    );
  }

  async function draw(prompt = false) {
    // 共有を停止した後やPCのファイルが読めない場合も、変更履歴と取り消しは使える。
    const entries = await mcpHistory();
    history.replaceChildren();
    if (entries.length) showHistory(history, entries, task, draw, status);
    else history.append(hint(uiText('まだ変更履歴がありません。', 'No revisions yet.')));
    body.replaceChildren();
    const source = await withMcpExport(async (entry) => entry);
    const inbox = source?.inbox;
    details.hidden =
      !inbox && !('showSaveFilePicker' in window && typeof window.showSaveFilePicker === 'function');
    if (!inbox) {
      localWaiting = 0;
      updateBadge();
    }
    if (!source || source.state.paused || source.state.problem || source.state.unverified) {
      body.append(
        hint(
          uiText(
            '先に「MCP用ファイルの自動更新」を開始し、共有するマイタグを選んでください。',
            'First start automatic MCP file updates and select a tag to share.',
          ),
        ),
      );
    } else if (!inbox) setup(source.state.memos);
    if (inbox && source) {
      body.append(
        el('strong', '', inbox.handle.name + ' · #' + source.state.tag),
        hint(inbox.allowed.map(permissionLabel).join(' / ')),
      );
      if (inbox.automatic)
        body.append(
          hint(uiText('追加と追記は確認せずに反映する', 'Apply additions and appends without asking')),
        );
      body.append(
        hint(
          uiText(
            'MCPの起動引数に書き込み用ファイルのパスと許可を追加してください。',
            'Add the file path for changes and permissions to your MCP arguments.',
          ),
        ),
        el(
          'code',
          '',
          '--inbox <' +
            inbox.handle.name +
            '> ' +
            flags
              .filter(([ops]) => ops.some((op) => inbox.allowed.includes(op)))
              .map(([, flag]) => flag)
              .join(' '),
        ),
      );
      const buttons = el('div', 'recovery-actions');
      buttons.append(
        task(uiText('変更を確認', 'Review changes'), () => draw(true), true),
        task(uiText('受信を停止', 'Stop receiving'), async () => {
          await stopInbox(inbox.key);
          await draw();
          status.textContent = uiText(
            'MCPの --inbox と書き込み許可を外して再起動し、不要な書き込み用ファイルを削除してください。',
            'Restart MCP without --inbox and write permissions. Delete the file for changes if no longer needed.',
          );
        }),
      );
      body.append(buttons);
      try {
        const rows = await inspectInbox(prompt);
        localWaiting = rows.length;
        updateBadge();
        if (rows.length) {
          details.open = true;
          body.append(
            hint(uiText('確認が必要な変更 {0}件', 'Changes to review ({0})', rows.length)),
            hint(
              uiText(
                'ここでは共有用ファイルの設定を表示します。AIが検索できるのは、PC側のMCPでも許可した情報だけです。',
                'These previews use the shared file settings. AI can only search data also allowed by your local MCP server.',
              ),
            ),
            reviewRequests(rows.slice(0, 30), {
              scope: source.state,
              remote: false,
              allowed: inbox.allowed,
              task,
              status,
              decide: async (row, approve, shareTag) => {
                const outcome = await decideMcpRequest(inbox.key, row, approve, shareTag);
                await draw();
                if (outcome === 'conflict') status.textContent = conflict();
              },
              apply: (rows, progress, shareTags) => approveInboxBatch(inbox.key, rows, progress, shareTags),
              refresh: draw,
            }),
          );
        }
      } catch {
        status.textContent = errorText();
      }
    }
    body.append(
      hint(
        uiText(
          '書き込み用ファイルは暗号化されず、停止後も残ります。反映したカードは通常の同期・共有設定に従います。',
          'The unencrypted file remains after stopping. Applied cards follow your sync and sharing settings.',
        ),
      ),
    );
  }
  panelUpdates.inbox = () => {
    updateBadge();
    // 定期確認で新着があっても、選択中の一覧を勝手に入れ替えない。
    if (box.open && box.isConnected && !busy && !body.querySelector('.inbox-review input:checked')) run(draw);
  };
  box.ontoggle = () => {
    if (box.open) run(draw);
  };
}
