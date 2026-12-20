import { webext } from '../lib/extension';
import { currentLanguage, languageKey, languages, uiText } from '../lib/i18n';
import { toast } from './dialogs';
import { el, helpPath, icon } from './elements';
import { isDemo, standaloneDemo, web } from './library-state';

export function languageSelector() {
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
    if (isDemo) {
      const url = new URL(location.href);
      url.searchParams.set('lang', value);
      location.replace(url.href);
      return;
    }

    select.disabled = true;
    try {
      localStorage.setItem(languageKey, value);
      // 拡張版では、別サイトで開く保存画面でも同じ言語を使えるようにする。
      if (!web) await webext().storage.local.set({ [languageKey]: value });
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

let embeddedPolicyUrl: string | undefined;

export function policyLinks(privacyOnly = false) {
  const links = el('div', 'policy-links');

  // 単体デモには別ファイルの privacy.html がないため、埋め込んだ文書から一度だけURLを作る。
  const embedded = document.querySelector<HTMLTemplateElement>('#truefav-policies');
  if (standaloneDemo && embedded) {
    embeddedPolicyUrl ??= URL.createObjectURL(
      new Blob([embedded.content.textContent ?? ''], { type: 'text/html;charset=utf-8' }),
    );
  }

  const add = (section: string, label: string, url?: string) => {
    const link = el('a', '', label);
    const lang = section === 'about' || section === 'privacy' ? currentLanguage() : 'ja';
    const suffix = section === 'privacy' && lang !== 'ja' ? '-' + lang : '';
    link.href = url ?? (embeddedPolicyUrl ?? './privacy.html') + '#' + section + suffix;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.hreflang = lang;
    link.append(icon('external'));
    links.append(link);
  };

  add('privacy', uiText('プライバシーポリシー', 'Privacy policy'));
  if (!privacyOnly) {
    if (web) {
      add('about', uiText('TrueFavについて', 'About TrueFav'), helpPath('about'));
      add('support', uiText('開発を支援する', 'Support development (Japanese)'), './about/#support');
    }
    add('continuity', uiText('保守方針とデータ移行', 'Maintenance and data migration (Japanese)'));
    add('license', uiText('ライセンス', 'Licenses (Japanese)'));
    add(
      'source',
      uiText('GitHubでソースコードを公開中', 'Public source code on GitHub'),
      'https://github.com/TrueFav/TrueFav',
    );
  }
  return links;
}
