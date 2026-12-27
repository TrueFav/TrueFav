import { dailyText } from '../lib/daily-text';
import { currentLanguage } from '../lib/i18n';
import type { Goal } from '../lib/onboarding';
import { styleExample, styleText } from '../lib/onboarding-styles';
import { introText } from '../lib/onboarding-text';
import {
  isStyleId,
  recommendedStyles,
  styleIds,
  styleTitle,
  stylesPath,
  type StyleId,
} from '../lib/usage-styles';
import { button, el } from './elements';

export interface StyleActions {
  bookmark(): void;
  note(): void;
  journal(): void;
  later(): void;
  sync?(): void;
  ai?(): void;
  social?(): void;
  openStory(path: string): void;
}

// 対応していない設定を勧めない。端末内でできる最初の操作を残す。
function firstAction(id: StyleId, actions: StyleActions): [string, () => void] {
  switch (id) {
    case 'journal':
      return [dailyText('journal'), actions.journal];
    case 'collection':
      if (actions.social) return [introText.setup(), actions.social];
      return [introText.url(), actions.bookmark];
    case 'bookmarks':
      return [introText.url(), actions.bookmark];
    case 'reading':
      return [dailyText('later'), actions.later];
    case 'ai':
      if (actions.ai) return [introText.connect(), actions.ai];
      return [introText.note(), actions.note];
    case 'knowledge':
    case 'travel':
      return [introText.note(), actions.note];
  }
}

export function stylePicker(actions: StyleActions, settings: boolean) {
  const panel = el('details', 'onboarding-styles');
  panel.open = settings;
  const heading = el('summary');
  const box = el('div', 'style-example');
  const selector = el('select');
  selector.setAttribute('aria-label', styleText.choose());
  const copy = el('p', 'style-story');
  copy.setAttribute('aria-live', 'polite');
  const devices = el('p', 'style-devices', styleText.devices());
  const controls = el('div', 'style-buttons');
  const lang = currentLanguage();
  let recommended: StyleId | undefined;

  function choose(id: StyleId) {
    heading.textContent = id === recommended ? styleText.suggested(id) : styleText.heading();
    copy.textContent = styleExample[id]();
    const [label, run] = firstAction(id, actions);
    const primary = button(label, 'style-start', run, 'arrow');
    primary.setAttribute('aria-label', label + ' · ' + styleTitle(id, lang));
    const story = button(
      styleText.example(),
      'style-more',
      () => actions.openStory(stylesPath(lang, id)),
      'external',
    );
    controls.replaceChildren(primary, story);
    if (actions.sync) controls.append(button(styleText.sync(), 'style-sync', actions.sync, 'cloud'));
  }

  // 例の切り替え自体では設定を変えず、公式ページにもアクセスしない。
  selector.addEventListener('change', () => {
    if (isStyleId(selector.value)) choose(selector.value);
  });
  box.append(selector, copy, devices, controls);
  panel.append(heading, box);

  let previous: string | undefined;
  function update(goals: Goal[], skipped: boolean) {
    panel.hidden = skipped;
    if (skipped) panel.open = false;
    const key = goals.join(',');
    if (key === previous) return;
    previous = key;
    const suggested = recommendedStyles(goals);
    recommended = suggested[0];
    const options = [...new Set([...suggested, ...styleIds])];
    selector.replaceChildren(
      ...options.map((id) => {
        const option = el('option', '', styleTitle(id, lang));
        option.value = id;
        return option;
      }),
    );
    choose(options[0]);
  }
  return { panel, update };
}
