import { currentLanguage, uiText } from '../lib/i18n';
import {
  openTabsKey,
  searchFilterKey,
  switchOpenTab,
  requestSearch,
  webSearchEnabled,
  webSearchKey,
} from '../lib/quick-search';
import { profilePicker, closedLibrary } from './profile-picker';
import { bindSearch } from './search-box';
import { rankingKey } from '../lib/search-ranking';
import { el, button, icon } from './elements';
import './styles/quick-search.css';

document.documentElement.lang = currentLanguage();
const port = (window as Window & { truefavSidebarPort?: MessagePort }).truefavSidebarPort;
const panel = document.querySelector<HTMLElement>('#panel')!;
function close() {
  if (port) port.postMessage('close');
  else window.close();
}

const bar = el('header');
const heading = el('strong', '', 'TrueFav');
const exit = button(uiText('閉じる', 'Close'), 'quick-close', close, 'close');
exit.title = 'Esc';
const caption = el('span', '', uiText('クイック検索', 'Quick search'));
const picker = profilePicker(
  uiText('検索する一覧', 'Library to search'),
  () => {
    box.clear();
    input.value = '';
    void configure();
  },
  () => {
    box.clear();
    void configure();
  },
);
bar.append(icon('heart'), heading, caption, picker.select, exit);
const field = el('label');
const input = el('input');
input.type = 'search';
input.maxLength = 512;
input.disabled = true;
field.append(icon('search'), input);
const menu = el('div', 'quick-menu');
const hint = el('div', 'quick-hint');
const footer = el('footer');
const keys = el('span', '', uiText('候補を選択', 'Select a suggestion'));
const shift = el('span');
shift.append(el('kbd', '', 'Shift+Enter'), ' ', uiText('TrueFav内を検索', 'Search in TrueFav'));
hint.id = 'search-mode';
shift.id = 'search-library';
input.setAttribute('aria-describedby', 'search-mode search-library');
input.setAttribute('aria-keyshortcuts', 'Shift+Enter Alt+Enter');
footer.append(el('kbd', '', '↑ ↓ / Tab'), keys, shift);
panel.append(bar, field, menu, hint, footer);
const box = bindSearch(input, menu, {
  recent: async () =>
    picker.current === undefined
      ? chrome.runtime.sendMessage({
          type: 'truefav:quick-search:suggest',
          text: '',
          recent: true,
          includeTabs: true,
        })
      : [],
  suggest: async (text) => {
    if (picker.current === undefined)
      return chrome.runtime.sendMessage({ type: 'truefav:quick-search:suggest', text });
    const answer = await picker.send({ kind: 'query', query: { text, mode: 'all', withDetails: true } });
    return answer?.results?.links ?? [];
  },
  run: async (text, action) => {
    if (picker.current === undefined) return requestSearch(text, action);
    return action === 'lookup' && !!(await picker.send({ kind: 'focus', text }))?.ok;
  },
  switchTab: switchOpenTab,
  detail: async (detail) => {
    if (picker.current !== undefined) return !!(await picker.send({ kind: 'focus', detail }))?.ok;
    return (await chrome.runtime.sendMessage({ type: 'truefav:quick-search:detail', detail })) === true;
  },
  open: async (url) => {
    const privateSearch = picker.current !== undefined;
    if (privateSearch && !(await picker.send({ kind: 'check' }))?.ok) return false;
    return (
      (await chrome.runtime.sendMessage({ type: 'truefav:quick-search:open', url, privateSearch })) === true
    );
  },
  close,
});
let seq = 0;
async function configure() {
  const n = ++seq;
  const profile = picker.current;
  const enabled = profile === undefined && (await webSearchEnabled(chrome));
  if (n !== seq) return;
  box.setMode(enabled, profile !== null);
  shift.hidden = !enabled;
  hint.textContent = enabled
    ? uiText('Enter でWeb検索、またはURLを開きます。', 'Press Enter to search the web or open a URL.')
    : uiText('Enter でTrueFavの一覧を検索します。', 'Press Enter to search in TrueFav.');
  if (profile === null) {
    input.disabled = true;
    hint.textContent = closedLibrary();
    picker.select.focus();
    return;
  }
  if (profile) {
    hint.textContent = uiText(
      'この一覧だけを検索します。Web検索はオフです。',
      'Only this library is searched. Web search is off.',
    );
    input.placeholder = uiText('「{0}」を検索', 'Search “{0}”', profile.name);
    input.setAttribute('aria-label', input.placeholder);
  }
  if (document.activeElement === picker.select) input.focus();
  if (input.disabled) {
    input.disabled = false;
    if (port) {
      port.onmessage = ({ data }) => {
        if (data === 'focus') input.focus();
      };
      port.postMessage('ready');
    }
    input.focus();
  }
}
const changesToRanking = new BroadcastChannel(rankingKey);
changesToRanking.onmessage = box.refreshRecent;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) box.clear();
  else box.refreshRecent();
});
window.addEventListener('pagehide', () => changesToRanking.close(), { once: true });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes[webSearchKey] || changes[openTabsKey] || changes[searchFilterKey])) {
    if (changes[openTabsKey]) box.clear();
    void configure();
  }
});
chrome.permissions.onRemoved.addListener(() => void configure());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.isComposing && event.target !== input) close();
});
void configure();
