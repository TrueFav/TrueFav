import { cardHeading } from '../lib/card-heading';
import { uiText } from '../lib/i18n';
import type { BatchProgress, BatchResult } from '../lib/mcp-batch';
import type { McpRequest } from '../lib/mcp-request';
import type { RemotePermission } from '../lib/mcp-remote-permissions';
import { receiptNumber } from '../lib/mcp-receipt';
import type { SharingScope } from '../lib/mcp-scope';
import { toast } from './dialogs';
import { el } from './elements';
import { library } from './library-state';
import { reviewSharing } from './mcp-review-sharing';
import { showMemoDifference } from './memo-difference';
import { reviewReason } from '../lib/notification-issues';
import type { ChangeReview } from '../lib/mcp-results';

type Task = (title: string, work: () => Promise<void>, primary?: boolean) => HTMLButtonElement;
type Review = {
  scope: SharingScope;
  remote: boolean;
  reviews?: ChangeReview[];
  allowed: RemotePermission[];
  task: Task;
  status: HTMLElement;
  decide: (row: McpRequest, approve: boolean, shareTag?: string) => Promise<void>;
  apply: (
    selected: McpRequest[],
    progress: BatchProgress,
    shareTags: ReadonlyMap<string, string>,
  ) => Promise<BatchResult>;
  refresh: () => Promise<void>;
};

export function reference(requestId: string) {
  return uiText('受付番号 {0}', 'Receipt ID {0}', receiptNumber(requestId));
}
export function label(op: RemotePermission) {
  switch (op) {
    case 'note':
      return uiText('メモを追加', 'Add note');
    case 'bookmark':
      return uiText('URLを追加', 'Add URL');
    case 'tags':
      return uiText('タグを追加', 'Add tags');
    case 'append':
      return uiText('メモに追記', 'Append to note');
    case 'check':
      return uiText('Markdownのチェックを付ける・外す', 'Check or uncheck Markdown tasks');
    case 'replace':
      return uiText('メモを置き換え', 'Replace note');
  }
}
const hint = (value: string) => el('p', 'field-hint', value);
export const conflict = () =>
  uiText(
    '変更できません。共有範囲やカードの最新版、重複を確認してください。',
    'Check the scope, latest card and duplicates.',
  );

function reviewRequest(row: McpRequest, review: Review) {
  const { allowed, task, decide, scope, remote } = review;
  const card = el('article', 'inbox-card');
  const target = 'id' in row ? library.posts.find((p) => p.id === row.id) : undefined;
  const patch = 'lines' in row;
  const title = el('strong', '', label(patch ? 'check' : row.op));
  card.append(title);
  const hold = review.reviews?.find((r) => r.requestId === row.requestId);
  if (hold) card.append(hint(reviewReason(hold.reason)));
  if (target) {
    // 置き換え時はすぐ下に現在の全文を出すので、本文を繰り返さない。
    const subject =
      target.kind === 'post'
        ? target.text
        : target.title || (row.op === 'replace' ? '' : cardHeading(target).title);
    if (subject) card.append(el('div', '', subject));
  }
  if ('title' in row && row.title) card.append(el('div', '', row.title));
  if ('url' in row) card.append(el('div', '', row.url));
  if (patch) {
    // 保留した差分を、現在の別の版の本文に当てはめて表示しない。
    card.append(el('div', '', (row.checked ? '☑ ' : '☐ ') + row.lines.map((line) => '#' + line).join(', ')));
  } else if ((row.op === 'replace' || row.op === 'append') && target?.memo) {
    const next = row.op === 'append' ? target.memo + '\n\n' + row.memo : row.memo;
    card.append(showMemoDifference(target.memo, next));
  } else if ('memo' in row && row.memo) card.append(el('pre', '', row.memo));
  if ('tags' in row && row.tags?.length)
    card.append(el('div', '', row.tags.map((tag) => '#' + tag).join(' ')));
  card.append(hint(reference(row.requestId)));
  // チェックの許可だけでは、保留された全文置換に手動で許可を与えない。
  const checkOnly =
    remote && row.op === 'replace' && allowed.includes('check') && !allowed.includes('replace');
  const preview = allowed.includes(row.op) && reviewSharing(row, scope, remote, target);
  let shareTag: string | undefined;
  if (preview) {
    const info = el('div', 'inbox-sharing');
    const message = el('div', '', preview.message);
    message.setAttribute('role', 'status');
    info.append(message);
    const { withTag } = preview;
    if (withTag) {
      const option = el('label', 'inbox-choice');
      const input = el('input', 'inbox-add-share-tag');
      input.type = 'checkbox';
      input.autocomplete = 'off';
      const tag = scope.tag;
      input.onchange = () => {
        shareTag = input.checked ? tag : undefined;
        message.textContent = input.checked ? withTag : preview.message;
      };
      option.append(
        input,
        el(
          'span',
          '',
          uiText('反映時に共有用マイタグ「{0}」を追加する', 'Add the sharing tag “{0}” when applying', tag),
        ),
      );
      info.append(option);
    }
    card.append(info);
  } else
    card.append(
      hint(
        checkOnly && !patch
          ? uiText(
              'チェックの変更だけを許可しています。自動で反映できなかった置き換えは見送り、必要なチェックをメモで変更してください。',
              'Only checkbox changes are allowed. Dismiss this unapplied replacement and update any checkboxes in the note yourself.',
            )
          : conflict(),
      ),
    );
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
      await decide(row, true, shareTag);
    },
    true,
  );
  approve.disabled = !preview || !!preview.blocked;
  if (!checkOnly && !patch) actions.append(approve);
  actions.append(task(uiText('見送る', 'Dismiss request'), () => decide(row, false)));
  card.append(actions);
  return { card, title, selectable: row.op !== 'replace' && !approve.disabled, shareTag: () => shareTag };
}

