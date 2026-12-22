import { bindSearch } from './search-box';
import { storeId } from '../lib/launcher-protocol';
import { developmentId } from '../lib/edition';
import { currentLanguage, uiText } from '../lib/i18n';
import { button, el, icon } from './elements';
import './styles/new-tab.css';

document.documentElement.lang = currentLanguage();
const root = document.querySelector('main')!;
const brand = el('h1');
brand.append(icon('heart'), 'TrueFav');
const editions = el('select');
editions.setAttribute('aria-label', uiText('使用する拡張版', 'Extension to use'));
editions.hidden = true;
const form = el('form');
const input = el('input');
input.type = 'search';
input.maxLength = 512;
input.autocomplete = 'off';
input.setAttribute('aria-describedby', 'search-keys');
input.setAttribute('aria-keyshortcuts', 'Shift+Enter');
input.placeholder = uiText('保存したカードを検索', 'Search saved cards');
input.setAttribute('aria-label', input.placeholder);
const search = button(uiText('検索', 'Search'), 'search', undefined, 'arrow');
search.type = 'submit';
form.append(icon('search'), input, search);
const status = el('p');
status.setAttribute('role', 'status');
const open = button(uiText('一覧を開く', 'Open library'), 'open', () => void launch(''), 'grid');
const header = el('header');
// アドレスバーから Tab で入ったとき、版の選択や一覧ボタンより先に検索できるようにする。
header.append(brand, form, editions, open);
const grid = el('section');
const menu = el('div', 'quick-menu');
const help = el('div', 'search-keys');
help.id = 'search-keys';
root.append(header, help, menu, status, grid);

function showMode(web: boolean, suggestions: boolean) {
  box.setMode(web, suggestions);
  const local = el('span');
  local.append(el('kbd', '', web ? 'Shift+Enter' : 'Enter'), uiText('TrueFav内を検索', 'Search in TrueFav'));
  help.replaceChildren(local);
  if (web) {
    const primary = el('span', 'web-key');
    primary.append(el('kbd', '', 'Enter'), uiText('Web検索・URLを開く', 'Search the web or open a URL'));
    help.prepend(primary);
  }
}
input.disabled = search.disabled = open.disabled = true;
const preference = 'truefav:chosen-extension';
const targets = [storeId, developmentId];
let sequence = 0;
let initialFocus = true;
function send(id: string, message: unknown) {
  return chrome.runtime.sendMessage(id, message).catch(() => null);
}
const box = bindSearch(input, menu, {
  suggest: async (text) => {
    const id = editions.value;
    if (!targets.includes(id)) return [];
    const data = await send(id, { type: 'truefav.new-tab.suggest', text, includeTabs: true });
    return editions.value === id && Array.isArray(data) ? data : [];
  },
  run: async (text, action) => {
    if (!targets.includes(editions.value)) return false;
    const result = await send(
      editions.value,
      action === 'lookup'
        ? { type: 'truefav.new-tab.open', text }
        : { type: 'truefav.new-tab.run', text, action },
    );
    return result === true;
  },
  switchTab: async ({ tabId, url }) =>
    targets.includes(editions.value) &&
    (await send(editions.value, { type: 'truefav.new-tab.switch', tabId, url })) === true,
  open: async (url) => {
    location.assign(url);
    return true;
  },
});
async function launch(text: string) {
  if (!targets.includes(editions.value)) return;
  const ok = await send(editions.value, { type: 'truefav.new-tab.open', text });
  if (!ok) status.textContent = uiText('一覧を開けませんでした。', 'Couldn’t open the library.');
}
form.onsubmit = (event) => {
  event.preventDefault();
  if (input.value.trim()) box.submit();
  else void launch('');
};
editions.onchange = () => {
  input.value = '';
  box.clear();
  showMode(false, false);
  localStorage.setItem(preference, editions.value);
  void load();
};
async function load() {
  const n = ++sequence;
  grid.replaceChildren();
  const previous = editions.value;
  const available = await Promise.all(targets.map((id) => send(id, 'truefav.new-tab.ready')));
  if (n !== sequence) return;
  const connected = targets.filter((_, i) => available[i] === true);
  editions.replaceChildren(
    ...connected.map(
      (id) =>
        new Option(
          id === storeId ? uiText('Chrome ストア版', 'Chrome Store') : uiText('Chrome 開発版', 'Chrome Dev'),
          id,
        ),
    ),
  );
  editions.hidden = connected.length < 2;
  const chosen = localStorage.getItem(preference);
  if (chosen && connected.includes(chosen)) editions.value = chosen;
  if (previous && previous !== editions.value) {
    input.value = '';
    box.clear();
    showMode(false, false);
  }
  if (!connected.length) {
    help.replaceChildren();
    open.disabled = search.disabled = input.disabled = true;
    initialFocus = false;
    status.textContent = uiText(
      '対応するTrueFav本体を有効にして、このタブを開き直してください。',
      'Enable a compatible TrueFav extension and reopen this tab.',
    );
    return;
  }
  // 固定リンクの読み込みを待たず、検索先の設定が確定した時点で入力を受け付ける。
  const pins = send(editions.value, 'truefav.new-tab.pins');
  const mode = await send(editions.value, 'truefav.new-tab.mode');
  if (n !== sequence) return;
  showMode(mode?.web === true, mode?.suggestions === true);
  open.disabled = search.disabled = input.disabled = false;
  if (initialFocus) {
    initialFocus = false;
    // Chromeのアドレスバーには干渉せず、ページに移ったときの入力先だけを初回に指定する。
    if (!document.hidden && document.activeElement === document.body) input.focus({ preventScroll: true });
  }
  const data = await pins;
  if (n !== sequence) return;
  if (!data || !Array.isArray(data.links)) {
    status.textContent = uiText('リンクを読み込めませんでした。', 'Couldn’t load links.');
    return;
  }
  status.textContent = !data.enabled
    ? uiText(
        '固定リンクを表示するには、TrueFavの設定で「新しいタブに固定リンクを表示」をオンにします。',
        'To see pinned links, enable “Show pinned links on new tabs” in TrueFav settings.',
      )
    : data.links.length
      ? uiText('固定したリンク', 'Pinned links')
      : uiText(
          'サイドバーでリンクを固定すると、ここに表示されます。',
          'Pin links in the side panel to see them here.',
        );
  for (const link of data.links.slice(0, 50)) {
    const url = URL.canParse(link?.url) ? new URL(link.url) : undefined;
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
    const a = el('a');
    a.href = url.href;
    a.rel = 'noreferrer noopener';
    a.title = url.href;
    const title = el('strong', '', link.title || url.hostname);
    title.dir = 'auto';
    a.append(icon('bookmark'), el('small', '', url.hostname), title);
    grid.append(a);
  }
}
chrome.runtime.onMessageExternal.addListener((message, sender) => {
  if (message === 'truefav.new-tab.refresh' && sender.id === editions.value && !document.hidden) {
    box.clear();
    void load();
  }
});
window.addEventListener('focus', () => {
  if (!document.hidden) void load();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    sequence++;
    box.clear();
    grid.replaceChildren();
  } else void load();
});
void load();
