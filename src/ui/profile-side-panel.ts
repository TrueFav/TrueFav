import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import { profileSaved } from '../lib/profile-capture';
import type { SidePanelMode } from '../lib/side-panel';
import { safeUrl } from '../lib/validation';
import { panelPin } from './panel-pin';
import { panelDetail } from './panel-detail';
import type { profilePicker } from './profile-picker';
import { button, el, icon } from './elements';
import { panelModes } from './side-panel-filters';

// 追加の一覧を選んだ間だけ使う。メインの検索・ピン留め・タグ設定とは混ぜない。
export function profileSidePanel(picker: ReturnType<typeof profilePicker>, showPins: () => boolean) {
  const owner = picker.current!;
  const active = () => picker.current === owner;
  const status = el('p', 'panel-status');
  status.setAttribute('role', 'status');
  const input = el('input');
  input.type = 'search';
  input.maxLength = 512;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = uiText('検索', 'Search');
  input.setAttribute('aria-label', uiText('「{0}」を検索', 'Search “{0}”', owner.name));
  input.title = uiText(
    'この一覧だけを検索します。Web検索はオフです。',
    'Only this library is searched. Web search is off.',
  );
  const field = el('div', 'panel-search');
  field.append(icon('search'), input);
  const tags = el('select', 'profile-tags');
  const tagLabel = uiText('すべてのタグ', 'All tags');
  tags.setAttribute('aria-label', uiText('マイタグ', 'Personal tag'));
  tags.hidden = true;
  const list = el('div', 'panel-list');
  let mode: SidePanelMode = 'all';
  let serial = 0;
  let page = 0;
  let timer = 0;

  const types = panelModes();
  const modes = el('div', 'panel-modes');
  for (const key of Object.keys(types) as SidePanelMode[]) {
    const b = button(types[key], '', () => {
      mode = key;
      tags.value = '';
      for (const item of modes.children) item.setAttribute('aria-pressed', String(item === b));
      void refresh();
    });
    b.setAttribute('aria-pressed', String(key === mode));
    modes.append(b);
  }
  const more = button(uiText('もっと見る', 'Show more'), 'more', () => void refresh(page + 1));
  more.hidden = true;
  async function refresh(next = 0) {
    clearTimeout(timer);
    const ticket = ++serial;
    more.hidden = true;
    const query = {
      page: next,
      mode,
      text: input.value.trim(),
      tag: tags.value,
      showPins: showPins(),
      withDetails: true,
    };
    const answer = await picker.send({ kind: 'query', query });
    if (!active() || ticket !== serial || !answer?.results) return;
    const { links, total, tags: labels } = answer.results;
    page = next;
    if (!next) {
      list.replaceChildren();
      const shown = query.tag && !labels.includes(query.tag) ? [query.tag, ...labels] : labels;
      tags.replaceChildren(new Option(tagLabel, ''), ...shown.map((tag) => new Option('#' + tag, tag)));
      tags.value = query.tag;
      tags.hidden = !shown.length;
    }
    const added: HTMLElement[] = [];
    for (const { title, url, id, pinned, note, detail } of links) {
      const address = safeUrl(url);
      if (!id || (!note && !address)) continue;
      const link = note ? el('button', 'panel-item') : el('a', 'panel-item');
      const host = note ? uiText('メモ', 'My note') : new URL(address).hostname;
      if (link instanceof HTMLAnchorElement) {
        link.href = address;
        link.rel = 'noopener noreferrer';
        link.target = '_blank';
      } else {
        link.type = 'button';
        link.onclick = async () => {
          if (!active()) return;
          const reply = await picker.send({ kind: 'focus', note: id });
          if (active() && !reply?.ok)
            status.textContent = uiText('一覧を開けませんでした。', 'Couldn’t open the library.');
        };
      }
      link.title = title ? title + ' · ' + (address || host) : host;
      const caption = el('span', 'item-info');
      const name = el('strong', '', title || host);
      name.dir = 'auto';
      caption.append(name);
      if (title || !note) caption.append(el('small', '', host));
      link.append(caption, icon(note ? 'memo' : 'external'));
      const row = el('div', 'panel-row');
      row.append(link);
      if (detail)
        row.append(
          panelDetail(async () => {
            if (!active()) return;
            const reply = await picker.send({ kind: 'focus', detail });
            if (active() && !reply?.ok)
              status.textContent = uiText('一覧を開けませんでした。', 'Couldn’t open the library.');
          }),
        );
      row.append(
        panelPin(title || host, !!pinned, async (enabled) => {
          if (!active()) return;
          await picker.send({ kind: 'pin', id, enabled });
        }),
      );
      list.append(row);
      added.push(link);
    }
    if (!list.childElementCount)
      list.append(el('div', 'empty', uiText('条件に合うリンクがありません', 'No matching links')));
    if (next) added[0]?.focus();
    more.hidden = list.childElementCount >= total;
  }
  tags.onchange = () => void refresh();
  input.oninput = () => {
    serial++;
    list.replaceChildren();
    more.hidden = true;
    clearTimeout(timer);
    timer = window.setTimeout(() => void refresh(), 100);
  };
  input.onkeydown = list.onkeydown = (event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229 || !active()) return;
    const node = event.target;
    if (event.key === 'Enter' && node === input) {
      event.preventDefault();
      if (event.shiftKey && input.value.trim()) void picker.send({ kind: 'focus', text: input.value.trim() });
      else list.querySelector<HTMLElement>('.panel-item')?.click();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const links = Array.from(list.querySelectorAll<HTMLElement>('.panel-item'));
      const i = links.indexOf(node as HTMLElement);
      const item =
        event.key === 'ArrowDown' ? links[i + 1] : i === -1 ? links.at(-1) : (links[i - 1] ?? input);
      if (item) {
        event.preventDefault();
        item.focus();
      }
    }
  };
  const save = button(
    uiText('このページを保存', 'Save this page'),
    'panel-save',
    () => void capture(),
    'plus',
  );
  async function capture() {
    if (!active()) return;
    save.disabled = true;
    status.textContent = '';
    try {
      const api = webext();
      const tab = await api.tabs.getCurrent();
      if (!active() || !tab?.active || tab.incognito || !safeUrl(tab.url)) throw Error('Unavailable');
      const result = await api.runtime.sendMessage({
        type: 'truefav:side-panel:save',
        tabId: tab.id,
        windowId: tab.windowId,
        url: tab.url,
        requestId: crypto.randomUUID(),
        destination: { id: owner.id, session: owner.session },
      });
      if (!active()) return;
      if (result === 'profile-saved') {
        status.textContent = profileSaved(owner.name);
      } else if (result === 'review')
        status.textContent = uiText(
          '確認画面で保存を完了してください。',
          'Check the confirmation window to finish saving.',
        );
      else if (result === 'duplicate') status.textContent = uiText('保存済み', 'Already saved.');
      else if (result === 'trash')
        status.textContent = uiText(
          'このURLはゴミ箱にあります。復元してから保存してください。',
          'This URL is in the trash. Restore it before saving.',
        );
      else throw Error('Not saved');
    } catch {
      if (active())
        status.textContent = uiText('このページを保存できませんでした。', 'Couldn’t save this page.');
    } finally {
      save.disabled = false;
    }
  }
  function escape() {
    if (!input.value) return false;
    input.value = '';
    input.focus();
    void refresh();
    return true;
  }
  void refresh();
  return {
    body: [save, status, field, modes, tags, list, more],
    input,
    refresh,
    escape,
    stop: () => clearTimeout(timer),
  };
}
