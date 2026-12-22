import { currentLanguage, uiText } from '../lib/i18n';
import { cardSharing, type CardSharing } from '../lib/mcp-card-preview';
import type { Favorite } from '../lib/types';
import { el } from './elements';
import { phixivPlugin } from '../integrations/artwork';

function status(row: CardSharing) {
  if (row.status === 'paused') return uiText('更新休止中', 'Updates paused');
  if (row.status === 'error') return uiText('更新を確認できません', 'Update unconfirmed');
  if (row.status === 'expired') return uiText('検索期限切れ', 'Search expired');
  if (row.status === 'pending') return uiText('更新待ち', 'Awaiting update');
  return row.status === 'excluded' ? uiText('対象外', 'Excluded') : uiText('共有対象', 'In scope');
}

function exclusion(row: CardSharing) {
  switch (row.reason) {
    case 'note':
      return uiText('単独メモの共有がオフです。', 'Standalone note sharing is off.');
    case 'file':
      return uiText('ファイルカードの共有がオフです。', 'File card sharing is off.');
    case 'site':
      return uiText(
        '「{0}」はサイト名のため共有用のタグになりません。',
        '“{0}” is a site name, not a sharing tag.',
        row.tag,
      );
    case 'tag':
      return uiText('共有用のマイタグ「{0}」がありません。', 'The sharing tag “{0}” is missing.', row.tag);
    case 'removed':
      return uiText('削除したカードは対象外です。', 'Deleted cards are excluded.');
  }
}

function badge(row: CardSharing) {
  const name = row.kind === 'cloud' ? uiText('クラウド', 'Cloud') : uiText('PCのファイル', 'Local file');
  const label = el('span', 'sharing-badge', name + ' · ' + status(row));
  label.dataset.status = row.status;
  return label;
}

function guidance(row: CardSharing) {
  if (row.reason === 'removed') return;
  if (row.reason === 'tag')
    return uiText(
      '共有する場合は、このカードに「{0}」をマイタグとして付け、保存後に「AI連携」で更新してください。',
      'To share, add “{0}” as a personal tag, save the card and update AI integration.',
      row.tag,
    );
  if (row.reason === 'site')
    return uiText(
      'サイト名以外のマイタグをカードと共有設定の両方に指定してください。',
      'Use the same personal tag on the card and in sharing settings. Choose a tag other than the site name.',
    );
  if (row.reason)
    return uiText(
      '「AI連携」で共有する項目と対象カードを確認してください。設定の変更は同じ条件のほかのカードにも適用されます。',
      'Review the fields and cards selected in AI integration. Changes also apply to other matching cards.',
    );
  if (row.kind === 'local')
    return uiText(
      'PCの共有ファイルを更新し、AIが同じファイルを参照しているか確認してください。',
      'Update the shared file on your computer and check that AI is using the same file.',
    );
  return row.status === 'eligible'
    ? uiText(
        'タイトルやマイタグで検索してみてください。見つからなければ、AI側でTrueFavの接続を確認してください。',
        'Try the title or a personal tag. If the card is missing, check the TrueFav connection in your AI app.',
      )
    : uiText(
        '「AI連携」でクラウドの共有状況を確認し、「今すぐ更新」を押してください。更新後にAIで検索し直します。',
        'In AI integration, check cloud sharing and select Update now. Search again after the update.',
      );
}
function preview(row: CardSharing) {
  const box = el('section', 'sharing-preview');
  const hint = (text: string) => box.append(el('p', '', text));
  box.append(badge(row));
  if (row.updatedAt)
    hint(
      uiText(
        '共有全体の最終更新：{0}',
        'Last update for all shared cards: {0}',
        new Date(row.updatedAt).toLocaleString(currentLanguage()),
      ),
    );
  if (row.status === 'pending')
    hint(uiText('最終更新より新しい内容があります。', 'There are changes since the last update.'));
  if (row.status !== 'eligible' && row.status !== 'excluded')
    hint(uiText('「AI連携」で更新状況を確認してください。', 'Check for updates in AI integration.'));
  const reason = exclusion(row);
  if (reason) hint(reason);
  const next = guidance(row);
  if (next) {
    const help = el('div', 'sharing-help');
    help.append(
      el('strong', '', uiText('AIから見つからないとき', 'If AI cannot find this card')),
      el('p', '', next),
    );
    if (!reason && (row.memoExcluded || row.articleExcluded))
      help.append(
        el(
          'p',
          '',
          uiText(
            '「AI連携」で共有する項目と対象カードを確認してください。設定の変更は同じ条件のほかのカードにも適用されます。',
            'Review the fields and cards selected in AI integration. Changes also apply to other matching cards.',
          ),
        ),
      );
    box.append(help);
  }
  const fields = row.fields;
  if (!fields) return box;
  if (row.memoExcluded)
    hint(uiText('メモの共有がオフのため、メモは除きます。', 'Note sharing is off. The note is excluded.'));
  if (row.articleExcluded) hint(uiText('記事本文は共有しません。', 'Article text is excluded.'));
  if (row.imagesExcluded) hint(uiText('添付画像は共有しません。', 'Attached images are excluded.'));
  if (phixivPlugin && fields.phixivUrl) hint(phixivPlugin.mcp.notice());
  if (row.split)
    hint(
      uiText(
        '投稿・概要とメモの検索は各先頭240文字まで。続きや記事本文は詳細取得用です。',
        'Search covers up to 240 characters each of text and notes. The rest and any article text are available through card details.',
      ),
    );
  if (row.truncated)
    hint(uiText('共有する抜粋だけを表示しています。', 'Only the shared excerpts are shown.'));

  const list = el('dl');
  function field(name: string, value?: string) {
    if (!value) return;
    // 投稿やメモ内のURLやHTMLは、リンク化や外部画像の読み込みをせず文字列として扱う。
    const body = el('dd', '', value);
    if (value.length > 300) body.tabIndex = 0;
    list.append(el('dt', '', name), body);
  }
  field(uiText('タイトル', 'Title'), fields.title);
  field('URL', fields.url);
  if (phixivPlugin) field(phixivPlugin.mcp.fieldLabel(), fields.phixivUrl);
  field(uiText('ファイル名', 'File name'), fields.fileName);
  field(uiText('投稿者名', 'Author'), fields.author);
  field(uiText('マイタグ', 'My tags'), fields.tags.join(' · '));
  field(uiText('投稿・概要', 'Post or summary'), fields.text);
  field(uiText('メモ', 'My note'), fields.memo);
  field(uiText('記事本文', 'Article text'), fields.article);
  if (fields.images) field(uiText('添付画像', 'Attachments'), String(fields.images));
  box.append(list);
  return box;
}

