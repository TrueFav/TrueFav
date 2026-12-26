import { artworkCovers } from '../integrations/artwork';
import { presentationFor } from '../integrations/presentation';
import { remoteCardThumbnails } from '../lib/card-thumbnails';
import { dailyCounts, dailySections, localDay } from '../lib/daily';
import { openCardDetail } from './card-detail';
import { createPreviewLink } from './card-preview';
import { mountDailyHome } from './daily-home';
import { dailyLaunchers, dailyTitle, type DailyPage } from './daily-navigation';
import type { DailyThumbnail } from './daily-review';
import { currentDialog, dialog } from './dialogs';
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

export function openDaily(view: LibraryView, section?: DailyPage) {
  if (isDemo || currentDialog?.open || library.loadFailed || library.transferring) return false;
  if (section && section !== 'board' && !dailySections.includes(section)) return false;
  const modal = dialog(dailyTitle(section), undefined, {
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
  const { item, update } = dailyLaunchers((page) => {
    sidebar.classList.remove('open');
    openDaily(view, page);
  });
  let day = '';
  let last: typeof library.posts | undefined;
  function refresh() {
    if (last === library.posts && day === localDay()) return;
    day = localDay();
    last = library.posts;
    const { due } = dailyCounts(library.posts, day);
    update(due);
  }
  return { item, refresh };
}
