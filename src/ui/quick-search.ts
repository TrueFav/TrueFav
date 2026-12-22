import { currentLanguage, uiText } from '../lib/i18n';
import {
  openTabsKey,
  switchOpenTab,
  requestSearch,
  webSearchEnabled,
  webSearchKey,
} from '../lib/quick-search';
import { bindSearch } from './search-box';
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
bar.append(icon('heart'), heading, el('span', '', uiText('クイック検索', 'Quick search')), exit);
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
input.setAttribute('aria-keyshortcuts', 'Shift+Enter');
footer.append(el('kbd', '', '↑ ↓ / Tab'), keys, shift);
panel.append(bar, field, menu, hint, footer);
const box = bindSearch(input, menu, {
  suggest: (text) => chrome.runtime.sendMessage({ type: 'truefav:quick-search:suggest', text }),
  run: requestSearch,
  switchTab: switchOpenTab,
  open: async (url) =>
    (await chrome.runtime.sendMessage({ type: 'truefav:quick-search:open', url })) === true,
  close,
});
let seq = 0;
async function configure() {
  const n = ++seq;
  const enabled = await webSearchEnabled(chrome);
  if (n !== seq) return;
  box.setMode(enabled, true);
  shift.hidden = !enabled;
  hint.textContent = enabled
    ? uiText('Enter でWeb検索、またはURLを開きます。', 'Press Enter to search the web or open a URL.')
    : uiText('Enter でTrueFavの一覧を検索します。', 'Press Enter to search in TrueFav.');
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
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes[webSearchKey] || changes[openTabsKey])) {
    if (changes[openTabsKey]) box.clear();
    void configure();
  }
});
chrome.permissions.onRemoved.addListener(() => void configure());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.isComposing && event.target !== input) close();
});
void configure();
