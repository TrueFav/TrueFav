import { dailyModel, localDay, shiftDay, type DailySection } from '../lib/daily';
import { appendJournal, changeDaily } from '../lib/daily-store';
import { dailyText as t } from '../lib/daily-text';
import { detailTarget } from '../lib/card-detail-target';
import { openedProfile } from '../lib/profile-context';
import { recentCards } from '../lib/recent-cards';
import { listLibraryPosts, subscribe, updateAnnotations } from '../lib/repository';
import type { Favorite } from '../lib/types';
import { userErrorMessage } from '../lib/user-error';
import { button, el } from './elements';
import { dailyNavigation, dailyTitle, type DailyPage } from './daily-navigation';
import {
  cardButton,
  dayLabel,
  discoveryRows,
  rows,
  savedCalendar,
  weeklyReview,
  type DailyThumbnail,
  type Model,
} from './daily-review';
import './styles/daily.css';

type Options = {
  open: (post: Favorite, section: DailySection) => void;
  thumbnail: DailyThumbnail;
  changed?: () => unknown;
  initial?: readonly Favorite[];
  section?: DailyPage;
  focus?: boolean;
};

export function mountDailyHome(host: HTMLElement, options: Options) {
  const profile = openedProfile();
  const dialog = host.closest('dialog');
  let day = localDay();
  let selected = day;
  let section = options.section ?? 'journal';
  let model: Model;
  let history: Favorite[] = [];
  let revision = 0;
  let saving = false;
  let discovery: ReturnType<typeof discoveryRows> | undefined;
  const root = el('div', 'daily-home');
  const title = dialog?.querySelector('h2');
  const navigation = dailyNavigation(select);
  const status = el('div', 'daily-message');
  status.setAttribute('role', 'status');
  const body = el('section', 'daily-content');
  root.append(navigation.heading, navigation.nav, status, body);
  host.replaceChildren(root);

  // 画面を切り替えても入力中のメモは同じ要素に保持する。日付をまたぐ場合も記入開始日のまま。
  const draft = el('textarea', 'daily-entry');
  draft.placeholder = t('entry');
  draft.setAttribute('aria-label', t('journal'));
  draft.rows = 3;
  draft.maxLength = 100000;
  const add = button(
    t('add'),
    'daily-chip daily-primary',
    () =>
      void save(async () => {
        if (!draft.value.trim()) return;
        await appendJournal(day, draft.value);
        draft.value = '';
        add.disabled = true;
      }),
  );
  add.disabled = true;
  draft.oninput = () => {
    add.disabled = !draft.value.trim();
  };
  draft.onkeydown = (e) => {
    if (!e.isComposing && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      add.click();
    }
  };
  const insert = button(t('addTask'), 'daily-chip', () => {
    const prefix =
      draft.selectionStart && !draft.value.slice(0, draft.selectionStart).endsWith('\n') ? '\n' : '';
    draft.setRangeText(prefix + '- [ ] ', draft.selectionStart, draft.selectionStart, 'end');
    draft.dispatchEvent(new Event('input'));
    draft.focus();
  });
  function active() {
    return root.isConnected && (!dialog || dialog.open) && profile === openedProfile();
  }
  function open(post: Favorite) {
    if (active() && !saving && section !== 'board') options.open(post, section);
  }

  async function save(operation: () => Promise<unknown>) {
    if (!active() || saving) return;
    root.inert = saving = true;
    status.textContent = '';
    try {
      await operation();
      if (!active()) return;
      status.textContent = t('saved');
      await options.changed?.();
    } catch (error) {
      if (active()) status.textContent = userErrorMessage(error, t('error'));
    } finally {
      root.inert = saving = false;
      if (active()) await load();
    }
  }

  function select(key: DailyPage) {
    if (!model || saving || key === section) return;
    section = key;
    status.textContent = '';
    render();
    if (key === 'journal') draft.focus({ preventScroll: true });
    else if (key === 'board')
      navigation.nav.querySelector<HTMLButtonElement>('button:not([hidden])')?.focus({ preventScroll: true });
    navigation.heading.scrollIntoView({ block: 'nearest' });
  }
  const help = (message: string) => el('p', 'daily-help', message);
  const cards = (items: Favorite[]) => rows(items, (p) => cardButton(p, open));
  function journal() {
    const field = el('div', 'daily-compose');
    const controls = el('div', 'daily-tools');
    controls.append(insert, add);
    field.append(draft, controls);
    body.append(field, help(t('noteHelp')));
    if (model.journal) {
      const current = cardButton(model.journal, open);
      current.classList.add('daily-current');
      current.querySelector('span')!.textContent = model.journal.memo?.slice(-600) ?? '';
      body.append(current);
    }
    const past = model.journals.filter((p) => p !== model.journal);
    if (past.length) body.append(el('h4', '', t('previous')), cards(past));
  }
  function queue(posts: Favorite[], kind: 'later' | 'resume' | 'remind') {
    return rows(posts, (post) => {
      const row = el('div', 'daily-row');
      const item = cardButton(post, open);
      if (kind === 'remind') {
        item.prepend(el('strong', '', post.daily?.remind));
        row.append(
          item,
          button(
            t('tomorrow'),
            'daily-chip',
            () => void save(() => changeDaily(post, { remind: shiftDay(localDay(), 1) })),
          ),
        );
      } else row.append(item);
      const finish = button(
        t(kind === 'later' ? 'done' : 'dismiss'),
        'daily-chip daily-done',
        () => void save(() => changeDaily(post, kind === 'remind' ? { remind: null } : { [kind]: false })),
      );
      row.append(finish);
      return row;
    });
  }
  function taskRow({ post, label, offset }: Model['tasks'][number]) {
    const row = el('div', 'daily-row');
    const check = el('input');
    check.type = 'checkbox';
    check.onchange = () =>
      void save(async () => {
        // 位置はMarkdownパーサーから取得し、元の本文全体が一致する場合だけチェックを反映する。
        const memo = post.memo!;
        await updateAnnotations(
          post.id,
          { memo: memo.slice(0, offset) + 'x' + memo.slice(offset + 1) },
          (row) => row.savedAt === post.savedAt && row.url === post.url,
          memo,
        );
      });
    const line = el('label', 'daily-check');
    line.append(check, el('span', '', label || t('tasks')));
    row.append(line, cardButton(post, open));
    return row;
  }
  function render() {
    if (title) title.textContent = dailyTitle(section);
    navigation.update(section, dayLabel(day), model, day);
    discovery?.dispose();
    discovery = undefined;
    body.replaceChildren();
    body.hidden = section === 'board';
    if (section !== 'journal' && section !== 'board') body.append(el('h3', '', t(section)));
    switch (section) {
      case 'board':
        break;
      case 'journal':
        journal();
        break;
      case 'later':
        body.append(help(t('laterHelp')), queue(model.later, 'later'));
        break;
      case 'resume':
        body.append(help(t('resumeHelp')), queue(model.resume, 'resume'));
        if (history.length) body.append(el('h4', '', t('history')), cards(history));
        body.append(el('h4', '', t('recent')), cards(model.recent.slice(0, 10)));
        break;
      case 'tasks':
        body.append(help(t('taskHelp')), rows(model.tasks, taskRow));
        break;
      case 'reminders':
        body.append(help(t('remindHelp')), el('h4', '', t('due')), queue(model.due, 'remind'));
        if (model.upcoming.length) body.append(el('h4', '', t('upcoming')), queue(model.upcoming, 'remind'));
        break;
      case 'discover':
        discovery = discoveryRows(model.discover, open, options.thumbnail);
        body.append(help(t('discoverHelp')), discovery.list);
        break;
      case 'calendar':
        body.append(
          savedCalendar(model, day, open, selected, (d) => {
            selected = d;
          }),
        );
        break;
      case 'trends':
      case 'week':
        body.append(weeklyReview(model, day, open, section === 'trends'));
        break;
    }
  }

  async function load(initial?: readonly Favorite[]) {
    const stamp = ++revision;
    try {
      // 初回だけ一覧が読み込んだカードを再利用する。変更通知の後は確定したものを読み直す。
      const [posts, record] = await Promise.all([initial ?? listLibraryPosts(), recentCards()]);
      if (!active() || stamp !== revision || saving) return;
      const focus = draft === document.activeElement;
      if (!draft.value.trim() && day !== localDay()) selected = day = localDay();
      model = dailyModel(posts, day);
      history = (record?.entries ?? []).flatMap((ref) => detailTarget(posts, ref) ?? []);
      render();
      if (focus || (stamp === 1 && options.focus && section === 'journal'))
        draft.focus({ preventScroll: true });
    } catch (error) {
      if (active()) status.textContent = userErrorMessage(error, t('error'));
    }
  }
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    if (saving) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (active() && !saving) void load();
    }, 200);
  };
  const stop = subscribe(schedule);
  const clock = setInterval(() => {
    if (!active()) cleanup();
    else if (day !== localDay() && !draft.value.trim()) schedule();
  }, 30000);
  function cleanup() {
    discovery?.dispose();
    discovery = undefined;
    clearInterval(clock);
    clearTimeout(timer);
    stop();
  }
  dialog?.addEventListener('close', cleanup, { once: true });
  void load(options.initial);
  return {
    canClose: (askBeforeDiscard = true) =>
      !saving && (!draft.value.trim() || (askBeforeDiscard && window.confirm(t('discard')))),
  };
}
