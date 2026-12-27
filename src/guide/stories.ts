// 章と同じページ内リンクを使い、検索で段落を直接開いた場合も該当する例を表示する。
// JavaScript が使えないときは 7 例とも本文を読める。
export function setupStories() {
  const menu = document.querySelector<HTMLElement>('#use-cases .style-choices');
  const stories = [...document.querySelectorAll<HTMLElement>('#quick-videos > article')];
  if (!menu || !stories.length) return;
  const choices = menu.querySelectorAll<HTMLAnchorElement>('a');
  const languages = document.querySelectorAll<HTMLAnchorElement>('header .languages a');

  function selectStory() {
    const target = document.getElementById(location.hash.slice(1));
    const inExamples = target?.closest('#use-cases');
    const selected = target?.closest<HTMLElement>('#quick-videos > article') ?? stories[0];
    for (const story of stories) {
      story.hidden = story !== selected;
      if (story.hidden) story.querySelector('video')?.pause();
    }
    for (const link of choices) {
      if (link.hash === '#' + selected.id) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
    for (const link of languages) link.hash = inExamples ? location.hash : '';
    if (target === selected || target?.id === 'quick-videos') {
      selected.focus({ preventScroll: true });
      menu!.scrollIntoView({ block: 'start' });
    } else if (inExamples && target?.closest('#quick-videos')) {
      target.scrollIntoView({ block: 'start' });
    }
  }

  selectStory();
  window.addEventListener('hashchange', selectStory);
}
