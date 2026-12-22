import { UserError } from '../lib/user-error';
import { articles } from '../integrations/articles';
import { hasCaptureAdapter } from '../integrations/available';

import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import { getCaptureActions, setCaptureActions, updateSettings } from '../lib/client';
import { isManualOnlyUrl } from '../lib/domain-tags';
import {
  captureActions,
  captureOrigins,
  instanceOrigin,
  socialInfo,
  supportedActions,
  type CaptureService,
  type InstanceNetwork,
  type SocialAction,
} from '../lib/social';
import { restoreSocialSites, setSocialSite, socialStartKey } from '../lib/social-sites';
import { diagnoseSocialSite } from '../lib/social-diagnostics';
import type { Settings } from '../lib/types';
import { shortcutInstallUrl, shortcutPrefix } from '../lib/web-share';
import { action, toast } from './dialogs';
import { button, el, helpPath } from './elements';
import { isDemo, library, web } from './library-state';
import { showSocialStatus, socialCheckBar } from './social-diagnostics';

// ブラウザから届くインストールの案内は、設定画面でボタンが押されるまで取っておく。
let installPrompt: (Event & { prompt(): Promise<void> }) | undefined;
if (web && !isDemo)
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event as typeof installPrompt;
  });

export function switchRow(
  label: string,
  description: string,
  key: keyof Settings,
  syncPair?: (saving: boolean) => void,
): HTMLElement {
  const row = el('label', 'setting-row');
  const wording = el('span');
  wording.append(el('strong', '', label), el('small', '', description));

  const input = el('input', 'switch');
  input.type = 'checkbox';
  input.checked = library.settings[key];

  input.addEventListener(
    'change',
    () =>
      void action(async () => {
        input.disabled = true;
        syncPair?.(true);
        try {
          const changes: Partial<Settings> = { [key]: input.checked };
          // 即時保存へ切り替える操作でだけ編集欄もオフにし、両方を一度に通知する。
          if (key === 'confirmBeforeSave' && !input.checked) changes.tagPromptEnabled = false;
          if (isDemo) library.settings = { ...library.settings, ...changes };
          else library.settings = await updateSettings(changes);
          toast(
            isDemo
              ? uiText('デモの設定を変更しました', 'Demo settings changed')
              : uiText('設定を保存しました', 'Settings saved'),
          );
        } catch (error) {
          input.checked = library.settings[key];
          throw error;
        } finally {
          input.disabled = false;
          syncPair?.(false);
        }
      }),
  );

  row.append(wording, input);
  return row;
}

const socialDescriptions: Record<CaptureService, string> = {
  x: uiText(
    '表示中の投稿から本文、投稿者、画像のURLなどを保存します。',
    'Save text, author and image URLs from the visible post.',
  ),
  pixiv: uiText('作品名、作者、タグを保存します。', 'Save the title, creator and tags.'),
  youtube: uiText(
    '動画のURLとタイトルを保存します。再生ページでチャンネルのリンクを右クリックすると、投稿者を登録できます。',
    'Save the video URL and title. Right-click a channel link on the video page to set the creator.',
  ),
  bluesky: uiText(
    'ログインなしで表示できるBlueskyの投稿から本文、投稿者、投稿日時を取得します。',
    'Get text, author and date from Bluesky posts visible without signing in.',
  ),
  misskey: uiText(
    '「パブリック」「ホーム」でログインなしに読めるノートの本文、投稿者、投稿日時を取得します。',
    'Get text, author and date from Public and Home notes available without signing in.',
  ),
  instagram: uiText(
    '投稿やリールのURLを手動で保存します。再生時にInstagramから投稿を読み込みます。',
    'Save post and reel URLs manually. Playback loads content from Instagram.',
  ),
  tiktok: uiText('動画や写真のURLと操作の種類を記録します。', 'Save the video or photo URL and action type.'),
  niconico: uiText(
    '視聴ページから動画のURL、タイトル、投稿者名と検索用のタグを保存します。再訪時に不足している投稿者情報を補います。',
    'Save the video URL, title, creator and searchable tags. Reopen to fill in missing creator details.',
  ),
  seiga: uiText(
    '個別ページからイラストのURL、タイトル、投稿者名と検索用のタグを保存します。再訪時に不足している投稿者情報を補います。',
    'Save the illustration URL, title, creator and searchable tags. Reopen to fill in missing creator details.',
  ),
  mastodon: uiText(
    'ログインなしに読める公開・未収載の投稿は本文、投稿者、投稿日時も取得します。',
    'Get text, author and date from public and unlisted posts available without signing in.',
  ),
  threads: uiText('投稿のURLを手動で保存します。', 'Save post URLs manually.'),
  reddit: uiText('投稿のURLを手動で保存します。', 'Save post URLs manually.'),
};

