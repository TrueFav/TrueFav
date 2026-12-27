import { isStyleId, styleIds } from '../lib/usage-styles';
import { setupExampleVideos } from './example-videos';

const menu = document.querySelector<HTMLElement>('.chapters')!;
const chapters = document.querySelectorAll<HTMLElement>('#quick-videos article');
const languages = [...document.querySelectorAll<HTMLAnchorElement>('header .languages a')];

// 通常のページ内リンクで戻る・進む・共有を使えるようにする。JSが使えないときは全章を表示する。
function selectStory() {
  const hash = location.hash.slice(1);
  const id = isStyleId(hash) ? hash : styleIds[0];
  for (const chapter of chapters) {
    chapter.hidden = chapter.id !== id;
    if (chapter.hidden) chapter.querySelector('video')?.pause();
  }
  for (const link of menu.querySelectorAll<HTMLAnchorElement>('a')) {
    if (link.hash === '#' + id) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
  for (const language of languages) language.hash = isStyleId(hash) ? id : '';
  if (isStyleId(hash)) {
    document.getElementById(id)?.focus({ preventScroll: true });
    menu.scrollIntoView({ block: 'start' });
  }
}
selectStory();
window.addEventListener('hashchange', selectStory);
setupExampleVideos();
