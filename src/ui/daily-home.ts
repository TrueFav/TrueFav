import { dailyModel, localDay, shiftDay, type DailySection, type ReviewDays } from '../lib/daily';
import { appendJournal, changeDaily } from '../lib/daily-store';
import { dailyText as t } from '../lib/daily-text';
import { detailTarget } from '../lib/card-detail-target';
import { openedProfile } from '../lib/profile-context';
import { readingLabel } from '../lib/reading-labels';
import { recentCards } from '../lib/recent-cards';
import { listLibraryPosts, subscribe, updateAnnotations } from '../lib/repository';
import type { Favorite } from '../lib/types';
import { userErrorMessage } from '../lib/user-error';
import { beginButtonProgress } from './button-progress';
import { button, el } from './elements';
import { dailyNavigation, dailyTitle, type DailyPage } from './daily-navigation';
import {
  cardButton,
  dayLabel,
  discoveryRows,
  periodReview,
  rows,
  savedCalendar,
  type DailyThumbnail,
  type Model,
} from './daily-review';
import './styles/daily.css';

// モバイルでは詳細表示でシートが入れ替わるため、戻り先の選択を一時的に引き継ぐ。
export type DailyPosition = { day: string; selected: string; batch: number; period: ReviewDays };
// 別画面への一時退避にだけ使う。通常の保存や破棄、端末への記録とは分ける。
export type DailySession = {
  draft?: { day: string; text: string; start: number; end: number };
};
type Options = {
  open: (post: Favorite, section: DailySection, position: DailyPosition) => void;
  position?: DailyPosition;
  session?: DailySession;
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
  const position = options.position?.day === day ? options.position : undefined;
  let selected = position?.selected ?? day;
  let batch = position?.batch ?? 0;
  let period: ReviewDays = position?.period ?? 7;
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
      void save(add, async () => {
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
  function suspend() {
    if (saving || !active() || !options.session) return false;
    if (draft.value.trim())
      options.session.draft = {
        day,
        text: draft.value,
        start: draft.selectionStart,
        end: draft.selectionEnd,
      };
    return true;
  }
  // 未完了など別の画面を先に開いても、日付や破棄確認に影響させない。
  function resumeDraft() {
    const session = options.session;
    if (!session?.draft) return;
    const saved = session.draft;
    delete session.draft;
    draft.value = saved.text;
    draft.setSelectionRange(saved.start, saved.end);
    add.disabled = false;
    if (day !== saved.day) {
      selected = day = saved.day;
      batch = 0;
      model = dailyModel(model.recent, day);
    }
  }
  function open(post: Favorite) {
    if (active() && !saving && section !== 'board')
      options.open(post, section, { day, selected, batch, period });
  }

  async function save(control: HTMLElement, operation: () => Promise<unknown>) {
    if (!active() || saving) return;
    const finish = beginButtonProgress(control, readingLabel.saving());
    root.inert = saving = true;
    status.textContent = '';
    try {
      await operation();
      if (!active()) return;
      await options.changed?.();
      if (active()) status.textContent = t('saved');
    } catch (error) {
      if (active()) status.textContent = userErrorMessage(error, t('error'));
    } finally {
      root.inert = saving = false;
      finish();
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
        const tomorrow = button(
          t('tomorrow'),
          'daily-chip',
          () => void save(tomorrow, () => changeDaily(post, { remind: shiftDay(localDay(), 1) })),
        );
        row.append(item, tomorrow);
      } else row.append(item);
      const finish = button(
        t(kind === 'later' ? 'done' : 'dismiss'),
        'daily-chip daily-done',
        () =>
          void save(finish, () =>
            changeDaily(post, kind === 'remind' ? { remind: null } : { [kind]: false }),
          ),
      );
      row.append(finish);
      return row;
    });
  }
  function taskRow({ post, label, offset }: Model['tasks'][number]) {
    const row = el('div', 'daily-row');
    const line = el('label', 'daily-check');
    const check = el('input');
    check.type = 'checkbox';
    check.onchange = () =>
      void save(line, async () => {
        // 位置はMarkdownパーサーから取得し、元の本文全体が一致する場合だけチェックを反映する。
        const memo = post.memo!;
        await updateAnnotations(
          post.id,
          { memo: memo.slice(0, offset) + 'x' + memo.slice(offset + 1) },
          (row) => row.savedAt === post.savedAt && row.url === post.url,
          memo,
        );
      });
    line.append(check, el('span', '', label || t('tasks')));
    row.append(line, cardButton(post, open));
    return row;
  }
  function rediscover() {
    const cards = el('div', 'daily-discovery');
    cards.setAttribute('aria-live', 'polite');
    function show() {
      discovery?.dispose();
      const posts = model.nextDiscovery?.(batch) ?? model.discover;
      discovery = discoveryRows(posts, open, options.thumbnail);
      cards.replaceChildren(discovery.list);
    }
    body.append(help(t('discoverHelp')));
    if (model.nextDiscovery)
      body.append(
        button(t('another'), 'daily-chip daily-another', () => {
          if (!active()) return;
          batch++;
          show();
        }),
      );
    body.append(cards);
    show();
  }
  function render() {
    if (section === 'journal') resumeDraft();
    if (title) title.textContent = dailyTitle(section);
    navigation.update(section, dayLabel(day), model, day);
    discovery?.dispose();
    discovery = undefined;
    body.replaceChildren();
    body.hidden = section === 'board';
    if (section !== 'journal' && section !== 'board')
      body.append(el('h3', '', t(section === 'week' ? 'recap' : section)));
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
        rediscover();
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
        body.append(periodReview(model, day, open, section === 'trends', period, (days) => (period = days)));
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
      if (!draft.value.trim() && day !== localDay()) {
        selected = day = localDay();
        batch = 0;
      }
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
    suspend,
    canClose: (askBeforeDiscard = true) =>
      !saving && (!draft.value.trim() || (askBeforeDiscard && window.confirm(t('discard')))),
  };
}
