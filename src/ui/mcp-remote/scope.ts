import { phixivPlugin } from '../../integrations/artwork';
import { currentLanguage, uiText } from '../../lib/i18n';
import { shareDaysOptions, type ShareDays } from '../../lib/mcp-duration';
import type { RemoteScope } from '../../lib/mcp-remote-index';
import { publisherSource } from '../../lib/mcp-publisher';
import type { RemotePermission } from '../../lib/mcp-remote-permissions';
import { matchesRemoteCard } from '../../lib/mcp-scope';
import type { SplitOptions } from '../../lib/mcp-split';
import { el } from '../elements';
import { library } from '../library-state';
import { label } from '../mcp-review';
import { automaticNotice, replacementNotice, checkOnlyNotice } from './automatic';
import { toolPermissionsHelp } from './diagnostics';
import {
  articleLabel,
  sourceNotice,
  field,
  fullMemoLabel,
  hint,
  interval,
  remoteOption,
  singleSearchHint,
  splitLabel,
  splitSearchHint,
  editSettingsLabel,
  type Remote,
} from './common';

export interface ShareSelection {
  scope: RemoteScope;
  details?: SplitOptions;
  days: ShareDays;
}

export function sharingOptions(onChange: () => void, current?: Remote) {
  const noteHint = hint('');
  const tag = field(uiText('共有するマイタグ', 'Personal tag to share'), 'tag');
  const choicesLabel = el(
    'strong',
    '',
    current ? editSettingsLabel() : uiText('2. AIと共有する範囲を選ぶ', '2. Choose what to share with AI'),
  );
  choicesLabel.id = 'remote-scope-label';
  choicesLabel.tabIndex = -1;
  const selection = el('div', 'inbox-options');
  selection.setAttribute('role', 'radiogroup');
  selection.setAttribute('aria-labelledby', choicesLabel.id);
  function mode(value: string, title: string) {
    const row = el('label');
    const radio = el('input');
    radio.type = 'radio';
    radio.name = 'remote-scope';
    radio.value = value;
    radio.id = 'remote-' + value;
    radio.autocomplete = 'off';
    row.append(radio, el('span', '', title));
    selection.append(row);
    return radio;
  }
  const tagged = mode('tagged', uiText('指定したマイタグのカード', 'Cards with a specific personal tag'));
  const all = mode('all', uiText('すべてのカード', 'All cards'));
  all.checked = !!current?.all;
  tagged.checked = !all.checked;
  const allHint = hint(
    uiText(
      'タグのないカードも、今後保存するカードも対象です。ゴミ箱は除きます。メモとファイルカードは下で選んだ場合だけ共有します。',
      'Includes untagged cards and future saves. Trash is excluded. Notes and file cards are shared only if selected below.',
    ),
  );
  allHint.id = 'remote-all-hint';
  all.setAttribute('aria-describedby', allHint.id);
  tag.input.value = current?.tag || (currentLanguage() === 'ja' ? 'AI用' : 'AI');
  tag.input.maxLength = 80;
  const tags = el('datalist');
  tags.id = 'remote-tags';
  tag.input.setAttribute('list', tags.id);
  for (const item of library.groups.tags) tags.append(el('option', '', item.tag));
  const options = el('div', 'inbox-options');
  function option(title: string, id: string, parent = options) {
    return remoteOption(parent, title, id);
  }
  const memos = option(uiText('メモの抜粋と単独メモ', 'Note excerpts and standalone notes'), 'memos');
  const files = option(
    uiText('共有リンクを含むファイルカード', 'File cards including shared links'),
    'files',
  );
  const viewing = phixivPlugin?.mcp.addViewingOption(options, options, 'remote', current, true);
  const split = option(splitLabel(), 'split');
  const regularSearch = hint(singleSearchHint());
  options.append(regularSearch);
  const extra = el('div', 'inbox-options mcp-split-options');
  extra.hidden = true;
  const explain = hint(
    uiText(
      '投稿・概要と許可したメモは通常各先頭2,000文字まで共有します。索引は合計4 MiB、詳細は1ファイル4 MiBまで、最大8ファイルです。',
      'By default, up to 2,000 characters of each post, summary and permitted note are shared. The index is limited to 4 MiB in total, plus up to 8 detail files of 4 MiB each.',
    ),
  );
  extra.append(
    hint(splitSearchHint()),
    explain,
    hint(
      uiText(
        'まずマイタグで少数のカードを選んで試してください。対応サーバーでは、大きな索引を最大8ファイルに分け、目次を使って必要なファイルだけを読み込みます。共有するカードの範囲は変わりません。',
        'Start with a few cards selected by tag. Supported servers split a large index into up to 8 files and use a catalog to load only the files needed. The selection of shared cards stays the same.',
      ),
    ),
  );
  const full = option(fullMemoLabel(), 'full-memos', extra);
  const articles = option(articleLabel(), 'articles', extra);
  extra.append(
    hint(
      uiText(
        '選択した内容は共有開始時にクラウドに保存されます。接続したAIは対象の全件を取得できます。メモは最大10万文字、記事は最大5万文字で、ログイン後の情報を含む場合があります。',
        'Selected details are uploaded when sharing starts. Connected AI apps can retrieve them for every shared card. Notes can contain up to 100,000 characters and articles up to 50,000, potentially including private content.',
      ),
    ),
  );
  options.append(extra);
  const splitDetails = (): SplitOptions | undefined =>
    split.checked ? { fullMemos: memos.checked && full.checked, articles: articles.checked } : undefined;
  options.append(
    el('strong', '', uiText('許可する操作', 'Allowed actions')),
    hint(
      uiText(
        'すべてオフなら読み取り専用です。許可した操作は、この接続を使うすべてのAIから確認なしで反映されます。',
        'Leave all off for read-only access. All AI apps with write access on this connection can perform allowed actions without further approval.',
      ),
    ),
  );
  const choices = new Map<RemotePermission, HTMLInputElement>();
  for (const op of ['bookmark', 'note', 'tags', 'append', 'check', 'replace'] as const)
    choices.set(op, option(label(op), 'allow-' + op));
  const check = choices.get('check')!;
  const replace = choices.get('replace')!;
  const sourceInfo = hint('');
  sourceInfo.classList.add('remote-source-notice');
  options.append(hint(replacementNotice()), toolPermissionsHelp());
  const periodLabel = el('label', 'field-label', uiText('検索できる期間', 'Search access period'));
  const period = el('select', 'text-input');
  period.id = periodLabel.htmlFor = 'remote-days';
  for (const days of shareDaysOptions) {
    const option = el('option', '', uiText('{0}日間', '{0} days', days));
    option.value = String(days);
    period.append(option);
  }
  if (current) {
    memos.checked = current.memos;
    files.checked = current.files;
    split.checked = !!current.split;
    full.checked = !!current.split?.fullMemos;
    articles.checked = !!current.split?.articles;
    for (const [op, input] of choices) input.checked = current.allowed.includes(op);
    noteHint.hidden = true;
  }
  period.value = String(current?.shareDays ?? 7);
  const days = () => Number(period.value) as ShareDays;
  const windowHint = hint(interval(days()));
  period.onchange = () => {
    windowHint.textContent = interval(days());
    onChange();
  };
  // 「置き換え」に含まれるチェック許可は表示だけ補い、単独で選択した許可とは区別する。
  let explicitlyChecked = check.checked;
  const allowedOps = () =>
    [...choices].filter(([, checkbox]) => checkbox.checked && !checkbox.disabled).map(([op]) => op);

  // 共有対象を狭めたときは、以前選んだ詳細や書き込み許可も外す。
  function syncOptions() {
    tag.input.disabled = tag.input.hidden = tag.label.hidden = all.checked;
    allHint.hidden = !all.checked;
    regularSearch.hidden = split.checked;
    extra.hidden = !split.checked;
    full.disabled = !split.checked || !memos.checked;
    if (full.disabled) full.checked = false;
    articles.disabled = !split.checked;
    if (articles.disabled) articles.checked = false;
    replace.disabled = !memos.checked;
    if (replace.disabled) replace.checked = false;
    if (!check.disabled) explicitlyChecked = check.checked;
    if (!memos.checked) explicitlyChecked = false;
    check.disabled = !memos.checked || replace.checked;
    check.checked = replace.checked || explicitlyChecked;
  }

  // 見積もり・確認・送信のすべてで同じ選択条件を使う。
  function read(origin = current?.origin): ShareSelection {
    syncOptions();
    const source = origin ? publisherSource(origin) : undefined;
    sourceInfo.hidden = !source;
    sourceInfo.textContent = source ? sourceNotice(source) : '';
    const selectedTag = tagged.checked ? tag.input.value.trim().normalize('NFC') : '';
    return {
      scope: {
        ...(all.checked ? { all: true, tag: '' } : { tag: selectedTag }),
        files: files.checked,
        memos: memos.checked,
        ...viewing?.(),
        allowed: allowedOps(),
        ...(source && { source }),
      },
      details: splitDetails(),
      days: days(),
    };
  }
  read();
  selection.onchange = options.onchange = tag.input.oninput = onChange;
  const fields = [
    choicesLabel,
    hint(
      uiText(
        '対象カードのURL、タイトル、投稿者、マイタグ、投稿・概要の抜粋を自分のクラウドに保存します。通常は4 MiBまでです。記事本文は下で選んだ場合のみ共有し、添付画像とファイルの原本は送りません。',
        'Your cloud stores URLs, titles, authors, personal tags and excerpts, normally up to 4 MiB. Article text is shared only if selected below. Attachments and original files are excluded.',
      ),
    ),
    hint(
      uiText(
        '接続したAIは共有したカードをすべて検索・取得できます。取得した情報は接続を解除してもAI側の履歴に残ることがあります。',
        'Connected AI apps can search and retrieve every shared card. Retrieved information may remain in their history after you disconnect.',
      ),
    ),
    selection,
    allHint,
    tag.label,
    tag.input,
    tags,
    noteHint,
    options,
    periodLabel,
    period,
    windowHint,
    sourceInfo,
  ];
  return { fields, choicesLabel, noteHint, read };
}

