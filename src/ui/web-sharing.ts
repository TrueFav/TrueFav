import { articles } from '../integrations/articles';
import { uiText } from '../lib/i18n';
import { shortcutInstallUrl, shortcutPrefix } from '../lib/web-share';
import { action, toast } from './dialogs';
import { button, el, helpPath } from './elements';
import { isDemo, web } from './library-state';

// ブラウザから届くインストールの案内は、設定画面でボタンが押されるまで取っておく。
let installPrompt: (Event & { prompt(): Promise<void> }) | undefined;
if (web && !isDemo)
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event as typeof installPrompt;
  });

export function webSharing(panel: HTMLElement) {
  panel.append(
    el('h3', 'panel-title', uiText('スマホからリンクを保存', 'Save links from your phone')),
    el(
      'p',
      'panel-description',
      uiText(
        '共有したURLを確認し、必要ならメモを添えて「保存する」を押します。共有先に表示されない場合は「URLを追加」に貼り付けられます。',
        'Check the shared URL, add a note if you like and tap Save. You can also paste a link in Add URL.',
      ),
    ),
  );

  // iPadのデスクトップ表示も考慮する。判別できない環境にも手動の作成手順は表示する。
  const appleMobile =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = androidGuide();
  const ios = iosGuide(appleMobile);
  if (appleMobile) panel.append(ios, android);
  else panel.append(android, ios);
  if (articles.capture)
    panel.append(
      el(
        'p',
        'panel-description',
        uiText(
          'SNSの操作に連動した保存と記事本文の取り込みはChrome拡張で設定できます。',
          'Use the Chrome extension for social actions and article capture.',
        ),
      ),
    );
}

function androidGuide() {
  const android = el('section', 'sharing-guide');
  const test = el(
    'a',
    'button primary small android-test',
    uiText('クローズドテストの参加手順', 'How to join the closed test'),
  );
  test.href = helpPath('about') + '#android-test';
  test.target = '_blank';
  test.rel = 'noopener noreferrer';
  android.append(
    el('h4', '', uiText('Android・PC', 'Android and desktop')),
    el(
      'p',
      '',
      uiText(
        'Android版のテスターを募集中です。ホーム画面のウィジェットで「今日のメモ」を試せます。',
        'Help test the Android app. Try today’s note in a home screen widget.',
      ),
    ),
    test,
    el(
      'p',
      'web-install',
      uiText(
        'Web版を使う場合は、Chromeのメニューからインストールして一度開きます。ほかのアプリで「共有」を押し、TrueFavを選んでください。',
        'To use the web app, install it from the Chrome menu and open it once. In another app, tap Share and choose TrueFav.',
      ),
    ),
  );

  if (installPrompt) {
    const install = button(
      uiText('Web版をインストール', 'Install the web app'),
      'button secondary small',
      () =>
        void action(async () => {
          const prompt = installPrompt;
          if (!prompt) return;
          installPrompt = undefined;
          install.remove();
          await prompt.prompt();
        }),
      'download',
    );
    android.append(install);
  }
  return android;
}

function iosGuide(appleMobile: boolean) {
  const ios = el('section', 'sharing-guide shortcut-guide');
  const heading = el('h4', '', uiText('iPhone・iPad', 'iPhone and iPad'));
  ios.append(heading);
  // 端末判定は案内順と端末固有の操作にだけ使う。PCからも配布リンクを渡せるようにする。
  const shortcut = document.querySelector<HTMLMetaElement>('meta[name="truefav-ios-shortcut"]');
  const installUrl = shortcutInstallUrl(location.href, shortcut?.content);
  if (installUrl && !isDemo) {
    appendShortcutInstall(ios, heading, installUrl, appleMobile, shortcut?.dataset.qr);
  } else if (installUrl) {
    const setup = el('a', 'text-link', uiText('スマホから保存', 'Save from phone'));
    setup.href = './index.html#phone-setup';
    ios.append(setup);
  } else {
    manualShortcutSetup(ios, appleMobile);
  }

  ios.append(
    shortcutTest(appleMobile),
    el(
      'p',
      'field-hint',
      uiText(
        'Safariの共有メニューからホーム画面にも追加できます。ショートカットはブラウザで開くため、保存する場所をそろえるか同じ保存先に接続してください。',
        'You can also add TrueFav to your Home Screen from Safari. Shortcuts opens the browser. Use the same browser or connect both to the same storage.',
      ),
    ),
  );
  return ios;
}

