import { bindSearch } from './search-box';
import { storeId } from '../lib/launcher-protocol';
import { developmentId } from '../lib/edition';
import { currentLanguage, uiText } from '../lib/i18n';
import { button, el, icon } from './elements';
import type { NewTabHome } from '../lib/new-tab-layout';
import { homeTile } from './new-tab-home';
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
const settingsLabel = uiText('ホームの設定', 'Home settings');
const settings = button(
  settingsLabel,
  'home-settings',
  () => void openHome('truefav.new-tab.settings'),
  'settings',
);
settings.hidden = true;
settings.title = settingsLabel;
settings.setAttribute('aria-label', settingsLabel);
const header = el('header');
// アドレスバーから Tab で入ったとき、版の選択や一覧ボタンより先に検索できるようにする。
header.append(brand, form, editions, open, settings);
const grid = el('section');
const more = button(uiText('もっと見る', 'Show more'), 'more');
more.hidden = true;
const menu = el('div', 'quick-menu');
const help = el('div', 'search-keys');
help.id = 'search-keys';
const pinsBlock = el('div', 'home-pins');
pinsBlock.append(status, grid, more);
const dashboard = el('div', 'home-layout');
const notice = el('div');
notice.setAttribute('role', 'alert');
root.append(header, help, menu, notice, dashboard);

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
// すぐに新しいタブへ戻ると、表示が切り替わっても本体にはまだ非アクティブに見える。
// 応答がない場合だけ、設定と未入力の候補を再照会する。入力文字や操作は再送しない。
async function readVisible(id: string, kind: 'mode' | 'recent' | 'home') {
  const message =
    kind === 'mode'
      ? 'truefav.new-tab.mode'
      : kind === 'home'
        ? 'truefav.new-tab.home'
        : { type: 'truefav.new-tab.suggest', text: '', recent: true, includeTabs: true };
  const n = sequence;
  let result = await send(id, message);
  for (const delay of [60, 180]) {
    if (result != null || document.hidden) break;
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (n !== sequence || document.hidden || editions.value !== id) return null;
    if (kind === 'recent' && input.value) return null;
    result = await send(id, message);
  }
  return result;
}
const box = bindSearch(input, menu, {
  recent: async () => {
    const id = editions.value;
    if (!targets.includes(id)) return [];
    const data = await readVisible(id, 'recent');
    return editions.value === id && Array.isArray(data) ? data : [];
  },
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
    const id = editions.value;
    if (!targets.includes(id)) return false;
    // 以前の本体は選択の記録に未対応でも、リンクはこれまでどおり開ける。
    await send(id, { type: 'truefav.new-tab.chosen', url });
    if (editions.value !== id) return false;
    location.assign(url);
    return true;
  },
});
async function launch(text: string) {
  if (!targets.includes(editions.value)) return;
  const ok = await send(editions.value, { type: 'truefav.new-tab.open', text });
  if (!ok) notice.textContent = uiText('一覧を開けませんでした。', 'Couldn’t open the library.');
}

async function openHome(message: unknown) {
  const n = sequence;
  const id = editions.value;
  if (!targets.includes(id) || document.hidden) return;
  const ok = await send(id, message);
  if (!ok && sequence === n)
    notice.textContent = uiText('一覧を開けませんでした。', 'Couldn’t open the library.');
}

function displayHome(data: NewTabHome | null, n: number) {
  if (n !== sequence) return;
  settings.hidden = !Array.isArray(data?.blocks);
  if (!data || settings.hidden) return;
  if (data.searchOnly) {
    dashboard.replaceChildren();
    return;
  }
  const tiles: HTMLElement[] = [];
  for (const row of data.blocks) {
    if (row?.section === 'pins') {
      tiles.push(pinsBlock);
    } else if (row) {
      const tile = homeTile(row, (section) => {
        if (n === sequence) void openHome({ type: 'truefav.new-tab.today', section });
      });
      if (tile) tiles.push(tile);
    }
  }
  dashboard.replaceChildren(...tiles);
}

