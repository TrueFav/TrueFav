import { cardHeading } from '../lib/card-heading';
import { fileSize } from '../lib/file-card';
import { currentLanguage, uiText } from '../lib/i18n';
import { deviceCheck, offlineCards } from '../lib/local-care';
import { localLabel as label } from '../lib/local-care-labels';
import { changeMemoDraft, draftLimit, listDrafts, type DraftTarget } from '../lib/memo-drafts';
import { openedProfile } from '../lib/profile-context';
import { fold } from '../lib/query';
import { removeReadingCopies, type ReadingInfo } from '../lib/reading-copy';
import { readingLabel } from '../lib/reading-labels';
import type { SyncState } from '../lib/sync-progress';
import type { Favorite } from '../lib/types';
import { backupStamp } from './backup-age';
import { action } from './dialogs';
import { draftHelp } from './draft-help';
import { button, el } from './elements';
import { library } from './library-state';
import { syncCompletion, syncInProgress } from './sync-status';

export type CarePage = 'drafts' | 'offline';
export interface CareOptions {
  open(page: CarePage): void;
  syncState(): SyncState;
}

export interface LocalActions {
  edit(target: DraftTarget, card?: Favorite): void;
  read(card: Favorite): void;
  editing(target: DraftTarget, card?: Favorite): boolean;
}

const secondary = 'button secondary small';
const offlineTypes = ['all', 'copies', 'article', 'image', 'note', 'post'] as const;
type Filter = (typeof offlineTypes)[number];
const stamp = (at: number) =>
  new Date(at).toLocaleString(currentLanguage(), { dateStyle: 'medium', timeStyle: 'short' });

// 画面を離れた後に届いた結果を別の一覧に表示しない。
function monitor(node: HTMLElement) {
  const profile = openedProfile();
  return () => node.isConnected && node.closest('dialog')?.open !== false && openedProfile() === profile;
}

export function deviceCheckPanel(options: CareOptions) {
  const panel = el('section', 'local-care device-check');
  const result = el('div', 'care-report');
  result.setAttribute('role', 'status');
  const buttons = el('div', 'care-actions');
  const retry = button(label.reload(), secondary, () => void check(), 'refresh');
  buttons.append(
    button(label.drafts(), secondary + ' open-drafts', () => options.open('drafts')),
    button(label.offline(), secondary + ' open-offline', () => options.open('offline')),
    retry,
  );
  panel.append(el('h3', '', label.check()), result, buttons);
  const active = monitor(panel);
  async function check() {
    retry.disabled = true;
    result.textContent = uiText('確認中…', 'Checking…');
    try {
      const state = options.syncState();
      const info = await deviceCheck(state);
      if (!active()) return;
      if (library.loadFailed) throw new Error('Unavailable library');
      result.replaceChildren();
      const line = (value: string, warn = false) => result.append(el('p', warn ? 'care-caution' : '', value));
      const conflict = (state.pendingMemoCount ?? 0) + (state.pendingMigrationCount ?? 0);
      const sync = syncCompletion(state);
      if (sync) line(sync);
      if (state.status === 'local') line(label.local());
      else if (state.status === 'error' || state.needsReconnect || state.recovery)
        line(label.problem(), true);
      else if (syncInProgress(state) || state.status !== 'connected') line(label.wait());
      if (info.pending)
        line(
          label.pending(info.pending.changes, info.pending.rechecks),
          !!(info.pending.changes || info.pending.rechecks),
        );
      if (conflict) line(label.conflicts(conflict), true);
      line(label.unshared(info.drafts, info.copies), !!info.drafts);
      if (info.originals) line(label.originals(info.originals), true);
      if (info.unsyncedProfiles !== undefined)
        line(label.profiles(info.unsyncedProfiles), !!info.unsyncedProfiles);
      line(info.file ? label.backed(backupStamp(info.file)) : label.noFile());
      if (info.started && info.started > (info.file ?? 0)) line(label.download(stamp(info.started)));
      if (info.auto) line(label.auto(backupStamp(info.auto)));
    } catch {
      if (active()) result.textContent = label.error();
    } finally {
      retry.disabled = false;
    }
  }
  void check();
  return panel;
}

