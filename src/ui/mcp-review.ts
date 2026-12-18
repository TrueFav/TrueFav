import { uiText } from '../lib/i18n';
import type { BatchProgress, BatchResult } from '../lib/mcp-batch';
import type { McpRequest, WriteOp } from '../lib/mcp-request';
import { toast } from './dialogs';
import { el } from './elements';
import { library } from './library-state';

type Task = (title: string, work: () => Promise<void>, primary?: boolean) => HTMLButtonElement;
type Review = {
  allowed: WriteOp[];
  task: Task;
  status: HTMLElement;
  decide: (row: McpRequest, approve: boolean) => Promise<void>;
  apply: (selected: McpRequest[], progress: BatchProgress) => Promise<BatchResult>;
  refresh: () => Promise<void>;
};

export function label(op: WriteOp) {
  switch (op) {
    case 'note':
      return uiText('メモを追加', 'Add note');
    case 'bookmark':
      return uiText('URLを追加', 'Add URL');
    case 'tags':
      return uiText('タグを追加', 'Add tags');
    case 'append':
      return uiText('メモに追記', 'Append to note');
    case 'replace':
      return uiText('メモを置き換え（毎回確認）', 'Replace note (always ask)');
  }
}
const hint = (value: string) => el('p', 'field-hint', value);
export const conflict = () =>
  uiText(
    '変更できません。共有範囲やカードの最新版、重複を確認してください。',
    'Check the scope, latest card and duplicates.',
  );

function reviewRequest(
  row: McpRequest,
  allowed: WriteOp[],
  task: Task,
  decide: (approve: boolean) => Promise<void>,
) {
  const card = el('article', 'inbox-card');
  const target = 'id' in row ? library.posts.find((p) => p.id === row.id) : undefined;
  const title = el('strong', '', label(row.op));
  card.append(title);
  if (target) card.append(el('div', '', target.kind === 'bookmark' ? target.title : target.text));
  if ('title' in row && row.title) card.append(el('div', '', row.title));
  if ('url' in row) card.append(el('div', '', row.url));
  if (row.op === 'replace' && target?.memo) {
    card.append(
      hint(uiText('現在のメモ', 'Current note')),
      el('pre', '', target.memo),
      hint(uiText('変更後', 'After')),
    );
  }
  if ('memo' in row && row.memo) card.append(el('pre', '', row.memo));
  if ('tags' in row && row.tags?.length)
    card.append(el('div', '', row.tags.map((tag) => '#' + tag).join(' ')));
  const actions = el('div', 'recovery-actions');
  const approve = task(
    uiText('反映する', 'Apply request'),
    async () => {
      if (
        row.op === 'replace' &&
        !window.confirm(
          uiText('表示した内容でメモを置き換えますか？', 'Replace this note with the displayed text?'),
        )
      )
        return;
      await decide(true);
    },
    true,
  );
  approve.disabled = !allowed.includes(row.op) || ('id' in row && target?.updatedAt !== row.base);
  if (approve.disabled) card.append(hint(conflict()));
  actions.append(
    approve,
    task(uiText('見送る', 'Dismiss request'), () => decide(false)),
  );
  card.append(actions);
  return { card, title, selectable: row.op !== 'replace' && !approve.disabled };
}

function resultText(result: BatchResult, total: number) {
  const { applied, skipped, interrupted } = result;
  if (interrupted)
    return uiText(
      '処理を中断しました。反映 {0}件、スキップ {1}件、未処理 {2}件です。もう一度「依頼を確認」を押してください。',
      'Stopped. Applied {0}, skipped {1}, unprocessed {2}. Check requests again.',
      applied,
      skipped,
      total - applied - skipped,
    );
  if (skipped)
    return uiText(
      '{0}件を反映しました。変更済み・重複などのため{1}件をスキップしました。',
      'Applied {0}. Skipped {1} due to changes, duplicates or conflicts.',
      applied,
      skipped,
    );
  return uiText('AIの変更を{0}件反映しました。', 'Applied {0} AI changes.', applied);
}

// 画面に出した依頼とチェック欄をひも付ける。再取得した新着を全選択に含めない。
export function reviewRequests(rows: McpRequest[], review: Review) {
  const { task, allowed, status } = review;
  const list = el('div', 'inbox-body inbox-review');
  const choices = new Map<HTMLInputElement, McpRequest>();
  for (const [index, row] of rows.entries()) {
    const { card, title, selectable } = reviewRequest(row, allowed, task, (approve) =>
      review.decide(row, approve),
    );
    if (rows.length > 1 && selectable) {
      const input = el('input', 'inbox-select');
      input.type = 'checkbox';
      // 同じ種類の依頼が続いても、読み上げで選択対象を区別できるようにする。
      const subject = title.nextElementSibling?.textContent?.slice(0, 80);
      input.setAttribute('aria-label', [index + 1, label(row.op), subject].filter(Boolean).join(' · '));
      const option = el('label', 'inbox-choice');
      title.replaceWith(option);
      option.append(input, title);
      choices.set(input, row);
    }
    list.append(card);
  }
  if (!choices.size) return list;
  const bar = el('div', 'inbox-batch');
  const all = el('input', 'inbox-select-all');
  all.type = 'checkbox';
  const toggle = el('label', 'inbox-choice');
  toggle.append(all, el('span', '', uiText('表示中の依頼をすべて選択', 'Select all displayed requests')));
  const selected = () => [...choices].filter(([input]) => input.checked).map(([, row]) => row);
  const caption = (n: number) => uiText('選択した依頼を反映（{0}件）', 'Apply selected ({0})', n);
  const apply = task(
    caption(0),
    async () => {
      const pending = selected();
      if (!pending.length || library.loadFailed || library.transferring) return;
      if (
        !window.confirm(
          uiText(
            '選択した{0}件を反映しますか？ 変更済みの依頼や重複はスキップします。',
            'Apply {0} selected requests? Changed requests and duplicates will be skipped.',
            pending.length,
          ),
        )
      )
        return;
      const progress: BatchProgress = (done, total) => {
        status.textContent = uiText(
          '依頼を反映中（{0} / {1}件）',
          'Applying requests ({0} / {1})',
          done,
          total,
        );
      };
      progress(0, pending.length);
      status.scrollIntoView?.({ block: 'nearest' });
      const result = await review.apply(pending, progress);
      const message = resultText(result, pending.length);
      // 反映後の再取得だけが失敗しても、すでに保存できた件数は伝える。
      status.textContent = message;
      try {
        await review.refresh();
        if (status.textContent !== message)
          status.textContent = [message, status.textContent].filter(Boolean).join(' ');
        status.scrollIntoView?.({ block: 'nearest' });
        if (!status.isConnected || !status.closest('details[open]')) toast(message, result.interrupted);
      } catch (error) {
        toast(message, result.interrupted);
        throw error;
      }
    },
    true,
  );
  apply.classList.add('inbox-apply-selected');
  function update() {
    const n = selected().length;
    all.checked = n === choices.size;
    all.indeterminate = n > 0 && n < choices.size;
    apply.disabled = !n || library.loadFailed || library.transferring;
    apply.textContent = caption(n);
    for (const input of choices.keys())
      input.closest('.inbox-card')?.classList.toggle('is-selected', input.checked);
  }
  all.onchange = () => {
    for (const input of choices.keys()) input.checked = all.checked;
    update();
  };
  for (const input of choices.keys()) input.onchange = update;
  update();
  bar.append(toggle, apply);
  list.prepend(bar);
  return list;
}
