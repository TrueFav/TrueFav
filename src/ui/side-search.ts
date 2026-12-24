import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import {
  missingTabLabel,
  openTabLabel,
  openTabsEnabled,
  openTabsKey,
  requestOpenTabs,
  requestSearch,
  searchIntent,
  switchOpenTab,
  webSearchEnabled,
  webSearchKey,
  type OpenTabLink,
} from '../lib/quick-search';
import { button, el } from './elements';

export function createSideSearch(
  input: HTMLInputElement,
  list: HTMLElement,
  more: HTMLButtonElement,
  refreshLinks: (reset?: boolean) => string | undefined,
) {
  const api = webext();
  const label = input.getAttribute('aria-label')!;
  const placeholder = input.placeholder;
  const hint = uiText('Shift+Enter で一覧を検索', 'Shift+Enter to search your library');
  input.title = hint;
  input.spellcheck = false;
  input.autocapitalize = 'off';
  input.setAttribute('aria-keyshortcuts', 'Shift+Enter');
  input.setAttribute('aria-description', hint);
  const action = button('', 'panel-search-action');
  action.hidden = true;
  const key = el('kbd', '', 'Enter');
  key.setAttribute('aria-hidden', 'true');
  action.append(key);
  const caption = action.querySelector('span')!;
  const error = el('p', 'panel-search-error');
  error.setAttribute('role', 'status');
  let web = false;
  let composing = false;
  let revision = 0;
  let timer = 0;
  let prepared = '';
  const tabs = new Map<string, OpenTabLink>();
  let tabRevision = 0;
  let tabTimer = 0;
  const choice = '.panel-item, button.panel-tab';

  // 入力中は端末内の照合と表示だけを行う。検索先への送信は下の確定操作に限定する。
  function preview() {
    error.textContent = '';
    prepared = input.value;
    const kind = web && !composing ? searchIntent(prepared).kind : 'empty';
    action.hidden = kind === 'empty';
    action.dataset.intent = kind;
    action.disabled = kind === 'invalid';
    key.hidden = action.disabled;
    if (action.hidden) return;
    caption.textContent =
      kind === 'url'
        ? uiText('URLを開く', 'Open URL')
        : kind === 'web'
          ? uiText('Webで検索', 'Search the web')
          : uiText('開けないURL', 'Cannot open this URL');
  }

  async function updateMode() {
    const current = ++revision;
    const enabled = await webSearchEnabled(api).catch(() => false);
    if (current !== revision || enabled === web) return;
    web = enabled;
    input.setAttribute(
      'aria-label',
      web
        ? uiText(
            '保存したリンクやWebを検索、またはURLを入力',
            'Search saved links or the web, or enter a URL',
          )
        : label,
    );
    input.placeholder = web ? uiText('検索 / URL', 'Search / URL') : placeholder;
    // 入力後に別画面で有効になっても、そのまま Enter で既存の検索語を外部に送らない。
    if (!web || !input.value) preview();
  }
  function resetTabs() {
    clearTimeout(tabTimer);
    tabRevision++;
    tabs.clear();
  }
  async function fetchTabs(text: string, current: number) {
    if (!(await openTabsEnabled(api)) || current !== tabRevision) return;
    const matches = await requestOpenTabs(text);
    // 設定を解除した後や、同じ検索語を入力し直した後に古い候補を戻さない。
    if (current !== tabRevision || text !== input.value.trim() || composing) return;
    for (const tab of matches) {
      if (!tabs.has(tab.url)) tabs.set(tab.url, tab);
      if (tabs.size === 3) break;
    }
    if (tabs.size) refreshLinks(false);
  }
  function updateTabs(reset = false) {
    const visible = tabs.size > 0;
    resetTabs();
    if (visible) refreshLinks(reset);
    const text = input.value.trim();
    if (!text || composing) return;
    tabTimer = window.setTimeout(fetchTabs, 100, text, tabRevision);
  }
  async function selectTab(tab: OpenTabLink) {
    if (tabs.get(tab.url) !== tab) return;
    error.textContent = '';
    if (await switchOpenTab(tab)) return;
    if (tabs.get(tab.url) !== tab) return;
    // 閉じたタブの代わりに新しいページや Web 検索を開かない。
    tabs.delete(tab.url);
    if ((document.activeElement as HTMLElement)?.dataset.url === tab.url) input.focus();
    refreshLinks(false);
    error.textContent = missingTabLabel();
  }
  function tabButton(tab: OpenTabLink) {
    const item = el('button', 'panel-tab');
    item.type = 'button';
    item.dataset.url = tab.url;
    item.title = tab.title + ' · ' + tab.url;
    const title = el('strong', '', tab.title || tab.url);
    title.dir = 'auto';
    item.append(title, el('small', '', openTabLabel()));
    item.onclick = (event) => {
      if (event.isTrusted) void selectTab(tab);
    };
    return item;
  }
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[webSearchKey]) void updateMode();
    if (changes[openTabsKey]) updateTabs();
  });
  function permissionChanged({ permissions }: chrome.permissions.Permissions) {
    if (permissions?.includes('search')) void updateMode();
    if (permissions?.includes('tabs')) updateTabs();
  }
  api.permissions.onAdded.addListener(permissionChanged);
  api.permissions.onRemoved.addListener(permissionChanged);
  void updateMode();

  async function submit(lookup: boolean) {
    const text = input.value;
    const kind = lookup ? 'lookup' : action.dataset.intent;
    if (!text.trim() || composing) return;
    if (!lookup && (!web || action.hidden || text !== prepared)) return;
    if (kind !== 'lookup' && kind !== 'web' && kind !== 'url') return;
    const ok = await requestSearch(text, kind).catch(() => false);
    if (!ok && input.value === text)
      error.textContent = uiText(
        '検索またはページの表示ができませんでした。',
        'Couldn’t complete the search.',
      );
  }
  action.onclick = (event) => {
    if (event.isTrusted) void submit(false);
  };
  input.addEventListener('compositionstart', () => {
    composing = true;
    preview();
    updateTabs();
  });
  input.addEventListener('compositionend', () => {
    composing = false;
    preview();
    updateTabs();
  });
  input.oninput = () => {
    preview();
    clearTimeout(timer);
    if (!tabs.size) timer = window.setTimeout(refreshLinks, 100);
    updateTabs(true);
  };

  function clear() {
    clearTimeout(timer);
    resetTabs();
    input.value = '';
    preview();
  }
  function escape() {
    const selected = document.activeElement;
    if (selected === action || selected === more || selected?.matches(choice)) {
      input.focus();
      return true;
    }
    if (!input.value) return false;
    clear();
    refreshLinks();
    input.focus();
    return true;
  }

  function navigate(event: KeyboardEvent) {
    const target = event.target;
    if (!event.isTrusted || composing || event.isComposing || event.keyCode === 229) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (!(target instanceof HTMLElement)) return;
    // Tab で候補間を移動中も、左右キーで同じ行のタグ編集・固定へ移れる。
    if (
      (event.key === 'ArrowRight' || event.key === 'ArrowLeft') &&
      !event.shiftKey &&
      target.closest('.panel-row') &&
      input.value.trim()
    ) {
      const next = event.key === 'ArrowRight' ? target.nextElementSibling : target.previousElementSibling;
      if (next instanceof HTMLElement) {
        event.preventDefault();
        next.focus();
      }
      return;
    }
    if (target !== input && target !== action && !target.matches(choice)) return;
    if (event.key === 'Enter') {
      if (event.shiftKey && input.value.trim()) {
        event.preventDefault();
        if (!event.repeat) void submit(true);
      } else if (target === input) {
        event.preventDefault();
        if (event.repeat) return;
        if (!action.hidden) return void submit(false);
        clearTimeout(timer);
        const firstSaved = refreshLinks();
        const tab = firstSaved && tabs.get(firstSaved);
        if (tab) void selectTab(tab);
        else list.querySelector<HTMLElement>('.panel-item')?.click();
      }
      return;
    }
    const tab = event.key === 'Tab';
    if (tab) {
      if (!input.value.trim() || target === action || (target === input && event.shiftKey)) return;
    } else if (event.shiftKey || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    const down = tab ? !event.shiftKey : event.key === 'ArrowDown';
    if (target.matches(choice)) {
      const links = Array.from(list.querySelectorAll<HTMLElement>(choice));
      const index = links.indexOf(target);
      if (tab && down && !links[index + 1]) return;
      event.preventDefault();
      if (down) (links[index + 1] || (!more.hidden && more) || target).focus();
      else (links[index - 1] || input).focus();
    } else {
      clearTimeout(timer);
      refreshLinks();
      const next = Array.from(list.querySelectorAll<HTMLElement>(choice)).at(down ? 0 : -1);
      if (tab && !next) return;
      event.preventDefault();
      next?.focus();
    }
  }
  input.onkeydown = action.onkeydown = list.onkeydown = navigate;
  return { action, error, escape, clear, tabs, tabButton };
}
