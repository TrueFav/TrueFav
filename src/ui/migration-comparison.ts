import { cardHeading } from '../lib/card-heading';
import { currentLanguage, uiText } from '../lib/i18n';
import type { MigrationChoice, MigrationReview } from '../lib/migration-review';
import { pendingMigration, resolveMigration } from '../lib/sync';
import type { Favorite } from '../lib/types';
import { button, el } from './elements';

function heading(card: Favorite) {
  if (card.deletedAt) return uiText('完全削除の記録', 'Permanent deletion record');
  return card.kind === 'bookmark' ? cardHeading(card).headline : card.author.name || card.url;
}

// プレビューで外部画像を読み込まず、HTMLやMarkdownも実行しない。
// 長い内容や添付のデータも確認できるように、詳細を展開した時だけ全項目を表示する。
function preview(card: Favorite) {
  const body = el('div', 'pending-memo-text');
  body.tabIndex = 0;
  const title = heading(card);
  if (title) body.append(el('strong', '', title));
  if (!card.deletedAt) {
    if (card.trashedAt) body.prepend(el('p', 'notice', uiText('ゴミ箱にあるカード', 'Card in the trash')));
    if (card.tags.length) body.append(el('p', '', card.tags.map((t) => '#' + t).join(' ')));
    if (card.text) body.append(el('p', '', card.text));
    if (card.memo) body.append(el('p', '', card.memo));
  }
  const detail = el('details');
  detail.append(el('summary', '', uiText('カードの全項目', 'All card fields')));
  const pre = el('pre');
  detail.append(pre);
  detail.ontoggle = () => {
    pre.textContent = detail.open ? JSON.stringify(card, null, 2) : '';
  };
  const date = new Date(card.updatedAt).toLocaleString(currentLanguage());
  return [el('small', '', date), body, detail];
}

export function compareMigration(
  review: MigrationReview,
  action: (fn: () => Promise<void>) => Promise<void>,
) {
  const records = [...review.values()].sort((a, b) => a.old.id.localeCompare(b.old.id));
  const choices = new Map<string, MigrationChoice>();
  const panel = el('details', 'migration-review');
  panel.append(
    el(
      'summary',
      '',
      uiText('クラウドの2つの版を比較（{0}件）', 'Compare cloud copies ({0})', String(records.length)),
    ),
  );
  let built = false;
  panel.ontoggle = () => {
    if (!panel.open || built) return;
    built = true;
    panel.append(
      el(
        'p',
        'field-hint',
        uiText(
          '形式の新旧と編集日時は異なります。カードごとに残す内容を選んでください。端末の未送信分はその後に照合します。',
          'The newer format may contain an older edit. Choose one copy per card. Unsynced local edits are checked afterwards.',
        ),
      ),
    );
    const field = el('fieldset', 'pending-memo');
    let index = 0;
    const navigation = el('div', 'pending-memo-actions');
    const back = button(uiText('前の比較', 'Previous comparison'), 'button secondary small', () => {
      if (index > 0) show(index - 1);
    });
    const next = button(uiText('次の比較', 'Next comparison'), 'button secondary small', () => {
      if (index < records.length - 1) show(index + 1);
    });
    const count = el('span', 'field-hint');
    count.setAttribute('role', 'status');
    navigation.append(back, next, count);
    const consent = el('label', 'migration-consent');
    const accepted = el('input');
    accepted.type = 'checkbox';
    consent.append(
      accepted,
      el(
        'span',
        '',
        uiText(
          '選ばなかった版はクラウドから取り除かれます。削除・復元と、タグによるAI共有への影響を確認しました。',
          'Unselected copies will be removed from cloud storage. I checked deletions, restorations and tag-based AI sharing.',
        ),
      ),
    );
    const submit = button(
      uiText('選んだ版で同期を再開', 'Resume sync with selected copies'),
      'button primary small',
      () => {
        // モバイルの実行中表示でボタンが無効になる前に、選択と同意を確定する。
        if (
          !panel.isConnected ||
          !panel.open ||
          submit.disabled ||
          !accepted.checked ||
          choices.size !== records.length ||
          review !== pendingMigration()
        )
          return;
        const selected = new Map(choices);
        submit.disabled = true;
        void action(async () => {
          if (!panel.isConnected || review !== pendingMigration()) return;
          await resolveMigration(review, selected);
        }).finally(() => {
          if (panel.isConnected) update();
        });
      },
    );
    accepted.onchange = update;
    function update() {
      back.disabled = index === 0;
      next.disabled = index === records.length - 1;
      count.textContent = uiText(
        '選択済み {0} / {1}件',
        'Selected {0} of {1}',
        String(choices.size),
        String(records.length),
      );
      accepted.disabled = choices.size !== records.length;
      submit.disabled = accepted.disabled || !accepted.checked || review !== pendingMigration();
    }
    function show(position: number) {
      index = position;
      const record = records[index];
      const id = record.old.id;
      const legend = el(
        'legend',
        '',
        uiText('残す版（{0} / {1}）', 'Copy to keep ({0} of {1})', String(index + 1), String(records.length)),
      );
      legend.tabIndex = -1;
      const options = el('div', 'pending-memo-options');
      function option(which: MigrationChoice, label: string) {
        const column = el('div');
        const radio = el('input');
        radio.type = 'radio';
        radio.name = 'migration-copy';
        radio.value = which;
        radio.checked = choices.get(id) === which;
        radio.onchange = () => {
          if (!radio.checked) return;
          choices.set(id, which);
          accepted.checked = false;
          update();
        };
        const title = el('label');
        title.append(radio, el('strong', '', label));
        column.append(title, ...preview(record[which]));
        options.append(column);
      }
      option('old', uiText('旧形式の個別ファイル', 'Old individual file'));
      option('packed', uiText('新形式のファイル', 'New grouped file'));
      field.replaceChildren(legend, options);
      if (
        record.local &&
        [record.old, record.packed].every((copy) => JSON.stringify(copy) !== JSON.stringify(record.local))
      ) {
        const local = el('details');
        local.append(
          el('summary', '', uiText('この端末にも異なる版があります', 'This device has another copy')),
          ...preview(record.local),
        );
        field.append(local);
      }
      if (records.length > 1) field.append(navigation);
      update();
      legend.focus();
    }
    panel.append(field, consent, submit);
    show(0);
  };
  return panel;
}
