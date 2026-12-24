import {
  askLibrary,
  discovery,
  isLibrarySession,
  type Availability,
  type OpenLibrary,
  type ProfileRequest,
} from '../lib/profile-search';
import { uiText } from '../lib/i18n';
import { el } from './elements';

// undefinedはメイン、nullは選択先が閉じた状態。後者では明示的に選び直すまで何も送らない。
export function profilePicker(label: string, switchView: () => void, refresh: () => void) {
  const select = el('select', 'profile-picker');
  select.setAttribute('aria-label', label);
  select.hidden = true;
  const options = new Map<string, OpenLibrary>();
  const directory = discovery();
  let current: OpenLibrary | null | undefined;
  let timer: number | undefined;
  function render() {
    const main = uiText('メイン', 'Main');
    select.replaceChildren(new Option(main, ''));
    if (current === null) select.append(new Option(uiText('一覧を選択', 'Choose a library'), '-'));
    for (const item of options.values())
      select.append(new Option(item.name === main ? '＋ ' + item.name : item.name, item.session));
    select.value = current === null ? '-' : (current?.session ?? '');
    select.hidden = !options.size && current === undefined;
    select.title = label + ' · ' + select.selectedOptions[0]?.textContent;
  }
  function forget(session: string) {
    options.delete(session);
    if (current?.session === session) change(null);
    else render();
  }
  async function send(request: ProfileRequest) {
    const owner = current;
    if (!owner) return;
    const response = await askLibrary(owner, request).catch(() => undefined);
    if (owner !== current) return;
    if (!response || (request.kind !== 'focus' && !response.ok)) forget(owner.session);
    else return response;
  }
  function change(next: typeof current) {
    clearTimeout(timer);
    current = next;
    render();
    switchView();
    if (next) {
      // pagehideが来ない強制終了にも対応。文字列や検索履歴を送らず生存だけを確認。
      const verify = async () => {
        if (current === next && (await send({ kind: 'check' }))?.ok && current === next)
          timer = window.setTimeout(verify, 2000);
      };
      void verify();
    }
  }
  select.onchange = () => {
    // 同じ一覧を選び直しても、前回の検索や通信確認の応答は反映しない。
    const selected = options.get(select.value);
    change(selected ? { ...selected } : select.value ? null : undefined);
  };
  directory.onmessage = ({ data }: MessageEvent<Availability>) => {
    if (!data || typeof data !== 'object') return;
    if ('closed' in data) return forget(data.closed);
    if ('changed' in data) {
      if (current?.session === data.changed) refresh();
      return;
    }
    if (!isLibrarySession(data.open) || options.has(data.open.session)) return;
    options.set(data.open.session, data.open);
    render();
  };
  directory.postMessage('discover');
  addEventListener(
    'pagehide',
    () => {
      clearTimeout(timer);
      directory.close();
      current = null;
      options.clear();
      render();
      switchView();
    },
    { once: true },
  );
  render();
  return {
    select,
    get current() {
      return current;
    },
    send,
  };
}

export const closedLibrary = () =>
  uiText(
    '一覧を閉じたかロックしました。検索先を選び直してください。',
    'Library closed or locked. Select a library again.',
  );
