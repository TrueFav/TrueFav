import { uiText } from '../lib/i18n';
import { updateTags } from '../lib/client';
import { domainTag, isSiteTag } from '../lib/domain-tags';
import { normalizeTags } from '../lib/validation';
import { UserError } from '../lib/user-error';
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

  const tags = tagField(batch ? { site: '', tags: [] } : { site: domainTag(target.url), tags: target.tags });
  modal.body.append(tags.element);
  modal.footer.append(
    button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close),
    button(
      uiText('保存する', 'Save'),
      'button primary',
      () =>
        void action(async () => {
          const values = tags.read();
          if (!values) return;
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
  tags.input.focus();
}

// 新規カードでは保存までフォーム内だけで保持する。保存元サイトの付与はURL確定後に行う。
export function tagField(edit?: { site: string; tags: string[] }) {
  const element = el('div', edit ? 'tag-fields' : 'bookmark-field draft-tags');
  const site = edit?.site ?? '';
  const isSite = (tag: string) => isSiteTag(tag, site);
  let values = [...(edit?.tags ?? [])];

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
    element.append(row);
  }

  const chips = el('div', 'edit-tags');
  chips.setAttribute('aria-live', 'polite');
  const input = el('input', 'text-input');
  input.name = 'tags';
  input.id = 'my-tags-input';
  const label = el('label', edit ? 'field-label' : '', uiText('マイタグ', 'My tags'));
  label.htmlFor = input.id;
  input.placeholder = uiText('タグ名を入力して Enter', 'Type a tag and press Enter');
  if (edit) input.setAttribute('aria-label', uiText('追加するタグ名', 'New tag'));
  input.autocomplete = 'off';
  input.enterKeyHint = 'enter';
  input.spellcheck = false;

  const candidates = library.groups.tags.map((row) => row.tag);
  const suggestions = el('div', 'tag-suggestions');
  const frequent = el('p', 'field-label', uiText('よく使うタグ', 'Frequent tags'));
  const split = () => input.value.split(/[,、，\n]/).map((v) => v.trim().normalize('NFC'));
  const showSuggestions = () => {
    suggestions.replaceChildren();
    const pending = split();
    const query = pending.pop()!.toLocaleLowerCase();
    for (const tag of candidates) {
      if (isSite(tag) || values.includes(tag) || pending.includes(tag)) continue;
      if (query && !tag.toLocaleLowerCase().includes(query)) continue;
      suggestions.append(button(tag, 'tag-pill', () => add([...pending, tag])));
      if (suggestions.childElementCount >= (edit ? 12 : 6)) break;
    }
    frequent.hidden = !suggestions.childElementCount;
  };

  const draw = () => {
    chips.replaceChildren();
    for (const value of values) {
      if (isSite(value)) continue;
      const remove = button(
        value,
        'editable-tag',
        () => {
          values = values.filter((tag) => tag !== value);
          draw();
          input.focus();
        },
        'close',
      );
      remove.setAttribute('aria-label', uiText('タグ「{0}」を外す', 'Remove tag “{0}”', value));
      chips.append(remove);
    }
    showSuggestions();
  };

  // 上限を超えたときは入力を残し、直してから保存できるようにする。
  function add(incoming = split()) {
    try {
      if (incoming.some((tag) => tag.length > 80))
        throw new UserError(uiText('タグは1つにつき80文字までです。', 'Use up to 80 characters per tag.'));
      values = normalizeTags([...values, ...incoming.filter((tag) => tag && !isSite(tag))]);
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      toast(error.message, true);
      input.focus();
      return;
    }
    input.value = '';
    draw();
    return [...values];
  }

  input.addEventListener('input', showSuggestions);
  // 日本語の変換確定では追加しない。タグ欄のEnterではカードを送信しない。
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      add();
    }
  });

  const inputRow = el('div', 'tag-input-row');
  inputRow.append(
    input,
    button(uiText('追加', 'Add'), 'button secondary', () => {
      add();
      input.focus();
    }),
  );
  const hint = el(
    'p',
    'field-hint',
    uiText('複数のタグはカンマで区切れます。', 'Separate tags with commas.'),
  );
  hint.id = 'my-tags-hint';
  input.setAttribute('aria-describedby', hint.id);
  element.append(label, chips, inputRow, hint);
  if (edit) element.append(frequent);
  element.append(suggestions);
  draw();
  return { element, input, read: () => add() };
}