// 一覧の下書きは既存の編集画面で復元する。復元時の版確認や上書き確認も引き続き利用する。
export function localCarePage(parent: HTMLElement, page: CarePage, actions: LocalActions) {
  const content = el('div', 'local-care local-' + page);
  parent.append(content);
  const active = monitor(content);
  const load = async () => {
    content.textContent = uiText('読み込み中…', 'Loading…');
    try {
      if (library.loadFailed) throw new Error('Unavailable library');
      if (page === 'drafts') await renderDrafts();
      else await renderOffline();
    } catch {
      if (active())
        content.replaceChildren(
          el('p', '', label.error()),
          button(label.reload(), secondary, () => void load()),
        );
    }
  };

  async function change(task: () => Promise<void>) {
    if (!active() || content.hasAttribute('aria-busy')) return;
    content.setAttribute('aria-busy', 'true');
    content.inert = true;
    try {
      await task();
    } finally {
      if (active()) await load();
      content.inert = false;
      content.removeAttribute('aria-busy');
    }
  }

  async function renderDrafts() {
    const rows = await listDrafts();
    if (!active()) return;
    content.replaceChildren(
      el('strong', '', label.draftCount(rows.length, draftLimit)),
      el('p', '', draftHelp()),
    );
    for (const row of rows) {
      const { target, savedAt, revision } = row;
      const find = () =>
        library.posts.find((card) => 'card:' + card.id === target && (!savedAt || savedAt === card.savedAt));
      const tied = target.startsWith('card:');
      const card = tied ? find() : undefined;
      const fallback = target === 'new-note' ? label.newNote() : label.newLink();
      const name =
        row.title || (card ? cardHeading(card).title : tied ? row.excerpt || label.note() : fallback);
      const section = el('section', 'local-entry');
      section.append(el('strong', '', name));
      if (row.excerpt && row.excerpt !== name) section.append(el('p', 'draft-excerpt', row.excerpt));
      section.append(el('small', '', row.expires ? label.expires(stamp(row.expires)) : label.legacy()));
      const buttons = el('div', 'care-actions');
      if (tied && !card) section.append(el('p', 'care-caution', label.unavailable()));
      else
        buttons.append(
          button(label.resume(), secondary + ' resume-draft', () => {
            if (!active()) return;
            const current = tied ? find() : undefined;
            if (tied && !current) return void load();
            actions.edit(target, current);
          }),
        );
      // 同一画面内の編集中フォームを閉じずに退避原稿だけ破棄しない。
      if (!actions.editing(target, card))
        buttons.append(
          button(label.discard(), secondary + ' discard-draft', () => {
            if (active() && confirm(label.discardConfirm()))
              void action(() => change(() => changeMemoDraft(target, revision)));
          }),
        );
      section.append(buttons);
      content.append(section);
    }
  }

  let filter: Filter = 'all';
  let query = '';
  async function renderOffline() {
    const rows = await offlineCards(library.posts);
    if (!active()) return;
    let bytes = 0;
    let count = 0;
    for (const row of rows)
      if (row.copy) {
        bytes += row.copy.bytes;
        count++;
      }
    const tools = el('div', 'care-actions');
    const search = el('input');
    search.type = 'search';
    search.autocomplete = 'off';
    search.placeholder = label.search();
    search.setAttribute('aria-label', search.placeholder);
    search.value = query;
    const select = el('select');
    select.setAttribute('aria-label', label.filter());
    for (const name of offlineTypes) {
      const option = el('option', '', label[name]());
      option.value = name;
      select.append(option);
    }
    select.value = filter;
    const results = el('div', 'local-results');
    const total = el('p');
    total.setAttribute('role', 'status');
    tools.append(search, select);
    content.replaceChildren(
      el('strong', '', label.copyCount(count, fileSize(bytes))),
      el('p', '', readingLabel.local()),
      tools,
      total,
      results,
    );
    function erase(items: ReadingInfo[]) {
      if (active() && items.length && confirm(label.confirm(items.length)))
        void action(() => change(() => removeReadingCopies(items)));
    }
    function draw() {
      query = search.value;
      filter = select.value as Filter;
      const term = fold(query.trim());
      const matched = rows.filter((row) => {
        if (filter === 'copies' ? !row.copy : filter !== 'all' && !row[filter]) return false;
        return !term || fold(cardHeading(row.card).title + ' ' + row.card.tags.join(' ')).includes(term);
      });
      results.replaceChildren();
      total.textContent = label.results(matched.length);
      const selected = matched.flatMap((row) => (row.copy ? [row.copy] : []));
      if (selected.length > 1)
        results.append(
          button(label.removeMany(selected.length), secondary + ' remove-matching', () => erase(selected)),
        );
      let start = 0;
      const more = button(label.more(), secondary, () => addPage());
      function addPage() {
        const batch = matched.slice(start, start + 32);
        for (const row of batch) {
          const { card, copy } = row;
          const section = el('section', 'local-entry');
          const title = cardHeading(card).title;
          section.append(
            button(title, 'text-button open-offline-card', () => {
              if (!active()) return;
              const current = library.posts.find((p) => p.id === card.id && p.savedAt === card.savedAt);
              if (current) actions.read(current);
              else void load();
            }),
          );
          const kinds = [
            row.article && label.article(),
            row.image && label.image(),
            row.note && label.note(),
            row.post && label.post(),
          ];
          if (copy) {
            const copied = [copy.article && label.article(), copy.image && label.image()].filter(Boolean);
            kinds.push(label.copies() + ' (' + copied.join(' / ') + ') ' + fileSize(copy.bytes));
          }
          section.append(el('small', '', kinds.filter(Boolean).join(' · ')));
          if (copy) section.append(button(label.remove(), secondary + ' remove-copy', () => erase([copy])));
          results.append(section);
        }
        start += batch.length;
        if (start < matched.length) results.append(more);
        else more.remove();
      }
      addPage();
    }
    search.oninput = draw;
    select.onchange = draw;
    draw();
  }
  void load();
}
