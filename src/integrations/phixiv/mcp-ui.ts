import { uiText } from '../../lib/i18n';
import { button, el } from '../../ui/elements';

const label = () => uiText('pixivの閲覧用リンクを作品ごとに許可', 'Allow pixiv viewing links per artwork');

export const fieldLabel = () => uiText('画像閲覧用リンク（phixiv）', 'Viewing link (phixiv)');

export const notice = () =>
  uiText(
    '保存済みの作品も新しい作品も、共有元の端末で「このカードのAI共有」から個別に許可します。AIが閲覧用リンクを開くと、外部サービスのphixivに作品IDが伝わります。',
    'For both existing and new works, grant permission in “AI sharing for this card” on the sharing device. If AI opens a viewing link, the external service phixiv receives the artwork ID.',
  );

export const trainingNotice = () =>
  uiText(
    'TrueFavがphixiv連携で渡すのはリンクです。AIが画像を取得した場合の扱いは、AIの学習への利用を含め、接続先の方針や設定によって異なります。作者がAI利用を禁じた作品は共有せず、自作など共有する権利のある作品だけを許可してください。',
    'TrueFav shares links to phixiv. If an AI service retrieves an image, its policies and settings determine how it handles the image and whether it uses it for model training. Respect the artist’s restrictions on AI use. Only allow works you have the right to share.',
  );

export const resetNotice = () =>
  uiText(
    '対象カードの範囲やpixivのリンク設定を変更すると、作品ごとの許可はリセットされます。',
    'Changing the card selection or pixiv link settings resets individual artwork permissions.',
  );

export const unsupported = () =>
  uiText(
    'このサーバーではphixivへのリンクに対応しているか確認できません。画像閲覧用リンクをオフにするか、接続先を確認してください。',
    'Could not verify support for phixiv links. Turn off pixiv viewing links or check the server.',
  );

export const imageLabel = () => uiText('1枚目の画像URL（phixiv）', 'First image URL (phixiv)');

export const imageNotice = () =>
  uiText(
    '許可した作品に画像情報があれば、AIに作品IDと日時を含む1枚目の画像パスも渡します。画像を開くとphixivにも伝わります。',
    'For approved works with saved image details, AI also receives the first image path, including the artwork ID and timestamp. Opening the image sends these details to phixiv.',
  );

export const imageUnavailable = () =>
  uiText(
    '1枚目の画像URLは含まれません。画像情報を保存していない作品、表紙を非表示にした作品、表紙を手動で指定した作品は対象外です。',
    'No first image URL is included. It is omitted when the image path is missing or the cover is hidden or set manually.',
  );

export function permissionControl(
  target: { name: string; kind: 'cloud' | 'local' },
  artwork: { permitted: boolean; enabled: boolean; imageEnabled: boolean },
  change: (permitted: boolean) => void,
) {
  const group = el('div', 'artwork-sharing');
  if (!artwork.permitted) {
    group.append(
      el(
        'p',
        '',
        uiText(
          'この作品は元のURLとタイトルなどの基本情報だけを共有します。phixivのリンクは含みません。',
          'This work shares only its original URL and basic details such as the title. No phixiv links are included.',
        ),
      ),
    );
  }
  if (!artwork.enabled) {
    group.append(
      el(
        'p',
        '',
        uiText(
          '画像の共有を選ぶには、「AI連携」で「{0}」をオンにしてください。',
          'To choose which images to share, turn on “{0}” in AI integration.',
          label(),
        ),
      ),
    );
    return group;
  }
  const links = artwork.imageEnabled
    ? uiText(
        '閲覧用リンクと、取得できる場合は1枚目の画像URL',
        'Viewing link and first image URL if available',
      )
    : fieldLabel();
  const grant = uiText('この作品のリンク共有を許可', 'Allow links for this artwork');
  const revoke = uiText('この作品の許可を取り消す', 'Revoke permission for this artwork');
  const retention = uiText(
    '許可を取り消しても、AIが取得済みの内容は残る場合があります。',
    'AI services may keep data they already retrieved even after you revoke permission.',
  );
  const toggle = button(
    artwork.permitted ? revoke : grant,
    'button secondary small artwork-sharing-toggle',
    () => {
      if (
        !artwork.permitted &&
        !window.confirm(
          [
            uiText('この作品の共有を許可しますか？（{0}）', 'Allow sharing this artwork ({0})?', target.name),
            links,
            target.kind === 'cloud'
              ? uiText(
                  '同じ作品の対象カードの投稿・概要と、設定で許可したメモや記事本文も共有します。',
                  'This shares posts and summaries on all selected cards for this work, plus notes and article text if enabled.',
                )
              : uiText(
                  '同じ作品の対象カードの投稿・概要と、設定で許可したメモ、記事本文、添付画像も共有します。',
                  'This shares posts and summaries on all selected cards for this work, plus notes, article text and approved attachments if enabled.',
                ),
            artwork.imageEnabled
              ? imageNotice()
              : uiText(
                  'AIがリンクを開くと、phixivに作品IDが伝わります。',
                  'If AI opens the link, phixiv receives the artwork ID.',
                ),
            trainingNotice(),
            retention,
          ].join('\n\n'),
        )
      )
        return;
      change(!artwork.permitted);
    },
  );
  toggle.setAttribute('aria-pressed', String(artwork.permitted));
  toggle.setAttribute('aria-label', (artwork.permitted ? revoke : grant) + ' · ' + target.name);
  group.append(
    el(
      'strong',
      '',
      artwork.permitted
        ? links
        : uiText('許可すると{0}を追加します。', 'Approval adds the following links — {0}', links),
    ),
    el('p', '', trainingNotice()),
    toggle,
  );
  if (artwork.permitted) group.append(el('p', '', retention));
  return group;
}

// どちらをオンにしても、作品の許可はカードから別途行う。
export function addViewingOption(
  options: HTMLElement,
  hints: HTMLElement,
  kind: 'mcp' | 'remote',
  state?: { phixiv?: true; phixivImages?: true },
  editable = !state,
) {
  function option(id: string, title: string, message: string, checked: boolean) {
    const input = el('input');
    input.type = 'checkbox';
    input.id = kind + '-' + id;
    input.autocomplete = 'off';
    input.checked = checked;
    input.disabled = !editable;
    const row = el('label');
    row.append(input, el('span', '', title));
    const hint = el('p', 'field-hint', message);
    hint.id = input.id + '-hint';
    input.setAttribute('aria-describedby', hint.id);
    options.append(row);
    hints.append(hint);
    return input;
  }
  const page = option('phixiv', label(), notice() + ' ' + trainingNotice(), state?.phixiv === true);
  const image = option(
    'phixiv-images',
    uiText('許可した作品の1枚目の画像URLも共有', 'Include the first image URL for approved works'),
    imageNotice(),
    page.checked && state?.phixivImages === true,
  );
  if (editable && state?.phixiv) hints.append(el('p', 'field-hint', resetNotice()));
  image.onchange = () => {
    if (image.checked) page.checked = true;
  };
  page.onchange = () => {
    if (!page.checked) image.checked = false;
  };
  return () =>
    page.checked
      ? { phixiv: true as const, ...(image.checked && { phixivImages: true as const }) }
      : undefined;
}
