import { cardHeading } from '../lib/card-heading';
import { currentLanguage, uiText } from '../lib/i18n';
import { mcpHistory, undoMcpChanges, type McpChange } from '../lib/repository';
import { beginButtonProgress } from './button-progress';
import { action, panelUpdates } from './dialogs';
import { button, el } from './elements';
import { library } from './library-state';
import { hint, type PanelActions } from './mcp-remote/common';
import { label } from './mcp-review';
import { showMemoDifference } from './memo-difference';

export function showHistory(
  body: HTMLElement,
  entries: McpChange[],
  task: PanelActions['task'],
  draw: () => Promise<void>,
  status: HTMLElement,
) {
  if (!entries.length) return;
  const undo = async (edits: McpChange[]) => {
    if (
      !window.confirm(
        uiText(
          'AIの変更を{0}件取り消しますか？ 新しいカードはゴミ箱に移し、編集済みのカードは残します。',
          'Undo {0} AI changes? New cards go to trash. Later edits are kept.',
          edits.length,
        ),
      )
    )
      return;
    const count = await undoMcpChanges(edits.map((edit) => edit.requestId));
    await draw();
    status.textContent = uiText('{0}件を取り消しました。', 'Undid {0} changes.', count);
  };
  body.append(
    el('strong', '', uiText('この端末の変更履歴（最新100件）', 'Recent changes on this device (up to 100)')),
  );
  if (entries.length > 1)
    body.append(task(uiText('まとめて取り消す', 'Undo all listed changes'), () => undo(entries)));
  const items = el('div', 'inbox-log');
  const posts = new Map(library.posts.map((p) => [p.id, p]));
  for (const entry of entries) {
    const post = posts.get(entry.id);
    const line = el('div', 'inbox-card');
    const name = post ? (post.kind === 'bookmark' ? cardHeading(post).title : post.text).slice(0, 90) : '';
    line.append(
      el('div', '', name ? label(entry.op) + ' · ' + name : label(entry.op)),
      hint(new Date(entry.applied).toLocaleString(currentLanguage())),
      task(uiText('取り消す', 'Undo change'), () => undo([entry])),
    );
    if (
      post?.updatedAt === entry.revision &&
      post.memo &&
      (entry.op === 'replace' || entry.op === 'append')
    ) {
      const details = el('details');
      details.append(el('summary', '', uiText('本文の変更箇所', 'Changes to note text')));
      details.ontoggle = () => {
        if (!details.open || details.childElementCount !== 1) return;
        const before = entry.op === 'append' ? post.memo!.slice(0, entry.length) : (entry.memo ?? '');
        details.append(showMemoDifference(before, post.memo!, true));
      };
      line.append(details);
    }
    items.append(line);
  }
  body.append(items);
}

// ファイル受信箱を使わない端末でも、接続を解除した後まで履歴と取り消しを残す。
export function historyPanel() {
  const box = el('details', 'recovery-panel mcp-inbox');
  const status = hint('');
  status.setAttribute('role', 'status');
  const body = el('div', 'inbox-body');
  box.append(el('summary', 'panel-title', uiText('AIの変更履歴', 'AI change history')), status, body);
  function run(work: () => Promise<void>, control?: HTMLButtonElement) {
    if (!box.open || !box.isConnected || body.inert) return;
    const finish = control && beginButtonProgress(control);
    body.inert = true;
    status.textContent = '';
    void action(work).finally(() => {
      body.inert = false;
      finish?.();
    });
  }
  function task(title: string, work: () => Promise<void>) {
    const control = button(title, 'button secondary small', () => run(work, control));
    return control;
  }
  async function draw() {
    const entries = await mcpHistory();
    body.replaceChildren();
    if (entries.length) showHistory(body, entries, task, draw, status);
    else body.append(hint(uiText('まだ変更履歴がありません。', 'No revisions yet.')));
  }
  panelUpdates.inbox = () => run(draw);
  box.ontoggle = () => {
    if (box.open) run(draw);
  };
  return box;
}