function resultText(result: BatchResult, total: number) {
  const { applied, skipped, interrupted } = result;
  if (interrupted)
    return uiText(
      '処理を中断しました。反映 {0}件、スキップ {1}件、未処理 {2}件です。もう一度「変更を確認」を押してください。',
      'Stopped. Applied {0}, skipped {1}, unprocessed {2}. Select Review changes again.',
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
  const { task, status } = review;
  const list = el('div', 'inbox-body inbox-review');
  const choices = new Map<HTMLInputElement, { row: McpRequest; shareTag: () => string | undefined }>();
  for (const [index, row] of rows.entries()) {
    const { card, title, selectable, shareTag } = reviewRequest(row, review);
    if (rows.length > 1 && selectable) {
      const input = el('input', 'inbox-select');
      input.type = 'checkbox';
      // 同じ種類の依頼が続いても、読み上げで選択対象を区別できるようにする。
      const subject = title.nextElementSibling?.textContent?.slice(0, 80);
      input.setAttribute('aria-label', [index + 1, label(row.op), subject].filter(Boolean).join(' · '));
      const option = el('label', 'inbox-choice');
      title.replaceWith(option);
      option.append(input, title);
      choices.set(input, { row, shareTag });
    }
    list.append(card);
  }
  if (!choices.size) return list;
  const bar = el('div', 'inbox-batch');
  const all = el('input', 'inbox-select-all');
  all.type = 'checkbox';
  const toggle = el('label', 'inbox-choice');
  toggle.append(all, el('span', '', uiText('表示中の変更をすべて選択', 'Select all displayed changes')));
  const selected = () => [...choices].filter(([input]) => input.checked).map(([, choice]) => choice);
  const caption = (n: number) => uiText('選択した変更を反映（{0}件）', 'Apply selected ({0})', n);
  const apply = task(
    caption(0),
    async () => {
      const requests = selected();
      const pending = requests.map(({ row }) => row);
      if (!pending.length || library.loadFailed || library.transferring) return;
      const shareTags = new Map<string, string>();
      for (const { row, shareTag } of requests) {
        const tag = shareTag();
        if (tag) shareTags.set(row.requestId, tag);
      }
      let question = uiText(
        '選択した{0}件を反映しますか？ 内容が変わったものや重複はスキップします。',
        'Apply {0} selected changes? Modified or duplicate entries will be skipped.',
        pending.length,
      );
      if (shareTags.size)
        question +=
          '\n' +
          uiText(
            '選択したうち{0}件に共有用マイタグ「{1}」を追加します。',
            'The sharing tag “{1}” will be added to {0} selected cards.',
            shareTags.size,
            review.scope.tag,
          );
      if (!window.confirm(question)) return;
      const progress: BatchProgress = (done, total) => {
        status.textContent = uiText(
          '変更を反映中（{0} / {1}件）',
          'Applying changes ({0} / {1})',
          done,
          total,
        );
      };
      progress(0, pending.length);
      status.scrollIntoView?.({ block: 'nearest' });
      const result = await review.apply(pending, progress, shareTags);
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
