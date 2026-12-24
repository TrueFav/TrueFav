import { webext } from './extension';
import { translations } from './translations';

export const languages = {
  ja: '日本語',
  en: 'English',
  ko: '한국어',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
} as const;
export type Language = keyof typeof languages;
const column = { ko: 0, 'zh-CN': 1, 'zh-TW': 2 } as const;

function knownLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(languages, value);
}

export function browserLanguage(value: string): Language {
  const tag = value.toLowerCase().replaceAll('_', '-');
  if (/^zh(-|$)/.test(tag)) return /-(hant|tw|hk|mo)(-|$)/.test(tag) ? 'zh-TW' : 'zh-CN';
  if (/^ko(-|$)/.test(tag)) return 'ko';
  // 表示言語を指定していない場合、未対応の言語では英語のガイドに合わせる。
  return !tag || /^ja(-|$)/.test(tag) ? 'ja' : 'en';
}

export const languageKey = 'truefav-language';

function detectLanguage(): Language {
  // 設定を読み取るのは TrueFav 自身の画面だけ。拡張が動く外部サイトの保存領域には触れない。
  const chromeLanguage = typeof webext() !== 'undefined' && webext().i18n?.getUILanguage?.();
  const ui =
    typeof document !== 'undefined' &&
    typeof location !== 'undefined' &&
    (/^(?:chrome|moz|safari-web)-extension:$/.test(location.protocol) ||
      (document.getElementById('app') && !(typeof webext() !== 'undefined' && webext().runtime?.id)));

  if (ui) {
    try {
      const query = new URLSearchParams(location.search);

      // デモでは表示言語を URL で試せる。普段の設定は書き換えない。
      if (query.get('demo') === '1' || document.documentElement.dataset.demo === 'true') {
        const requested = query.get('lang');
        if (knownLanguage(requested)) return requested;
      }

      const saved = localStorage.getItem(languageKey);
      if (knownLanguage(saved)) return saved;
    } catch {
      /* 保存領域が使えないときはブラウザの言語を使う。 */
    }
  }

  const locale = chromeLanguage || (ui && navigator.language);
  return locale ? browserLanguage(locale) : 'ja';
}

let language = detectLanguage();

export function currentLanguage() {
  return language;
}

export function setLanguage(value: unknown) {
  if (knownLanguage(value)) language = value;
}

// OS専用の語句はそのビルドだけに同梱する。共通の画面と同じ言語・置換規則を使う。
export function translator(extra?: typeof translations) {
  return (ja: string, en: string, ...args: unknown[]): string => {
    const phrase =
      language === 'ja'
        ? ja
        : language === 'en'
          ? en
          : ((extra?.[en] ?? translations[en])?.[column[language]] ?? en);
    return args.length ? phrase.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)])) : phrase;
  };
}
export const uiText = translator();

export function applicationName() {
  return uiText('TrueFav — いいねとメモとブックマーク', 'TrueFav — Likes, notes and bookmarks');
}