function shortcutField(url: string) {
  const address = el('input', 'text-input');
  address.readOnly = true;
  address.value = url;
  address.setAttribute('aria-label', uiText('ショートカット用のURL', 'Shortcut URL'));
  return address;
}

// 手動設定では表示中のURL欄を選ぶ。配布用リンクはコピーを許可されなかったときだけ欄を作る。
function copyShortcutUrl(url: string, field?: HTMLInputElement) {
  const copy = button(
    field
      ? uiText('設定用URLをコピー', 'Copy setup URL')
      : uiText('追加リンクをコピー', 'Copy shortcut link'),
    field ? 'button primary small' : 'button secondary small',
    async () => {
      try {
        await navigator.clipboard.writeText(url);
        toast(uiText('コピーしました', 'Copied'));
      } catch {
        const address = field ?? shortcutField(url);
        if (!field) copy.replaceWith(address);
        address.focus();
        address.select();
        toast(uiText('選択したURLをコピーしてください', 'Copy the selected URL'));
      }
    },
    'link',
  );
  return copy;
}

function appendShortcutInstall(
  ios: HTMLElement,
  heading: HTMLElement,
  installUrl: string,
  appleMobile: boolean,
  png?: string,
) {
  const install = el('a', 'button primary small', uiText('「TrueFavに保存」を追加', 'Get Save to TrueFav'));
  install.href = installUrl;
  install.rel = 'noopener noreferrer';
  install.target = '_blank';
  const actions = el('div', 'shortcut-actions shortcut-install');
  actions.append(install);
  if (!appleMobile) actions.append(copyShortcutUrl(installUrl));

  const introduction = el('div');
  introduction.append(
    el(
      'p',
      '',
      uiText(
        'iPhone・iPadで下のリンクを開き、ショートカットを追加します。次からは共有メニューで「TrueFavに保存」を選べます。',
        'Open the link on your iPhone or iPad and add the shortcut. Then choose Save to TrueFav from the share sheet.',
      ),
    ),
    actions,
  );

  // 公式配布に同梱した画像だけを使い、表示時にiCloudや外部の生成サービスに接続しない。
  if (!appleMobile && png && /^[A-Za-z0-9+/]+={0,2}$/.test(png)) {
    const pair = el('div', 'shortcut-pair');
    const qr = el('figure', 'shortcut-qr');
    const image = el('img');
    image.alt = '';
    image.width = image.height = 180;
    image.src = 'data:image/png;base64,' + png;
    qr.append(
      image,
      el('figcaption', '', uiText('iPhone・iPadでスキャン', 'Scan with your iPhone or iPad camera')),
    );
    introduction.prepend(heading);
    pair.append(introduction, qr);
    ios.append(pair);
  } else ios.append(introduction);
}

