import { currentLanguage, languageKey, languages, uiText } from '../lib/i18n';
import { toast } from './dialogs';
import { el } from './elements';

export function displayLanguage(options: { demo?: boolean; save?: (next: string) => Promise<void> } = {}) {
  const row = el('label', 'language-selector');
  const select = el('select');
  select.id = languageKey;

  for (const [value, name] of Object.entries(languages)) {
    const option = el('option', '', name);
    option.value = value;
    option.lang = value;
    select.append(option);
  }
  select.value = currentLanguage();

  select.addEventListener('change', async () => {
    const value = select.value;
    if (value === currentLanguage()) return;

    // デモの言語はURLにだけ反映し、普段使う言語設定を変えない。
    if (options.demo) {
      const url = new URL(location.href);
      url.searchParams.set('lang', value);
      location.replace(url.href);
      return;
    }

    select.disabled = true;
    try {
      localStorage.setItem(languageKey, value);
      await options.save?.(value);
      location.reload();
    } catch {
      select.disabled = false;
      select.value = currentLanguage();
      try {
        localStorage.setItem(languageKey, currentLanguage());
      } catch {
        // 保存領域が使えない場合は画面の選択だけを元に戻す。
      }
      toast(uiText('表示言語を変更できませんでした。', 'Could not change the display language.'));
    }
  });

  row.append(el('span', '', uiText('表示言語 / Language', 'Language / 表示言語')), select);
  return row;
}