export function selectedCount(scope: RemoteScope) {
  return library.posts.filter((post) => matchesRemoteCard(post, scope)).length;
}

export function remoteSelection(state: Remote): ShareSelection {
  const { tag, all, files, memos, phixiv, phixivImages, allowed, source } = state;
  return {
    scope: { tag, all, files, memos, phixiv, phixivImages, allowed, source },
    details: state.split,
    days: state.shareDays ?? 7,
  };
}

// 依頼権限の順序や自動更新時刻だけで設定変更と判定しない。
export function sharingChanged(current: Remote, { scope, details, days }: ShareSelection) {
  return (
    current.source !== scope.source ||
    current.all !== scope.all ||
    current.tag !== scope.tag ||
    current.files !== scope.files ||
    current.memos !== scope.memos ||
    current.phixiv !== scope.phixiv ||
    current.phixivImages !== scope.phixivImages ||
    current.allowed.length !== scope.allowed.length ||
    scope.allowed.some((op) => !current.allowed.includes(op)) ||
    !!current.split !== !!details ||
    current.split?.articles !== details?.articles ||
    current.split?.fullMemos !== details?.fullMemos ||
    (current.shareDays ?? 7) !== days
  );
}

export function scopeSummary({ scope, details }: ShareSelection) {
  return [
    details && splitLabel(),
    details?.fullMemos && fullMemoLabel(),
    details?.articles && articleLabel(),
    scope.memos && uiText('メモの抜粋と単独メモ', 'Note excerpts and standalone notes'),
    scope.files && uiText('共有リンクを含むファイルカード', 'File cards including shared links'),
    scope.allowed.length
      ? uiText('許可する操作', 'Allowed actions') + ' ' + scope.allowed.map(label).join(' / ')
      : uiText('読み取り専用', 'Read-only access'),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function confirmSettings(selection: ShareSelection, existing = true) {
  const { scope, days } = selection;
  const target = scope.all
    ? uiText('すべてのカード（今後の保存分を含む）', 'All cards, including future saves')
    : '#' + scope.tag;
  return window.confirm(
    [
      uiText('この内容で共有しますか？', 'Share with these settings?'),
      target + ' · ' + uiText('共有対象は{0}件です。', '{0} cards to share.', selectedCount(scope)),
      scopeSummary(selection),
      scope.source && sourceNotice(scope.source),
      uiText('検索できる期間', 'Search access period') + ' ' + uiText('{0}日間', '{0} days', days),
      scope.phixiv
        ? uiText('pixivの画像閲覧用リンクはオンです。', 'Viewing links for pixiv are on.')
        : uiText('pixivの画像閲覧用リンクはオフです。', 'Viewing links for pixiv are off.'),
      scope.phixiv &&
        (scope.phixivImages
          ? phixivPlugin?.mcp.imageNotice()
          : uiText('1枚目の画像URLは共有していません。', 'First image URLs are not shared.')),
      scope.phixiv && phixivPlugin?.mcp.notice(),
      scope.phixiv && phixivPlugin?.mcp.trainingNotice(),
      existing && scope.phixiv && phixivPlugin?.mcp.resetNotice(),
      scope.allowed.length > 0 && automaticNotice(),
      scope.allowed.includes('check') && checkOnlyNotice(),
      scope.allowed.includes('replace') && replacementNotice(),
      existing &&
        uiText(
          '未使用のAI接続コードは無効になります。読み取り専用で接続したAIには書き込みを許可しません。',
          'Unused AI connection codes will expire. Read-only AI connections stay read-only.',
        ),
      existing &&
        uiText(
          '更新後は、接続済みのすべてのAIに反映されます。すでに取得された内容はAI側に残る場合があります。',
          'Once updated, these settings apply to all connected AI apps. They may keep information already retrieved.',
        ),
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

export function confirmSharing(selection: ShareSelection, noteGoal: boolean) {
  const { scope, details } = selection;
  if (
    noteGoal &&
    !scope.allowed.includes('note') &&
    !window.confirm(
      uiText(
        '「メモを追加」がオフのため、AIからメモの保存を依頼できません。このまま共有を開始しますか？',
        'Add note is off. AI cannot request new notes. Start sharing anyway?',
      ),
    )
  )
    return false;
  if (scope.phixiv || scope.allowed.length) return confirmSettings(selection, false);
  if (
    scope.all &&
    !window.confirm(
      uiText(
        '現在の対象カード{0}件と今後保存するカードを、タグに関係なく共有しますか？ 接続したAIは対象の全件を取得できます。メモとファイルカードは選択した場合だけ含まれます。',
        'Share all {0} eligible cards and future saves, regardless of tags? Connected AI apps can retrieve every shared card. Notes and file cards are included only if selected.',
        selectedCount(scope),
      ),
    )
  )
    return false;
  if (
    details &&
    (details.fullMemos || details.articles) &&
    !window.confirm(
      uiText(
        '次の内容をクラウドに保存し、接続したAIに取得を許可しますか？\n{0}',
        'Upload these details to your cloud and allow connected AI apps to retrieve them?\n{0}',
        [details.fullMemos && fullMemoLabel(), details.articles && articleLabel()]
          .filter(Boolean)
          .join(' / '),
      ),
    )
  )
    return false;
  return true;
}