function clearHome() {
  notice.textContent = '';
  status.textContent = '';
  grid.replaceChildren();
  more.hidden = true;
  pinsBlock.classList.remove('inactive');
  dashboard.replaceChildren(pinsBlock);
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
async function readPins(id: string, start = 0) {
  // 旧版の本体は従来のリンク一覧だけを返す。
  const cards = await send(id, { type: 'truefav.new-tab.cards', start });
  return cards ?? (!start ? send(id, 'truefav.new-tab.pins') : null);
}
async function load() {
  const n = ++sequence;
  clearHome();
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
    settings.hidden = true;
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
  const pins = readPins(editions.value);
  void readVisible(editions.value, 'home').then((data) => displayHome(data, n));
  const mode = await readVisible(editions.value, 'mode');
  if (n !== sequence) return;
  showMode(mode?.web === true, mode?.suggestions === true);
  open.disabled = search.disabled = input.disabled = false;
  if (initialFocus) {
    initialFocus = false;
    // Chromeのアドレスバーには干渉せず、ページに移ったときの入力先だけを初回に指定する。
    if (!document.hidden && document.activeElement === document.body) input.focus({ preventScroll: true });
  }
  renderPins(await pins, n);
}

function renderPins(data: Awaited<ReturnType<typeof readPins>>, n: number, start = 0) {
  if (n !== sequence) return;
  if (!data || !Array.isArray(data.links)) {
    status.textContent = uiText('リンクを読み込めませんでした。', 'Couldn’t load links.');
    return;
  }
  pinsBlock.classList.toggle('inactive', !data.enabled);
  status.textContent = !data.enabled
    ? uiText(
        'ピン留めを表示するには、TrueFavの詳細設定の「サイドバー」で新しいタブへの表示をオンにします。',
        'To see pins, enable new tab display under Sidebar in TrueFav’s advanced settings.',
      )
    : data.legacy
      ? uiText(
          '以前の固定リンクだけを表示しています。メモも表示するにはTrueFavの詳細設定の「サイドバー」で許可してください。',
          'Only previously pinned links are shown. To include notes, allow them under Sidebar in TrueFav’s advanced settings.',
        )
      : data.links.length || grid.childElementCount
        ? uiText('ピン留め', 'Pinned cards')
        : uiText(
            'メインの一覧やサイドバーでリンクやメモをピン留めすると、ここに表示されます。',
            'Pin links or notes in your main library or sidebar to see them here.',
          );
  const first = grid.childElementCount;
  for (const link of data.links.slice(0, 50)) {
    if (typeof link?.note === 'string' && /^[0-9a-f]{64}$/.test(link.note)) {
      const note = el('button', 'pinned-note');
      note.type = 'button';
      note.append(icon('memo'), el('small', '', uiText('メモ', 'My note')));
      // 新しいタブには無題のメモの本文も渡さない。種類名とアイコンだけで開ける。
      if (link.title) {
        const title = el('strong', '', link.title);
        title.dir = 'auto';
        note.append(title);
      }
      note.onclick = async () => {
        if (n !== sequence || !targets.includes(editions.value)) return;
        note.disabled = true;
        const ok = await send(editions.value, { type: 'truefav.new-tab.note', note: link.note });
        note.disabled = false;
        if (!ok && n === sequence)
          status.textContent = uiText('一覧を開けませんでした。', 'Couldn’t open the library.');
      };
      grid.append(note);
      continue;
    }
    const url = URL.canParse(link?.url) ? new URL(link.url) : undefined;
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
    const a = el('a');
    a.href = url.href;
    a.rel = 'noreferrer noopener';
    a.title = url.href;
    const title = el('strong', '', link.title || url.hostname);
    title.dir = 'auto';
    a.append(icon('bookmark'), el('small', '', url.hostname), title);
    if (/(^|\.)(deleted|truefav)\.invalid\.?$/i.test(url.hostname)) continue;
    grid.append(a);
  }
  if (first) (grid.children[first] as HTMLElement)?.focus();
  const next = data.next;
  more.hidden = !(Number.isSafeInteger(next) && next > start);
  more.onclick = async () => {
    if (n !== sequence || more.hidden || !targets.includes(editions.value)) return;
    more.hidden = true;
    renderPins(await readPins(editions.value, next), n, next);
  };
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
    clearHome();
  } else void load();
});
void load();
