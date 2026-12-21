import { uiText } from '../lib/i18n';
import {
  missingTabLabel,
  openTabLabel,
  type OpenTabLink,
  searchIntent,
  type SearchAction,
  type SearchLink,
} from '../lib/quick-search';
import { el, icon } from './elements';
import './styles/search-box.css';

interface SearchOptions {
  suggest: (text: string) => Promise<SearchLink[]>;
  run: (text: string, action: SearchAction) => Promise<boolean>;
  switchTab: (target: OpenTabLink) => Promise<boolean>;
  open: (url: string) => Promise<boolean>;
  close?: () => void;
}

export function bindSearch(input: HTMLInputElement, menu: HTMLElement, options: SearchOptions) {
  let web = false,
    suggest = false,
    composing = false,
    busy = false;
  let pending = false,
    revision = 0,
    selected = -1,
    queued = 0;
  let timer: number | undefined;
  let rows: HTMLButtonElement[] = [];
  let value = '';
  const error = el('div', 'quick-error');
  error.setAttribute('role', 'alert');
  const list = el('div', 'quick-options');
  list.id = 'quick-options';
  list.setAttribute('role', 'listbox');
  menu.append(list, error);
  input.classList.add('quick-input');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-autocomplete', 'list');
  input.spellcheck = false;
  input.autocomplete = 'off';
  function clear() {
    revision++;
    clearTimeout(timer);
    value = '';
    pending = false;
    queued = 0;
    selected = -1;
    rows = [];
    list.replaceChildren();
    error.textContent = '';
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', 'false');
    menu.hidden = true;
  }
  function highlight(index: number) {
    selected = index;
    rows.forEach((row, i) => row.setAttribute('aria-selected', String(i === index)));
    const active = rows[index];
    const primary = list.querySelector<HTMLButtonElement>('.quick-primary');
    if (primary) primary.setAttribute('aria-selected', String(!active && !primary.disabled));
    if (active) {
      input.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }
  async function execute(task: () => Promise<boolean>, switching = false) {
    if (busy || composing || !value || value !== input.value.trim()) return;
    busy = true;
    const current = revision;
    try {
      if (await task()) {
        options.close?.();
        return;
      }
    } catch {
      /* 接続が途切れた場合も検索先を切り替えない。 */
    } finally {
      busy = false;
    }
    if (current === revision)
      error.textContent = switching
        ? missingTabLabel()
        : uiText('検索またはページを開けませんでした。', 'Couldn’t complete the search.');
  }
  function add(link: SearchLink) {
    if (typeof link?.url !== 'string' || !URL.canParse(link.url)) return;
    const url = new URL(link.url);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return;
    const row = el('button', 'quick-result');
    row.type = 'button';
    row.id = 'quick-row-' + rows.length;
    row.tabIndex = -1;
    row.title = url.href;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', 'false');
    const title = el('strong', '', link.title || url.hostname);
    title.dir = 'auto';
    const { tabId } = link;
    if (tabId != null) {
      if (!Number.isInteger(tabId) || tabId < 0) return;
      row.classList.add('quick-tab');
      row.append(icon('external'), title, el('small', '', url.hostname), el('span', '', openTabLabel()));
      row.onclick = () =>
        void execute(() => options.switchTab({ tabId, url: link.url, title: link.title }), true);
    } else {
      row.append(icon('bookmark'), title, el('small', '', url.hostname));
      row.onclick = () => void execute(() => options.open(url.href));
    }
    rows.push(row);
    list.append(row);
  }
  function update() {
    clear();
    value = input.value.trim();
    if (!value || composing) return;
    const n = revision;
    const text = value;
    const intent = web ? searchIntent(text).kind : 'lookup';
    const action = el('button', 'quick-primary');
    action.type = 'button';
    action.tabIndex = -1;
    action.dataset.intent = intent;
    action.setAttribute('role', 'option');
    action.disabled = intent === 'invalid' || intent === 'empty';
    action.setAttribute('aria-selected', String(!action.disabled));
    const label =
      intent === 'url'
        ? uiText('URLを開く', 'Open URL')
        : intent === 'web'
          ? uiText('Webで検索', 'Search the web')
          : action.disabled
            ? uiText('このURLは開けません', 'Cannot open this URL')
            : uiText('TrueFavの一覧で検索', 'Search in TrueFav');
    action.append(
      icon(intent === 'url' ? 'link' : 'search'),
      el('strong', '', label),
      el('kbd', '', 'Enter'),
    );
    action.onclick = () => {
      if (intent !== 'invalid' && intent !== 'empty') void execute(() => options.run(text, intent));
    };
    list.append(action);
    menu.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (!suggest) return;
    pending = true;
    timer = window.setTimeout(async () => {
      const links = await options.suggest(text).catch(() => []);
      if (n !== revision) return;
      pending = false;
      if (Array.isArray(links)) links.slice(0, 6).forEach(add);
      if (queued && rows.length) {
        highlight(queued > 0 ? 0 : rows.length - 1);
      }
      queued = 0;
    }, 75);
  }
  function submit(library = false) {
    if (composing || !input.value.trim()) return;
    if (!value || value !== input.value.trim()) update();
    if (library) void execute(() => options.run(value, 'lookup'));
    else if (rows[selected]) rows[selected].click();
    else if (!queued) list.querySelector<HTMLButtonElement>('.quick-primary')?.click();
  }
  input.addEventListener('compositionstart', () => {
    composing = true;
    clear();
  });
  input.addEventListener('compositionend', () => {
    composing = false;
    update();
  });
  input.oninput = update;
  input.onkeydown = (event) => {
    if (composing || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (options.close) options.close();
      else {
        input.value = '';
        clear();
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) submit(event.shiftKey);
    } else if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      // 候補が見えている間だけ使う。前後の端では通常の Tab 移動に戻す。
      if (!rows.length) return;
      const next = selected + (event.shiftKey ? -1 : 1);
      if (next < -1 || next >= rows.length) {
        if (selected !== -1) highlight(-1);
        return;
      }
      event.preventDefault();
      highlight(next);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      if (pending) queued = delta;
      else if (rows.length) {
        const next = selected + delta;
        highlight(next === rows.length ? -1 : next < -1 ? rows.length - 1 : next);
      }
    }
  };
  function setMode(allowWeb: boolean, allowSuggestions: boolean) {
    // 入力済みの非公開クエリは、別画面での許可後も勝手に転送・候補提供しない。
    if (input.value && ((!web && allowWeb) || (!suggest && allowSuggestions))) input.value = '';
    const changed = web !== allowWeb || suggest !== allowSuggestions;
    web = allowWeb;
    suggest = allowSuggestions;
    input.placeholder = web
      ? uiText('保存したリンク・Web検索・URL', 'Search saved links or the web, or enter a URL')
      : uiText('保存したカードを検索', 'Search saved cards');
    input.setAttribute('aria-label', input.placeholder);
    if (changed || !value) update();
  }
  setMode(false, false);
  return { setMode, clear, submit };
}
