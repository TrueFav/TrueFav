import { uiText } from '../lib/i18n';
import { updateTags } from '../lib/client';
import { domainTag, isSiteTag } from '../lib/domain-tags';
import { action, dialog, toast } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, type LibraryView } from './library-state';

export function editTags({ render, refresh }: LibraryView, ids: string[], batch = false) {
  const target = library.posts.find((post) => post.id === ids[0]);
  if (!target) return;

  const modal = dialog(
    batch ? uiText('{0}件にタグを付ける', 'Tag {0} selected', ids.length) : uiText('タグを編集', 'Edit tags'),
    batch
      ? uiText(
          '選んだ項目にタグを追加します。今あるタグは残ります。',
          'Keep existing tags and add new ones to the selection.',
        )
      : uiText('小さな目印で、あとから見つけやすく。', 'Use tags to find this again.'),
  );

  // 個別編集では現在のタグを読み込む。一括編集では追加分だけを入力する。
  const site = batch ? '' : domainTag(target.url);
  const isSite = (tag: string) => isSiteTag(tag, site);
  let values = batch ? [] : [...target.tags];

  // 保存元サイトもタグとして保存するが、画面ではマイタグと分けて操作する。
  if (site) {
    const row = el('label', 'edit-source-site');
    const include = el('input');
    include.type = 'checkbox';
    include.checked = values.some(isSite);

    include.addEventListener('change', () => {
      if (!include.checked) values = values.filter((tag) => !isSite(tag));
      else if (values.length < 32) values.push(site);
      else {
        include.checked = false;
        toast(
          uiText('タグを1つ外すと保存元サイトを追加できます。', 'Remove a tag to make room for the source.'),
          true,
        );
      }
    });

    row.append(el('span', 'field-label', uiText('保存元サイト', 'Sources')), include, el('span', '', site));
    modal.body.append(row);
  }

  const chips = el('div', 'edit-tags');
  const input = el('input', 'text-input');
  input.placeholder = uiText('タグ名を入力して Enter', 'Type a tag and press Enter');
  input.setAttribute('aria-label', uiText('追加するタグ名', 'New tag'));
  input.autocomplete = 'off';
  input.maxLength = 80;
  input.setAttribute('list', 'tag-suggestions');

  const candidates = library.groups.tags.map((row) => row.tag);
  const options = el('datalist');
  options.id = 'tag-suggestions';
  for (const tag of candidates) {
    const option = el('option');
    option.value = tag;
    options.append(option);
  }

  const draw = () => {
    chips.replaceChildren();
    for (const value of values) {
      if (isSite(value)) continue;
      chips.append(
        button(
          value,
          'editable-tag',
          () => {
            values = values.filter((tag) => tag !== value);
            draw();
          },
          'close',
        ),
      );
    }
  };

  const add = () => {
    const newTags = input.value
      .split(/[,、\n]/)
      .map((tag) => tag.trim().slice(0, 80))
      .filter(Boolean);

    for (const tag of newTags)
      if (!isSite(tag) && !values.includes(tag) && values.length < 32) values.push(tag);

    input.value = '';
    draw();
  };

  // 日本語入力の変換を確定する Enter では、タグを追加しない。
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      add();
    }
  });

  const inputRow = el('div', 'tag-input-row');
  inputRow.append(input, button(uiText('追加', 'Add'), 'button secondary', add));
  modal.body.append(
    el('p', 'field-label', uiText('マイタグ', 'My tags')),
    chips,
    inputRow,
    options,
    el('p', 'field-hint', uiText('複数のタグはカンマで区切れます。', 'Separate tags with commas.')),
  );

  const suggestions = el('div', 'tag-suggestions');
  for (const tag of candidates.slice(0, 12)) {
    suggestions.append(
      button(tag, 'tag-pill', () => {
        if (!values.includes(tag) && values.length < 32) values.push(tag);
        draw();
      }),
    );
  }
  if (suggestions.childElementCount)
    modal.body.append(el('p', 'field-label', uiText('よく使うタグ', 'Frequent tags')), suggestions);

  modal.footer.append(
    button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close),
    button(
      uiText('保存する', 'Save'),
      'button primary',
      () =>
        void action(async () => {
          // 入力欄に残っているタグも「保存する」で確定する。
          add();

          if (isDemo) {
            const targets = new Set(ids);
            library.posts = library.posts.map((post) =>
              targets.has(post.id)
                ? { ...post, tags: batch ? [...new Set([...post.tags, ...values])] : values }
                : post,
            );
            library.searched = '';
            render();
          } else {
            await updateTags(ids, values, batch ? 'add' : 'replace');
            await refresh();
          }

          modal.close();
          toast(uiText('タグを保存しました', 'Tags saved'));
        }),
      'check',
    ),
  );

  draw();
  input.focus();
}
