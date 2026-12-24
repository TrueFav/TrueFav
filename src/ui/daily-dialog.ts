import { dailyCounts, dailySections, localDay, type DailySection } from '../lib/daily';
import { dailyText as t } from '../lib/daily-text';
import { openCardDetail } from './card-detail';
import { mountDailyHome } from './daily-home';
import { currentDialog, dialog } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, type LibraryView } from './library-state';

export function openDaily(view: LibraryView, section?: DailySection) {
  if (isDemo || currentDialog?.open || library.loadFailed || library.transferring) return false;
  if (section && !dailySections.includes(section)) return false;
  const modal = dialog(t('today'), undefined, {
    dismiss: () => {
      if (screen.canClose()) modal.close();
    },
  });
  modal.box.classList.add('daily-dialog');
  const screen = mountDailyHome(modal.body, {
    open: (post) => openCardDetail(post, view),
    section,
    initial: library.posts,
    focus: section === 'journal',
    changed: view.refresh,
  });
  modal.box.addEventListener('cancel', (event) => {
    if (!screen.canClose()) event.preventDefault();
  });
  return true;
}

export function todayButton(view: LibraryView, sidebar: HTMLElement) {
  const item = button(
    t('today'),
    'nav-item daily-open',
    () => {
      sidebar.classList.remove('open');
      openDaily(view);
    },
    'sparkle',
  );
  item.setAttribute('aria-haspopup', 'dialog');
  const badge = el('span', 'nav-count');
  item.append(badge);
  let day = '';
  let last: typeof library.posts | undefined;
  function refresh() {
    if (last === library.posts && day === localDay()) return;
    day = localDay();
    last = library.posts;
    const { due } = dailyCounts(library.posts, day);
    badge.hidden = !due;
    badge.textContent = due ? String(due) : '';
    item.setAttribute('aria-label', due ? [t('today'), t('reminders'), due].join(' · ') : t('today'));
  }
  return { item, refresh };
}
