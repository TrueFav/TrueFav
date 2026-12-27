import { uiText } from '../lib/i18n';
import { firstTagExamples } from '../lib/first-tags';
import { applyBatchTags, updateTags } from '../lib/client';
import { checkedBatchTags, planTagChanges, tagSelection, type TagChange } from '../lib/batch-tags';
import { domainTag, isSiteTag } from '../lib/domain-tags';
import { normalizeTags } from '../lib/validation';
import { UserError } from '../lib/user-error';
import { action, dialog, toast } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, type LibraryView } from './library-state';

export function editTags(view: LibraryView, ids: string[], batch = false) {
  if (batch) return editBatchTags(view, new Set(ids));
  const { render, refresh } = view;
  const target = library.posts.find((post) => post.id === ids[0]);
  if (!target) return;

  const modal = dialog(
    uiText('タグを編集', 'Edit tags'),
    uiText('小さな目印で、あとから見つけやすく。', 'Use tags to find this again.'),
  );

  const tags = tagField({ site: domainTag(target.url), tags: target.tags });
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
              targets.has(post.id) ? { ...post, tags: values } : post,
            );
            library.searched = '';
            render();
          } else {
            await updateTags(ids, values);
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

function editBatchTags({ render, refresh }: LibraryView, ids: Set<string>) {
  const { targets, counts } = tagSelection(library.posts, ids);
  if (targets.length !== ids.size || !targets.length) {
    toast(uiText('保存先の投稿が見つかりません。', 'Saved post not found.'), true);
    return;
  }
  const modal = dialog(
    uiText('{0}件のタグを編集', 'Edit tags on {0} selected cards', targets.length),
    uiText(
      '保存元サイトは変更しません。AIとの共有用タグを付け外しすると、共有対象も変わります。',
      'Source sites stay unchanged. Editing a sharing tag can change what AI can access.',
    ),
  );
  modal.box.classList.add('batch-tag-dialog');

  const fields = el('fieldset', 'batch-tag-fields');
  const remove = new Set<string>();
  if (counts.length) {
    const choices = el('fieldset', 'batch-tag-choices');
    choices.append(
      el('legend', 'field-label', uiText('外すマイタグ（件数）', 'Tags to remove (card count)')),
    );
    const list = el('div', 'batch-tag-list');
    for (const [tag, count] of counts) {
      const row = el('label');
      const check = el('input');
      check.type = 'checkbox';
      check.addEventListener('change', () => {
        if (check.checked) remove.add(tag);
        else remove.delete(tag);
        preview();
      });
      row.append(check, el('span', '', tag), el('small', '', String(count)));
      list.append(row);
    }
    choices.append(list);
    fields.append(choices);
  }

  const add = tagField({ site: '', tags: [], onChange: preview, batch: true });
  const details = el('details', 'batch-tag-details');
  const summary = el('summary');
  const list = el('ul');
  const more = button(uiText('もっと見る', 'Show more'), 'button secondary small', showMore);
  const status = el('p', 'batch-tag-status');
  status.setAttribute('role', 'status');
  status.id = 'batch-tag-status';
  const cancel = button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close);
  const save = button(uiText('反映する', 'Apply'), 'button primary', () => void action(commit), 'check');
  save.setAttribute('aria-describedby', status.id);

  let pending = new Map<string, TagChange>();
  let rows: Iterator<TagChange>;
  function showMore() {
    for (let i = 0; i < 20; i++) {
      const next = rows.next();
      if (next.done) break;
      const { target, added, removed, tags } = next.value;
      const item = el('li');
      item.append(el('span', '', target.label));
      if (tags.length > 32)
        item.append(
          el('strong', 'batch-tag-limit', uiText('タグ数 {0}/32', 'Tag count {0}/32', tags.length)),
        );
      if (removed.length) item.append(el('span', 'batch-tag-minus', '− ' + removed.join('、')));
      if (added.length) item.append(el('span', 'batch-tag-plus', '+ ' + added.join('、')));
      list.append(item);
    }
    more.hidden = list.childElementCount >= pending.size;
  }
  function showList() {
    list.replaceChildren();
    if (!details.open) return;
    // 上限を超えるカードを先に表示し、どこを直せばよいか分かるようにする。
    rows = [...pending.values()]
      .sort((a, b) => Number(b.tags.length > 32) - Number(a.tags.length > 32))
      .values();
    showMore();
  }
  details.addEventListener('toggle', showList);
  details.append(summary, list, more);
  fields.append(add.element, details);
  modal.body.append(fields);
  modal.footer.append(status, cancel, save);

  // 入力中でまだEnterを押していないタグも計算に入れる。変更のないカードは保存しない。
  function preview() {
    save.disabled = true;
    details.hidden = true;
    pending = new Map();
    status.classList.remove('invalid');
    try {
      const additions = add.pending();
      const { changes, overLimit } = planTagChanges(targets, additions, remove);
      if (changes.size) {
        pending = changes;
        details.hidden = false;
        summary.textContent = uiText('変更内容を確認（{0}件）', 'Review changes ({0} cards)', changes.size);
        showList();
      }
      if (overLimit)
        throw new UserError(
          uiText(
            '{0}件でタグが32個を超えます。追加するタグを減らすか、別のタグを外してください。',
            '{0} cards would exceed 32 tags. Add fewer tags or remove some first.',
            overLimit,
          ),
        );
      save.disabled = !changes.size;
      status.textContent = changes.size
        ? uiText('{0}件中{1}件を変更します', '{1} of {0} cards will change', targets.length, changes.size)
        : additions.length
          ? uiText('追加できるタグはありません。', 'No new tags to add.')
          : uiText('追加・解除するタグを選んでください。', 'Choose tags to add or remove.');
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      status.classList.add('invalid');
      status.textContent = error.message;
    }
  }

  async function commit() {
    if (save.disabled) return;
    const changes = pending;
    save.disabled = cancel.disabled = fields.disabled = true;
    modal.setDismissible(false);
    try {
      if (isDemo) {
        library.posts = library.posts.map((post) => {
          const change = changes.get(post.id);
          return change ? { ...post, tags: checkedBatchTags(post, change) } : post;
        });
        library.searched = '';
        render();
      } else {
        await applyBatchTags(changes);
        await refresh();
      }
    } finally {
      save.disabled = cancel.disabled = fields.disabled = false;
      modal.setDismissible(true);
    }
    modal.close();
    toast(uiText('{0}件のタグを変更しました', 'Updated tags on {0} cards', changes.size));
  }
  preview();
  add.input.focus({ preventScroll: true });
}