export function sharingPanel(post: Favorite) {
  const panel = el('details', 'card-sharing');
  const heading = el('summary', '', uiText('このカードのAI共有', 'AI sharing for this card'));
  const badges = el('span', 'sharing-badges');
  heading.append(badges);
  const body = el('div', 'sharing-content');
  panel.append(heading, body);

  // 開き直すたびに設定を取り直し、閉じたらプレビューの内容を残さない。
  let version = 0;
  async function refresh() {
    const current = ++version;
    body.replaceChildren();
    const expanded = panel.open;
    if (expanded) body.append(el('p', '', uiText('確認中…', 'Checking…')));
    try {
      const rows = await cardSharing(post, expanded);
      if (version !== current || panel.open !== expanded || !panel.isConnected) return;
      badges.replaceChildren(...rows.map(badge));
      if (!rows.length) badges.append(uiText('この端末では未設定', 'Not configured on this device'));
      if (!expanded) return;
      body.replaceChildren(
        el(
          'p',
          '',
          rows.length
            ? uiText(
                '保存済みの主な項目を現在の設定で表示します。編集中の変更は含みません。AIの接続状態や以前の共有内容は確認できません。',
                'Main fields from the saved card using current settings. Unsaved edits are excluded. AI connections and previously shared data are not verified here.',
              )
            : uiText(
                'この端末の「AI連携」で共有範囲を選べます。',
                'Choose what to share in AI integration on this device.',
              ),
        ),
      );
      body.append(...rows.map(preview));
    } catch {
      if (version !== current) return;
      badges.replaceChildren();
      body.replaceChildren(
        el(
          'p',
          '',
          uiText(
            '共有範囲を確認できません。カードを開き直してください。',
            'Could not check sharing. Reopen the card.',
          ),
        ),
      );
    }
  }
  panel.addEventListener('toggle', () => void refresh());
  void refresh();
  return panel;
}
