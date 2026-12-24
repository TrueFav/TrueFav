import { artworkCovers } from '../integrations/artwork';
import { presentationFor } from '../integrations/presentation';
import { remoteCardThumbnails } from '../lib/card-thumbnails';
import { dailyCounts, dailySections, localDay, type DailySection } from '../lib/daily';
import { dailyText as t } from '../lib/daily-text';
import { openCardDetail } from './card-detail';
import { createPreviewLink } from './card-preview';
import { mountDailyHome } from './daily-home';
import type { DailyThumbnail } from './daily-review';
import { currentDialog, dialog } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, type LibraryView } from './library-state';

const previewLink = createPreviewLink('image');
const dailyThumbnail: DailyThumbnail = (host, post) => {
  // pixivなどの表紙は一覧と同じプラグインに任せる。URLだけの画像リンクは自動で開かない。
  if (post.kind === 'bookmark') {
    const site = presentationFor(post.url)?.card?.(post);
    if (site?.cover) {
      const frame = site.cover({
        title: '',
        demo: false,
        sample: false,
        attached: false,
        showSample() {},
        previewLink,
      });
      if (frame) host.append(frame);
      return () => artworkCovers?.release(host);
    }
  }
  const urls = remoteCardThumbnails(post, { web: true, x: true, linked: false, phixiv: false });
  if (urls.length) host.append(previewLink(post, '', 'page-image-preview', urls));
};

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
    thumbnail: dailyThumbnail,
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
    badge.textContent = due > 99 ? '99+' : due ? String(due) : '';
    item.setAttribute('aria-label', due ? [t('today'), t('reminders'), due].join(' · ') : t('today'));
  }
  return { item, refresh };
}