// 新規カードでは保存までフォーム内だけで保持する。保存元サイトの付与はURL確定後に行う。
export function tagField(edit?: {
  site: string;
  tags: string[];
  onChange?: () => void;
  idPrefix?: string;
  batch?: boolean;
}) {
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
  input.id = (edit?.idPrefix ?? '') + 'my-tags-input';
  const label = el(
    'label',
    edit ? 'field-label' : '',
    edit?.onChange ? uiText('追加するマイタグ', 'Tags to add') : uiText('マイタグ', 'My tags'),
  );
  label.htmlFor = input.id;
  input.placeholder = uiText('タグ名を入力して Enter', 'Type a tag and press Enter');
  if (edit) input.setAttribute('aria-label', uiText('追加するタグ名', 'New tag'));
  input.autocomplete = 'off';
  input.enterKeyHint = 'enter';
  input.spellcheck = false;

  const candidates = library.groups.tags.map((row) => row.tag);
  const suggestions = el('div', 'tag-suggestions');
  const frequent = el('p', 'field-label');
  const split = () => input.value.split(/[,、，\n]/).map((v) => v.trim().normalize('NFC'));
  const showSuggestions = () => {
    suggestions.replaceChildren();
    const pending = split();
    const query = pending.pop()!.toLocaleLowerCase();
    const example =
      !edit?.batch && !library.loadFailed
        ? firstTagExamples(candidates, values, input.value, isSite)
        : undefined;
    for (const tag of example?.tags ?? candidates) {
      if (isSite(tag) || values.includes(tag) || pending.includes(tag)) continue;
      if (query && !tag.toLocaleLowerCase().includes(query)) continue;
      suggestions.append(button(tag, 'tag-pill', () => add([...pending, tag])));
      if (suggestions.childElementCount >= (edit ? 12 : 6)) break;
    }
    frequent.textContent = example?.label ?? uiText('よく使うタグ', 'Frequent tags');
    frequent.hidden = !suggestions.childElementCount || (!edit && !example);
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
          edit?.onChange?.();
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
  function pending(incoming = split()) {
    if (incoming.some((tag) => tag.length > 80))
      throw new UserError(uiText('タグは1つにつき80文字までです。', 'Use up to 80 characters per tag.'));
    return normalizeTags([...values, ...incoming.filter((tag) => tag && !isSite(tag))]);
  }

  function add(incoming = split()) {
    try {
      values = pending(incoming);
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      toast(error.message, true);
      input.focus();
      return;
    }
    input.value = '';
    draw();
    edit?.onChange?.();
    return [...values];
  }

  input.addEventListener('input', showSuggestions);
  if (edit?.onChange) input.addEventListener('input', edit.onChange);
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
  hint.id = (edit?.idPrefix ?? '') + 'my-tags-hint';
  input.setAttribute('aria-describedby', hint.id);
  element.append(label, chips, inputRow, hint);
  element.append(frequent, suggestions);
  draw();
  return { element, input, read: () => add(), pending };
}
