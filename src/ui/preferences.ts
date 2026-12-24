import { webext } from '../lib/extension';
import { currentLanguage, languageKey, uiText } from '../lib/i18n';
import { displayLanguage } from './display-language';
import { el, helpPath, icon } from './elements';
import { isDemo, standaloneDemo, web } from './library-state';

export function languageSelector() {
  return displayLanguage({
    demo: isDemo,
    // 拡張では別サイトの保存画面にも反映する。
    save: web
      ? undefined
      : async (value) => {
          await webext().storage.local.set({ [languageKey]: value });
        },
  });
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
