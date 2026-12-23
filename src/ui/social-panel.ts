import { instanceExamples } from '../integrations/capture-descriptions';
import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import {
  captureOrigins,
  instanceOrigin,
  socialInfo,
  type CaptureService,
  type InstanceNetwork,
} from '../lib/social';
import { restoreSocialSites, setSocialSite, socialStartKey } from '../lib/social-sites';
import { UserError } from '../lib/user-error';
import { action, toast } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, web } from './library-state';
import { switchRow } from './setting-switch';
import { socialCheckBar } from './social-diagnostics';
import { availableCaptureServices, supportsCustomServers } from './social-options';
import { socialSiteRow } from './social-site-row';

export function socialSettings(panel: HTMLElement) {
  // 詳細設定へ進んだ後は、ほかのタブにある初回案内でも選択を上書きさせない。
  if (!web && !isDemo)
    void webext()
      ?.storage?.local?.remove(socialStartKey)
      .catch(() => {});

  panel.append(
    el(
      'p',
      'save-destination',
      uiText(
        'SNS・右クリック・ショートカットからの保存先は、開いているプロファイルにかかわらずメインです。',
        'Social actions, right-clicks and shortcuts save to Main, regardless of the open profile.',
      ),
    ),
  );
  saveModeSettings(panel);
  socialSites(panel);
  manualSaveGuide(panel);
}

function saveModeSettings(panel: HTMLElement) {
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
  panel.append(confirm, after);
}

function socialSites(panel: HTMLElement) {
  panel.append(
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
    const site = socialSiteRow(network, origin, { diagnostics, newlyConnected, connected });
    site.row.dataset.network = network;
    inputs.set(origin, site.input);
    if (diagnostics) checks.push(site.check);
    sites.append(site.row);
  }

  const services = availableCaptureServices();
  for (const network of services) addSite(network, captureOrigins[network]);

  const forms = services
    .filter(supportsCustomServers)
    .map((network) => instanceForm(network, inputs, (origin) => addSite(network, origin, true)));
  panel.append(sites, ...forms.map((f) => f.form));

  // 以前に追加したサーバーを一覧に戻してから、新しいサーバーの追加を受け付ける。
  if (isDemo || typeof webext() === 'undefined' || !webext().runtime?.id) return;
  void action(async () => {
    for (const { origin, network } of await registrations) if (!inputs.has(origin)) addSite(network, origin);
    forms.forEach((f) => f.enable());
  });
}

function instanceForm(
  network: InstanceNetwork,
  inputs: ReadonlyMap<string, HTMLInputElement>,
  onConnected: (origin: string) => void,
) {
  const name = socialInfo[network].name;
  const form = el('form', network + '-instance');
  const host = el('input', 'text-input');
  host.placeholder = instanceExamples[network]();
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
        onConnected(origin);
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

function manualSaveGuide(panel: HTMLElement) {
  panel.append(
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
}
