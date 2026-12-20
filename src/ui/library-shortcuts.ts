import { uiText } from '../lib/i18n';
import {
  createShortcutStore,
  hasSearch,
  libraryShortcutsKey,
  pinnedFirst,
  searchCriteria,
  searchKey,
  searchNameLimit,
  type LibraryShortcuts,
  type SavedSearch,
} from '../lib/library-shortcuts';
import type { Query } from '../lib/types';
import { action, dialog, toast } from './dialogs';
import { button, el, icon, iconButton } from './elements';
import { isDemo, library, query } from './library-state';
import './styles/library-shortcuts.css';

interface Options {
  apply(query: Query): void;
  redraw(): void;
}

const saveLabel = () => uiText('検索条件を保存', 'Save search');
const savedLabel = () => uiText('保存した検索条件', 'Saved searches');
const demoHint = () => uiText('デモでの変更は保存されません。', 'Changes in the demo won’t be saved.');

// 保存名の候補と確認欄には、検索に使う文字と絞り込みだけを表示する。
function description(q: Query) {
  const kind = {
    all: '',
    untagged: '',
    articles: uiText('記事', 'Articles'),
    files: uiText('ファイル', 'Files'),
    image: uiText('画像', 'Images'),
    video: uiText('動画', 'Videos'),
    links: uiText('リンクあり', 'Links'),
    text: uiText('テキスト', 'Text'),
  };
  const sort = {
    'saved-desc': uiText('保存が新しい順', 'Recently saved'),
    'saved-asc': uiText('保存が古い順', 'Oldest saved'),
    'posted-desc': uiText('投稿・公開が新しい順', 'Newest published'),
    'posted-asc': uiText('投稿・公開が古い順', 'Oldest published'),
  };
  return [
    q.text?.trim(),
    q.author?.label,
    q.sourceSite,
    ...(q.tags ?? []).map((tag) => '#' + tag),
    q.workTag && q.workTag.site + ' #' + q.workTag.name,
    q.untagged && uiText('未整理', 'Untagged'),
    kind[q.kind ?? 'all'],
    sort[q.sort ?? 'saved-desc'],
  ].filter((s): s is string => !!s);
}

function pinIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', 'M8 3h8l-1 8 3 3v1H6v-1l3-3zM12 15v6');
  svg.append(path);
  return svg;
}