// デモで切り替えた連携先や操作は、ページを再読み込みするまで保持する。
const demoSites = new Map<string, boolean>();
const demoActions = new Map<string, SocialAction[]>();

// リンクだけでも文章付きでも同じ手順で受け取る。現在のページのクエリや共有内容はコピーしない。
function shortcutAddress() {
  const prefix = shortcutPrefix(location.href, true);
  const address = el('input', 'text-input');
  address.readOnly = true;
  address.value = prefix;
  address.setAttribute('aria-label', uiText('ショートカット用のURL', 'Shortcut URL'));
  address.addEventListener('focus', () => address.select());

  const copy = button(
    uiText('設定用URLをコピー', 'Copy setup URL'),
    'button primary small',
    async () => {
      try {
        await navigator.clipboard.writeText(prefix);
        toast(uiText('コピーしました', 'Copied'));
      } catch {
        address.focus();
        address.select();
        toast(uiText('選択したURLをコピーしてください', 'Copy the selected URL'));
      }
    },
    'link',
  );
  return { address, copy };
}

// 配布用ショートカットの保存先は公式サイト固定。独自の設置先ではそのURLで作成する。
function manualShortcutSetup(ios: HTMLElement, appleMobile: boolean) {
  const { address, copy } = shortcutAddress();
  const controls = el('div', 'shortcut-actions');
  controls.append(copy);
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

  const android = el('section', 'sharing-guide');
  android.append(
    el('h4', '', uiText('Android・PC', 'Android and desktop')),
    el(
      'p',
      '',
      uiText(
        'ChromeのメニューからTrueFavをインストールして一度開きます。ほかのアプリで「共有」を押し、TrueFavを選んでください。',
        'Install TrueFav from the Chrome menu and open it once. In another app, tap Share and choose TrueFav.',
      ),
    ),
  );

  if (installPrompt) {
    const install = button(
      uiText('TrueFavをインストール', 'Install TrueFav'),
      'button primary small',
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

  // iPadのデスクトップ表示も考慮する。判別できない環境にも手動の作成手順は表示する。
  const appleMobile =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const ios = el('section', 'sharing-guide shortcut-guide');
  const heading = el('h4', '', uiText('iPhone・iPad', 'iPhone and iPad'));
  ios.append(heading);
  // 端末判定は案内順と端末固有の操作にだけ使う。PCからも配布リンクを渡せるようにする。
  const shortcut = document.querySelector<HTMLMetaElement>('meta[name="truefav-ios-shortcut"]');
  const installUrl = shortcutInstallUrl(location.href, shortcut?.content);
  if (installUrl && !isDemo) {
    const install = el('a', 'button primary small', uiText('「TrueFavに保存」を追加', 'Get Save to TrueFav'));
    install.href = installUrl;
    install.rel = 'noopener noreferrer';
    install.target = '_blank';
    const actions = el('div', 'shortcut-actions shortcut-install');
    actions.append(install);
    if (!appleMobile) {
      const copy = button(
        uiText('追加リンクをコピー', 'Copy shortcut link'),
        'button secondary small',
        async () => {
          try {
            await navigator.clipboard.writeText(installUrl);
            toast(uiText('コピーしました', 'Copied'));
          } catch {
            // コピーが許可されない場合も、手動で転送できるようにする。
            const link = el('input', 'text-input');
            link.readOnly = true;
            link.value = installUrl;
            link.setAttribute('aria-label', uiText('ショートカット用のURL', 'Shortcut URL'));
            copy.replaceWith(link);
            link.focus();
            link.select();
            toast(uiText('選択したURLをコピーしてください', 'Copy the selected URL'));
          }
        },
        'link',
      );
      actions.append(copy);
    }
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
    const png = shortcut?.dataset.qr;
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
  } else if (installUrl) {
    const setup = el('a', 'text-link', uiText('スマホから保存', 'Save from phone'));
    setup.href = './index.html#phone-setup';
    ios.append(setup);
  } else {
    manualShortcutSetup(ios, appleMobile);
  }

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

  ios.append(
    test,
    el(
      'p',
      'field-hint',
      uiText(
        'Safariの共有メニューからホーム画面にも追加できます。ショートカットはブラウザで開くため、保存する場所をそろえるか同じ保存先に接続してください。',
        'You can also add TrueFav to your Home Screen from Safari. Shortcuts opens the browser. Use the same browser or connect both to the same storage.',
      ),
    ),
  );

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

export function socialSettings(panel: HTMLElement) {
  // 詳細設定へ進んだ後は、ほかのタブにある初回案内でも選択を上書きさせない。
  if (!web && !isDemo)
    void webext()
      ?.storage?.local?.remove(socialStartKey)
      .catch(() => {});
  const confirm = switchRow(
    uiText('保存前に内容を確認', 'Review before saving'),
    uiText(
      'SNS連携、右クリック、ショートカットで保存する前に、マイタグやメモを付けられます。「保存する」を押すまで記録・同期しません。オフでも画像候補があるときなどは確認画面が開きます。',
      'Add tags or notes before saving from social actions, the context menu or a shortcut. Nothing is saved or synced until you click Save. Even when off, some saves still ask for confirmation, for example when a thumbnail is available.',
    ),
    'confirmBeforeSave',
    syncSaveMode,
  );
  const after = switchRow(
    uiText('即時保存後に編集欄を表示', 'Show editor after saving'),
    uiText(
      'オフのときは保存の通知だけを表示します。オンにすると編集欄が開き、投稿者名、本文、メモ、タグの変更を自動保存します。',
      'When off, only a save notification appears. Turn this on to edit the author, text, notes and tags after saving. Changes are saved automatically.',
    ),
    'tagPromptEnabled',
    syncSaveMode,
  );

  const mode = confirm.querySelector('input')!;
  const editor = after.querySelector('input')!;
  // 保存中の二重操作を防ぎ、失敗した場合も保存済みの組み合わせに戻す。
  function syncSaveMode(saving: boolean) {
    mode.disabled = editor.disabled = saving;
    if (saving) return;
    mode.checked = library.settings.confirmBeforeSave;
    editor.checked = library.settings.tagPromptEnabled;
    after.hidden = mode.checked;
  }
  syncSaveMode(false);

  panel.append(
    confirm,
    after,
    el('h3', 'panel-title', uiText('保存のきっかけにする操作', 'Actions that save items')),
    el(
      'p',
      'panel-description',
      uiText(
        '使うサービスと操作を端末ごとに選べます。保存の確認前に、ページやサービスの公開情報から入力候補を取得します。過去の一覧は読み込みません。',
        'Choose sites and actions for this device. TrueFav may read the page and public information from the service before you confirm. It won’t import past activity.',
      ),
    ),
    el(
      'p',
      'social-policy',
      uiText(
        '利用規約でデータ収集が厳しく制限されているサービスでは、自動取得する項目を絞っています。たとえば、InstagramやRedditでは投稿者名や本文をページから読み取りません。空欄は手入力できます。',
        'Sites with stricter data collection terms have fewer automatic fields. For example, TrueFav skips author names and post text on Instagram and Reddit. You can fill them in manually.',
      ),
    ),
  );

  const sites = el('div', 'social-sites');
  const inputs = new Map<string, HTMLInputElement>();
  const diagnostics = !isDemo && !web && !!webext()?.runtime?.id;
  const checks: (() => Promise<void>)[] = [];
  if (diagnostics) panel.append(socialCheckBar(checks));
  // 登録済みサイトの一覧は一度だけ取得し、各行の初期表示と追加サーバーの確認で共用する。
  const registrations =
    isDemo || typeof webext() === 'undefined' || !webext().runtime?.id
      ? Promise.resolve([])
      : restoreSocialSites();
  const connected = async (origin: string) => (await registrations).some((site) => site.origin === origin);

  function addSite(network: CaptureService, origin: string, newlyConnected = false) {
    const { labels } = socialInfo[network];
    const name =
      socialInfo[network].name +
      (network === 'misskey' || network === 'mastodon' ? ' · ' + new URL(origin).hostname : '');

    const row = el('div', 'social-site');
    const heading = el('label', 'setting-row');
    const input = el('input', 'switch');
    input.type = 'checkbox';
    input.disabled = true;
    input.setAttribute('aria-label', name + uiText('と連携', ' integration'));
    inputs.set(origin, input);

    // 連携先ごとに、保存のきっかけにする操作を選べるようにする。
    const choices = el('div', 'social-actions');
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', name + uiText('で保存のきっかけにする操作', ' save actions'));
    const boxes = new Map<SocialAction, HTMLInputElement>();
    const hint = el(
      'small',
      'social-no-actions',
      uiText('保存する操作が選ばれていません。', 'No save actions selected.'),
    );

    const selectedActions = () => [...boxes].filter(([, box]) => box.checked).map(([key]) => key);
    let revision = 0;
    let failedEnable = false;
    const updateHint = async (changed = false, manual = false) => {
      const actions = selectedActions();
      if (!diagnostics) {
        hint.hidden = !input.checked || actions.length > 0;
        return;
      }
      if (input.disabled || [...boxes.values()].some((box) => box.disabled)) return;
      const current = ++revision;
      showSocialStatus(hint, 'checking');
      // すでに開いているタブで新しい設定の受信または監視の開始を待つ。
      if (changed && input.checked && actions.length) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (current !== revision) return;
      }
      const state = await diagnoseSocialSite(
        { origin, network, enabled: input.checked, actions },
        failedEnable,
        manual,
      );
      if (current === revision) showSocialStatus(hint, state);
    };
    if (diagnostics) {
      hint.className = 'social-site-status';
      showSocialStatus(hint, 'checking');
      checks.push(() => updateHint(false, true));
    }

    for (const key of supportedActions(network)) {
      const option = el('label', 'social-action');
      const box = el('input');
      box.type = 'checkbox';
      box.disabled = true;
      box.setAttribute('aria-label', name + uiText('の', ' · ') + labels[key]);
      boxes.set(key, box);

      box.addEventListener(
        'change',
        () =>
          void action(async () => {
            const selected = selectedActions();
            // 選択内容をまとめて保存する間は、同じサイトのほかの操作も変更できないようにする。
            for (const other of boxes.values()) other.disabled = true;
            try {
              if (isDemo) demoActions.set(origin, selected);
              else await setCaptureActions(network, origin, selected);
              toast(
                isDemo
                  ? uiText('デモの設定を変更しました', 'Demo settings changed')
                  : name + uiText('の保存設定を変更しました', ' preferences updated'),
              );
            } catch (error) {
              box.checked = !box.checked;
              throw error;
            } finally {
              for (const other of boxes.values()) other.disabled = false;
              void updateHint(true);
            }
          }),
      );

      option.append(box, el('span', '', labels[key]));
      choices.append(option);
    }

    // Xの連携は共通設定で切り替える。ほかのサービスはサイトごとに登録・解除する。
    input.addEventListener(
      'change',
      () =>
        void action(async () => {
          input.disabled = true;
          const enabled = input.checked;
          failedEnable = false;
          try {
            if (isDemo) demoSites.set(origin, enabled);
            else if (network === 'x') library.settings = await updateSettings({ captureEnabled: enabled });
            else await setSocialSite(origin, enabled, network);
            toast(
              isDemo
                ? uiText('デモの設定を変更しました', 'Demo settings changed')
                : name +
                    (enabled
                      ? uiText('の連携を開始しました', ' enabled')
                      : uiText('の連携を停止しました', ' disabled')),
            );
          } catch (error) {
            input.checked = !enabled;
            failedEnable = enabled && network !== 'x';
            throw error;
          } finally {
            input.disabled = false;
            void updateHint(true);
          }
        }),
    );

    heading.append(el('strong', '', name), input);
    const description = el('p', 'social-description', socialDescriptions[network]);
    if (network === 'misskey' && new URL(origin).hostname === 'misskey.io') {
      const terms = el('a', '', uiText('Misskey.ioの利用規約', 'Misskey.io terms'));
      terms.href = 'https://support.misskey.io/ja/articles/14193143-%E5%88%A9%E7%94%A8%E8%A6%8F%E7%B4%84';
      terms.target = '_blank';
      terms.rel = 'noopener noreferrer';
      description.append(
        el('br'),
        terms,
        uiText(
          'では、個人利用の範囲を超えるデータ収集を禁止し、年間500件以上の収集には事前連絡を求めています。',
          ' prohibit collecting data beyond personal use and require advance contact for 500 or more items per year.',
        ),
      );
    }

    row.append(heading, description, choices, hint);
    sites.append(row);

    // 設定の読み込みで利用者の選択を上書きしないよう、読み終えるまで操作を待つ。
    void action(async () => {
      try {
        const [enabled, selected] = isDemo
          ? [
              demoSites.get(origin) ?? (network === 'x' && library.settings.captureEnabled),
              demoActions.get(origin) ?? captureActions(network),
            ]
          : await Promise.all([
              network === 'x' ? library.settings.captureEnabled : newlyConnected || connected(origin),
              getCaptureActions(network, origin),
            ]);

        input.checked = enabled;
        input.disabled = false;
        for (const [key, box] of boxes) {
          box.checked = selected.includes(key);
          box.disabled = false;
        }
        void updateHint(newlyConnected);
      } catch (error) {
        if (diagnostics) showSocialStatus(hint, 'unknown');
        throw error;
      }
    });
    return input;
  }

  for (const network of Object.keys(captureOrigins) as CaptureService[]) {
    if (hasCaptureAdapter(network) && !isManualOnlyUrl(captureOrigins[network]))
      addSite(network, captureOrigins[network]);
  }

  function instanceForm(network: InstanceNetwork) {
    const name = socialInfo[network].name;
    const form = el('form', network + '-instance');
    const host = el('input', 'text-input');
    host.placeholder =
      network === 'misskey'
        ? uiText('例）misskey.design', 'e.g. misskey.design')
        : uiText('例）mstdn.jp', 'e.g. mstdn.jp');
    host.maxLength = 262;
    host.required = true;
    host.autocomplete = 'off';
    host.spellcheck = false;

    const label = el(
      'label',
      'bookmark-field',
      uiText('ほかの', 'Another ') + name + uiText('サーバー', ' server'),
    );
    label.append(host);
    const add = button(uiText('連携する', 'Connect'), 'button secondary small', undefined, 'plus');
    add.type = 'submit';
    form.append(label, add);
    host.disabled = add.disabled = true;

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (add.disabled) return;
      void action(async () => {
        const origin = instanceOrigin(host.value, network);
        if (!origin)
          throw new UserError(
            name + uiText('サーバーのドメイン名を入力してください。', ' · Enter a server domain.'),
          );

        // 同じサーバーの行があれば重複して登録せず、既存のスイッチに移動する。
        const existing = inputs.get(origin);
        if (existing) {
          existing.focus();
          toast(
            uiText(
              'このサーバーは上の一覧から切り替えられます。',
              'Use the switch in the list above for this server.',
            ),
          );
          return;
        }

        host.disabled = add.disabled = true;
        try {
          await setSocialSite(origin, true, network);
          addSite(network, origin, true);
          host.value = '';
          toast(new URL(origin).hostname + uiText('の連携を開始しました', ' enabled'));
        } finally {
          host.disabled = add.disabled = false;
        }
      });
    });

    return {
      form,
      enable() {
        host.disabled = add.disabled = false;
      },
    };
  }

  const instances: InstanceNetwork[] = ['misskey', 'mastodon'];
  const forms = instances.filter(hasCaptureAdapter).map(instanceForm);
  panel.append(
    sites,
    ...forms.map((f) => f.form),
    el('hr', 'section-divider'),
    el('h3', 'panel-title', uiText('手動で保存するサービス', 'Manual saves')),
    el(
      'p',
      'panel-description',
      uiText(
        'Instagram・Threads・Facebook・Redditは「URLを追加」への貼り付けか、投稿リンクやページの右クリックから保存できます。保存前に必ず内容を確認します。',
        'For Instagram, Threads, Facebook and Reddit, paste a link in Add URL or right-click a page or link. You’ll always review it first.',
      ),
    ),
    el(
      'p',
      'field-hint',
      uiText(
        'いいね・Upvote・保存の操作は検知しません。ページからタイトルや投稿者名、本文、日時を読み取らず、再訪時の補完も行いません。URLに含まれるアカウント名は表示できます。',
        'Likes, upvotes and saves aren’t monitored. TrueFav skips page titles, authors, text, dates and automatic updates. Usernames in URLs can still appear.',
      ),
    ),
    el('hr', 'section-divider'),
    el('h3', 'panel-title', uiText('投稿の編集', 'Editing posts')),
    el(
      'p',
      'field-hint',
      uiText(
        'カードに画像をドロップするか、鉛筆ボタンで開いた編集画面に画像を貼り付けて保存できます。最初の1枚がサムネイルになります。',
        'Drop an image on a card or paste one into the editor. The first image is the cover.',
      ),
    ),
    el(
      'p',
      'field-hint',
      uiText(
        '投稿・公開日時は保存日と分けて記録します。操作を連携したサイトでは、個別ページを開き直すと不足している公開日を補います。',
        'Publication and save dates are separate. Reopen a post on a connected site to fill in missing dates where supported.',
      ),
    ),
    el(
      'p',
      'field-hint',
      uiText(
        '投稿者名と本文は保存後もカードの鉛筆ボタンから修正できます。Instagram・TikTok・ニコニコ動画・静画・Threads・Redditでは、個別ページで選択した文章を右クリックから説明に追記できます。',
        'Use the pencil to edit the author and text. On Instagram, TikTok, Niconico Video, Seiga, Threads and Reddit, select text on a post and right-click to add it.',
      ),
    ),
    el(
      'p',
      'field-hint',
      uiText(
        'リンクだけを残すには「URLを追加」に貼り付けます。SNS側で操作を取り消してもTrueFavの記録は残ります。',
        'Paste a link in Add URL to keep just the link. Undoing an action on the original site won’t remove the saved item.',
      ),
    ),
  );

  // 以前に追加したサーバーを一覧に戻してから、新しいサーバーの追加を受け付ける。
  if (isDemo || typeof webext() === 'undefined' || !webext().runtime?.id) return;
  void action(async () => {
    for (const { origin, network } of await registrations) if (!inputs.has(origin)) addSite(network, origin);
    forms.forEach((f) => f.enable());
  });
}