// 配布用ショートカットの保存先は公式サイト固定。独自の設置先ではそのURLで作成する。
function manualShortcutSetup(ios: HTMLElement, appleMobile: boolean) {
  // リンクだけでも文章付きでも同じ手順で受け取る。現在のページのクエリや共有内容はコピーしない。
  const prefix = shortcutPrefix(location.href, true);
  const address = shortcutField(prefix);
  address.addEventListener('focus', () => address.select());
  const controls = el('div', 'shortcut-actions');
  controls.append(copyShortcutUrl(prefix, address));
  if (appleMobile && !isDemo) {
    const create = el('a', 'button secondary small', uiText('新規作成を開く', 'Open shortcut editor'));
    create.href = 'shortcuts://create-shortcut';
    controls.append(create);
  }

  ios.append(
    el(
      'p',
      '',
      uiText(
        'リンクだけでも、リンク1件を含む文章でも、同じショートカットで保存できます。まず設定用URLをコピーします。',
        'One shortcut handles links and text with a single link. Copy the setup URL first.',
      ),
    ),
    address,
    controls,
  );
  const steps = el('ol');
  const step = (label: string) => {
    const item = el('li', '', label);
    steps.append(item);
    return item;
  };
  step(
    uiText(
      '「ショートカット」の「＋」で「TrueFavに保存」を作ります。「詳細」で「共有シートに表示」をオンにします。',
      'In Shortcuts, tap + and name it “Save to TrueFav”. In Details, turn on Show in Share Sheet.',
    ),
  );
  step(
    uiText(
      '先頭の「すべて」をタップし、URLとテキストだけを選びます。入力がない場合は「停止して応答」を選びます。',
      'Tap Any at the top and select only URLs and Text. For no input, choose Stop and Respond.',
    ),
  );
  step(
    uiText(
      '「URLエンコード」で「ショートカットの入力」全体を1回だけ変換します。',
      'Use URL Encode once on the entire Shortcut Input.',
    ),
  );
  const textStep = step(
    uiText(
      '「テキスト」に設定用URLを貼ります。最後の「=」の直後で「変数を選択」を押し、「URLエンコード」の下の青い変数を選びます。空白や改行は不要です。',
      'Paste the setup URL into Text. Just after the last =, tap Select Variable and choose the blue result below URL Encode. Leave no spaces or line breaks.',
    ),
  );
  const example = el('div', 'shortcut-example');
  example.setAttribute('aria-hidden', 'true');
  example.append(
    el('code', '', '…#share=&text='),
    el('span', '', uiText('URLエンコードの結果', 'URL Encode result')),
  );
  textStep.append(example);
  step(
    uiText(
      '「URLを開く」にそのテキストを渡します。以降は共有メニューの「TrueFavに保存」から開けます。',
      'Pass the text to Open URLs. Next time, choose Save to TrueFav from the share sheet.',
    ),
  );

  ios.append(steps);
}

function shortcutTest(appleMobile: boolean) {
  const test = el('div', 'shortcut-test');
  const manual = uiText(
    'ブラウザで開いたページの共有メニューから試せます。公開の使い方ガイドで「TrueFavに保存」を選び、URLが表示されたらキャンセルしてください。',
    'Open the public guide in your browser and share it to Save to TrueFav. Check that the URL appears, then cancel.',
  );
  if (appleMobile && !isDemo && typeof navigator.share === 'function') {
    // 開いている画面のURLやカードではなく、公開の使い方ガイドだけを本人の操作で渡す。
    const hint = el(
      'p',
      '',
      uiText(
        '共有先で「TrueFavに保存」を選びます。使い方ガイドのURLと、文章付きの場合は「A+B & #1」が表示されたら、保存せずキャンセルしてください。',
        'Choose Save to TrueFav. Check for the guide URL and, in the text test, “A+B & #1”. Tap Cancel to finish without saving.',
      ),
    );
    hint.setAttribute('role', 'status');
    const actions = el('div', 'shortcut-actions');
    const url = new URL(helpPath('guide') + '#mobile', 'https://truefav.github.io/').href;
    async function tryShare(data: ShareData) {
      try {
        await navigator.share(data);
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        hint.textContent = manual;
        actions.remove();
      }
    }
    actions.append(
      button(uiText('共有メニューで試す', 'Test in Share Sheet'), 'button secondary small', () =>
        tryShare({ url }),
      ),
      button(uiText('文章付きで試す', 'Test with text'), 'button secondary small', () =>
        tryShare({ text: 'A+B & #1\n' + url }),
      ),
    );
    test.append(hint, actions);
  } else test.append(el('p', '', manual));
  return test;
}