export function createLibraryShortcuts(options: Options) {
  const store = createShortcutStore(isDemo);
  const section = el('nav', 'saved-searches');
  section.hidden = true;
  section.setAttribute('aria-label', savedLabel());
  const buttons = new Map<HTMLButtonElement, string>();
  const pins = new Map<string, HTMLButtonElement>();
  const save = button(saveLabel(), 'save-search', () => edit(), 'bookmark');
  save.setAttribute('aria-haspopup', 'dialog');
  let state: LibraryShortcuts = { searches: [], pinned: [] };
  let started = false,
    revision = 0;
  let channel: BroadcastChannel | undefined;

  function drawSearches() {
    buttons.clear();
    section.hidden = !state.searches.length;
    const heading = el('div', 'tags-heading');
    heading.append(el('span', 'section-label', savedLabel()), icon('bookmark'));
    section.replaceChildren(heading);
    for (const search of state.searches) {
      const row = el('div', 'shortcut-row');
      const open = button(search.name, 'saved-search', () => {
        options.apply(searchCriteria(search.query));
      });
      open.title = search.name + '\n' + description(search.query).join(' · ');
      buttons.set(open, searchKey(search.query));
      const manage = iconButton(
        uiText('「{0}」の名前を変更・削除', 'Rename or delete “{0}”', search.name),
        'edit',
        () => edit(search),
      );
      manage.classList.add('edit-search');
      manage.setAttribute('aria-haspopup', 'dialog');
      row.append(open, manage);
      section.append(row);
    }
  }

  async function refresh() {
    const version = ++revision;
    const next = await store.load();
    if (version !== revision) return;
    const changed = JSON.stringify(state.pinned) !== JSON.stringify(next.pinned);
    const searchesChanged = JSON.stringify(state.searches) !== JSON.stringify(next.searches);
    state = next;
    if (changed) options.redraw();
    if (searchesChanged) drawSearches();
    update();
  }

  // 一覧を実際に描画するまで端末の保存領域には触れない。通知には検索語もタグも含めない。
  function start() {
    started = true;
    const reload = () => void action(refresh);
    if (!isDemo) {
      try {
        channel = new BroadcastChannel(libraryShortcutsKey);
        channel.onmessage = reload;
      } catch {
        window.addEventListener('focus', reload);
      }
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) reload();
      });
    }
    reload();
  }

  function update() {
    if (!started) start();
    const criteria = searchCriteria(query);
    save.disabled = library.loadFailed || !hasSearch(criteria);
    save.title = save.disabled
      ? uiText('検索語を入力するか、絞り込みを選びます。', 'Enter a search term or select a filter.')
      : saveLabel();
    const key = searchKey(criteria);
    for (const [btn, value] of buttons) {
      if (value === key) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    }
  }

  async function change(edit: Parameters<typeof store.change>[0]) {
    await store.change(edit);
    channel?.postMessage('changed');
    await refresh();
  }

  function edit(existing?: SavedSearch) {
    const criteria = existing?.query ?? searchCriteria(query);
    const fields = description(criteria);
    const modal = dialog(
      existing ? uiText('保存した検索条件を編集', 'Edit saved search') : saveLabel(),
      isDemo
        ? demoHint()
        : uiText(
            '検索条件とピン留めは、選んだ場合だけバックアップや引き継ぎに含めます。同期やAI共有には含めません。ファイルの検索情報を使う許可は保存しません。',
            'Include searches and pins in backups or transfers by choice. They are excluded from sync and AI sharing. Permission to use file search data is not saved.',
          ),
    );
    modal.box.classList.add('saved-search-dialog');
    const form = el('form');
    form.id = 'saved-search-form';
    const label = el('label', 'field-label', uiText('検索条件の名前', 'Search name'));
    const input = el('input', 'text-input');
    input.id = label.htmlFor = 'saved-search-name';
    input.autocomplete = 'off';
    input.maxLength = searchNameLimit;
    input.value = existing?.name ?? (fields[0].length <= searchNameLimit ? fields[0] : '');
    const details = el('p', 'field-hint', fields.join(' · '));
    details.id = 'saved-search-criteria';
    input.setAttribute('aria-describedby', details.id);
    form.append(label, input, details);
    modal.body.append(form);

    const submit = button(uiText('保存する', 'Save'), 'button primary');
    submit.type = 'submit';
    submit.setAttribute('form', form.id);
    const validate = () => {
      submit.disabled = !input.value.trim();
    };
    input.oninput = validate;
    validate();
    const commit = (op: Parameters<typeof store.change>[0]) => {
      if (form.inert) return;
      form.inert = modal.footer.inert = true;
      modal.setDismissible(false);
      void action(async () => {
        try {
          await change(op);
        } finally {
          form.inert = modal.footer.inert = false;
          modal.setDismissible(true);
        }
        modal.close();
        toast(
          op.type === 'delete'
            ? uiText('検索条件を削除しました', 'Search deleted')
            : uiText('検索条件を保存しました', 'Search saved'),
        );
      });
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      const name = input.value;
      commit(existing ? { type: 'rename', search: existing, name } : { type: 'save', name, query: criteria });
    };
    if (existing)
      modal.footer.append(
        button(uiText('検索条件を削除', 'Delete search'), 'button danger-quiet delete-search', () => {
          if (
            window.confirm(
              uiText(
                '保存した検索条件「{0}」を削除しますか？ カードは残ります。',
                'Delete the saved search “{0}”? Your cards will stay in the library.',
                existing.name,
              ),
            )
          )
            commit({ type: 'delete', search: existing });
        }),
      );
    modal.footer.append(button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close), submit);
    input.focus();
    input.select();
  }

  function order(tags: { tag: string; count: number }[]) {
    pins.clear();
    return pinnedFirst(tags, state.pinned);
  }

  function tagRow(btn: HTMLButtonElement, tag: string) {
    const row = el('div', 'shortcut-row');
    const pinned = state.pinned.includes(tag);
    const pin = el('button', 'pin-tag');
    pin.type = 'button';
    pin.title = pinned
      ? uiText('「{0}」のピン留めを解除', 'Unpin “{0}”', tag)
      : uiText('「{0}」をピン留め', 'Pin “{0}”', tag);
    pin.setAttribute('aria-label', pin.title);
    pin.setAttribute('aria-pressed', String(pinned));
    pin.append(pinIcon());
    pin.onclick = () =>
      void action(async () => {
        pin.disabled = true;
        try {
          await change({ type: 'pin', tag, pinned: !pinned });
          // 長い一覧の末尾から先頭へ動いたボタンを、キーボードでも見失わないようにする。
          pins.get(tag)?.focus();
          toast(
            pinned
              ? uiText('ピン留めを解除しました', 'Tag unpinned')
              : isDemo
                ? demoHint()
                : uiText('この一覧だけにピン留めしました', 'Tag pinned in this library only'),
          );
        } finally {
          pin.disabled = false;
        }
      });
    pins.set(tag, pin);
    btn.title = tag;
    row.append(btn, pin);
    return row;
  }

  return { section, save, update, order, tagRow };
}
