import type { Language } from '../lib/i18n';

const storageKey = 'truefav-site-analytics-v1';
type Choice = 'allow' | 'decline';

// アプリの表示設定を参照せず、開いた紹介ページ・ガイドの言語に合わせる。
const labels = {
  ja: {
    settings: 'アクセス解析の設定',
    text: '同意した場合のみ、紹介ページ・ガイド・活用スタイルの閲覧と、デモやストアへのリンクのクリックを Google Analytics に送信します。Cloudflareが配信する計測用ページで、このページ限りの一時IDを使います。アプリの利用、検索語、保存内容は対象外です。広告には使いません。選択はこのブラウザに保存します。',
    allow: '同意する',
    decline: '同意しない',
    close: '閉じる',
    error: '設定を保存できないため、このページでは解析をオフにしました。',
  },
  en: {
    settings: 'Analytics settings',
    text: 'With your consent, we send views of the About page, guide and use cases, plus clicks on demo and store links, to Google Analytics. Cloudflare hosts the isolated analytics page, which uses a temporary ID for this page view only. We exclude app activity, searches and saved content. We don’t use this data for ads. We save your choice in this browser.',
    allow: 'Allow',
    decline: 'Decline',
    close: 'Close',
    error: 'We couldn’t save your choice. Analytics is off for this page.',
  },
  ko: {
    settings: '방문 통계 설정',
    text: '동의하시면 소개 페이지, 가이드, 활용 사례의 조회 기록과 데모 및 스토어 링크 클릭 기록을 Google Analytics로 전송합니다. Cloudflare가 제공하는 별도 분석 페이지에서 이 페이지에만 유효한 임시 ID를 사용합니다. 앱 사용 기록, 검색어, 저장한 내용은 제외합니다. 광고에는 사용하지 않습니다. 선택은 이 브라우저에 저장됩니다.',
    allow: '동의',
    decline: '동의 안 함',
    close: '닫기',
    error: '설정을 저장할 수 없어 이 페이지에서 통계 수집을 껐습니다.',
  },
  'zh-CN': {
    settings: '访问统计设置',
    text: '仅在你同意后，我们才会将介绍页、指南和使用示例的浏览记录，以及演示和商店链接的点击记录发送给 Google Analytics。Cloudflare 提供独立的统计页面，使用仅在本次浏览该页时有效的临时 ID。统计范围不包括应用使用情况、搜索词和保存的内容。数据不会用于广告。你的选择会保存在此浏览器中。',
    allow: '同意',
    decline: '不同意',
    close: '关闭',
    error: '无法保存设置，已关闭本页的访问统计。',
  },
  'zh-TW': {
    settings: '瀏覽統計設定',
    text: '經你同意後，我們才會將介紹頁、指南和使用範例的瀏覽紀錄，以及示範和商店連結的點擊紀錄傳送給 Google Analytics。Cloudflare 提供獨立的統計頁面，使用僅在本次瀏覽該頁時有效的暫時 ID。統計範圍不含應用程式使用情形、搜尋字詞和儲存的內容。資料不會用於廣告。你的選擇會儲存在此瀏覽器中。',
    allow: '同意',
    decline: '不同意',
    close: '關閉',
    error: '無法儲存設定，已關閉本頁的瀏覽統計。',
  },
} satisfies Record<Language, Record<string, string>>;

function readChoice() {
  try {
    const value = localStorage.getItem(storageKey);
    if (value === 'allow' || value === 'decline') return value;
  } catch {
    // 保存領域を読めないときも、同意済みとは扱わない。
  }
  return null;
}

function button(id: string, text: string) {
  const element = document.createElement('button');
  element.type = 'button';
  element.id = 'analytics-' + id;
  element.textContent = text;
  return element;
}

export function setupAnalyticsChoice(onChange: (allowed: boolean) => void) {
  const footer = document.querySelector('footer');
  const policy = footer?.querySelector<HTMLAnchorElement>('a[href*="privacy.html#privacy"]');
  const intro = document.querySelector('main > .intro, main > .hero > .privacy-note');
  if (!footer || !policy || !intro) return;

  const lang = document.documentElement.lang as Language;
  const copy = Object.hasOwn(labels, lang) ? labels[lang] : labels.en;
  const panel = document.createElement('div');
  panel.id = 'analytics-choice';
  panel.tabIndex = -1;
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-labelledby', 'analytics-title');
  const explanation = document.createElement('div');
  const title = document.createElement('strong');
  title.id = 'analytics-title';
  title.textContent = copy.settings;
  const message = document.createElement('p');
  const privacy = policy.cloneNode(true) as HTMLAnchorElement;
  privacy.id = 'analytics-privacy';
  message.append(copy.text, ' ', privacy);
  const error = document.createElement('div');
  error.setAttribute('role', 'alert');
  explanation.append(title, message, error);

  const actions = document.createElement('div');
  actions.id = 'analytics-actions';
  const decline = button('decline', copy.decline);
  const allow = button('allow', copy.allow);
  actions.append(decline, allow);
  const close = button('close', '×');
  close.setAttribute('aria-label', copy.close);
  panel.append(explanation, actions, close);
  intro.after(panel);
  const settings = button('settings', copy.settings);
  settings.setAttribute('aria-controls', panel.id);
  policy.after(settings);

  // 初回は本文の一部として表示し、フッターからはその場で変更できるようにする。
  settings.onclick = () => {
    footer.before(panel);
    panel.hidden = false;
    panel.focus();
  };
  function hide() {
    const restore = panel.nextElementSibling === footer && panel.contains(document.activeElement);
    panel.hidden = true;
    if (restore) settings.focus();
  }
  close.onclick = hide;
  panel.onkeydown = (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    hide();
  };

  function apply(choice: Choice | null) {
    error.textContent = '';
    allow.setAttribute('aria-pressed', String(choice === 'allow'));
    decline.setAttribute('aria-pressed', String(choice === 'decline'));
    if (choice) hide();
    else panel.hidden = false;
    onChange(choice === 'allow');
  }

  function save(choice: Choice) {
    try {
      localStorage.setItem(storageKey, choice);
    } catch {
      // 容量不足でも、以前の同意を取り消せるようにする。
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // 保存領域自体が使えない場合もこのページの計測は止める。
      }
      apply(null);
      error.textContent = copy.error;
      return;
    }
    apply(choice);
  }
  allow.onclick = () => save('allow');
  decline.onclick = () => save('decline');
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey || event.key === null) apply(readChoice());
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) apply(readChoice());
  });
  apply(readChoice());
}
