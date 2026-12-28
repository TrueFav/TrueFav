import { currentLanguage, uiText } from '../lib/i18n';
import { cardSharing, type CardSharing } from '../lib/mcp-card-preview';
import type { Favorite } from '../lib/types';
import { el } from './elements';
import { label } from './mcp-review';
import { singleSearchHint, splitSearchHint } from './mcp-remote/common';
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

function targetName(kind: CardSharing['kind']) {
  return kind === 'cloud' ? uiText('クラウド', 'Cloud') : uiText('PCのファイル', 'Local file');
}

function unconfirmed(kind: CardSharing['kind']) {
  return uiText(
    '{0}の更新を確認できません。以前の共有内容が残っている可能性があります。「AI連携」で設定を確認し、再度更新してください。',
    'Could not confirm the update for {0}. Previously shared data may still be available. Check AI integration and update again.',
    targetName(kind),
  );
}

function badge(row: CardSharing) {
  const label = el('span', 'sharing-badge', targetName(row.kind) + ' · ' + status(row));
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

function sharedFields(row: CardSharing) {
  const fields = row.fields;
  if (!fields) return;
  const list = el('dl');
  const names: string[] = [];
  function field(name: string, value?: string) {
    if (!value) return;
    names.push(name);
    // 投稿やメモ内のURLやHTMLは、リンク化や外部画像の読み込みをせず文字列として扱う。
    const body = el('dd', '', value);
    if (value.length > 300) body.tabIndex = 0;
    list.append(el('dt', '', name), body);
  }
  field(uiText('タイトル', 'Title'), fields.title);
  field('URL', fields.url);
  if (phixivPlugin) {
    field(phixivPlugin.mcp.fieldLabel(), fields.phixivUrl);
    field(phixivPlugin.mcp.imageLabel(), fields.phixivImageUrl);
  }
  field(uiText('ファイル名', 'File name'), fields.fileName);
  field(uiText('投稿者名', 'Author'), fields.author);
  field(uiText('マイタグ', 'My tags'), fields.tags.join(' · '));
  field(
    row.textExcerpt
      ? uiText('投稿・概要の抜粋', 'Post or summary excerpt')
      : uiText('投稿・概要', 'Post or summary'),
    fields.text,
  );
  field(row.memoExcerpt ? uiText('メモの抜粋', 'Note excerpt') : uiText('メモ', 'My note'), fields.memo);
  field(uiText('記事本文', 'Article text'), fields.article);
  if (fields.images) field(uiText('添付画像', 'Attachments'), String(fields.images));
  return { list, names };
}

function permissions(row: CardSharing, fieldNames: string[]) {
  const box = el('div', 'sharing-access');
  box.append(
    el('strong', '', uiText('AIが読める項目', 'What AI can read')),
    el('p', '', fieldNames.join(' · ')),
    el('strong', '', uiText('このカードへの変更', 'Changes to this card')),
    el(
      'p',
      '',
      row.edits?.length ? row.edits.map(label).join(' · ') : uiText('読み取り専用', 'Read-only access'),
    ),
  );
  if (row.limitedChecks)
    box.append(
      el(
        'p',
        '',
        uiText(
          'この接続ではメモ全体を照合できないため、チェックを変更できません。',
          'This connection cannot verify the entire note, so AI cannot change its checkboxes.',
        ),
      ),
    );
  if (row.limitedReplacement)
    box.append(
      el(
        'p',
        '',
        uiText(
          '検索索引にメモの一部しかないため、本文の置き換えはできません。',
          'Only part of this note is in the search index, so AI cannot replace the text.',
        ),
      ),
    );
  if (row.edits?.length)
    box.append(
      el(
        'p',
        '',
        row.kind === 'cloud'
          ? uiText(
              '共有設定上の許可です。実際の操作には接続したAIごとの書き込み許可も必要です。',
              'These are your sharing permissions. Each connected AI app also needs write access.',
            )
          : uiText(
              'PCの受信ファイルとAI側の設定の両方で許可した操作だけが対象です。メモの置き換えは毎回確認します。',
              'Both the local inbox and the AI tool must allow the action. Each note replacement requires approval.',
            ),
      ),
    );
  return box;
}

function preview(row: CardSharing, change: (row: CardSharing, permitted: boolean) => void) {
  const box = el('section', 'sharing-preview');
  box.dataset.sharingTarget = row.kind;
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
  const preview = sharedFields(row);
  if (preview) box.append(permissions(row, preview.names));
  const metadataOnly = row.artwork && !row.artwork.permitted;
  if (row.artwork && (row.status === 'paused' || row.status === 'error'))
    box.append(el('p', 'artwork-sharing-warning', unconfirmed(row.kind)));
  if (phixivPlugin && row.artwork && row.status !== 'paused')
    box.append(
      phixivPlugin.mcp.permissionControl(
        { name: targetName(row.kind), kind: row.kind },
        row.artwork,
        (permitted) => change(row, permitted),
      ),
    );
  const next = guidance(row);
  if (next) {
    const help = el('div', 'sharing-help');
    help.append(
      el('strong', '', uiText('AIから見つからないとき', 'If AI cannot find this card')),
      el('p', '', next),
    );
    if (!reason && !metadataOnly && (row.memoExcluded || row.articleExcluded))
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
  if (!preview) return box;
  if (row.memoExcluded && !metadataOnly)
    hint(uiText('メモの共有がオフのため、メモは除きます。', 'Note sharing is off. The note is excluded.'));
  if (row.articleExcluded) hint(uiText('記事本文は共有しません。', 'Article text is excluded.'));
  if (row.imagesExcluded) hint(uiText('添付画像は共有しません。', 'Attached images are excluded.'));
  if (phixivPlugin && row.phixivImageUnavailable) hint(phixivPlugin.mcp.imageUnavailable());
  if (row.kind === 'cloud') hint(row.split ? splitSearchHint() : singleSearchHint());
  if (row.truncated)
    hint(uiText('共有する抜粋だけを表示しています。', 'Only the shared excerpts are shown.'));

  box.append(preview.list);
  return box;
}

export function sharingPanel(post: Favorite, { cloudOnly = false } = {}) {
  const panel = el('details', 'card-sharing');
  const heading = el('summary', '', uiText('このカードのAI共有', 'AI sharing for this card'));
  const badges = el('span', 'sharing-badges');
  heading.append(badges);
  const body = el('div', 'sharing-content');
  panel.append(heading, body);

  // 共有先ごとに反映結果を表示する。失敗時にも保存済みの設定を取り直す。
  const feedback = el('p', 'artwork-sharing-feedback');
  feedback.setAttribute('role', 'status');
  let changing = false;
  function showFeedback() {
    const target = feedback.dataset.target;
    if (target && panel.open) {
      const section = body.querySelector(`[data-sharing-target="${target}"] .artwork-sharing`);
      if (section) {
        section.append(feedback);
        const warning = section.parentElement?.querySelector('.artwork-sharing-warning');
        if (warning?.textContent === feedback.textContent) warning.remove();
      } else body.prepend(feedback);
    }
    for (const toggle of body.querySelectorAll<HTMLButtonElement>('.artwork-sharing-toggle'))
      toggle.disabled = changing;
  }

  async function changePermission(row: CardSharing, permitted: boolean) {
    if (changing || !row.artwork || !panel.open || !panel.isConnected) return;
    changing = true;
    feedback.dataset.target = row.kind;
    feedback.textContent = uiText('更新しています…', 'Updating…');
    showFeedback();
    try {
      await row.artwork.change(permitted);
      feedback.textContent = permitted
        ? uiText('この作品の共有を許可しました。', 'Sharing allowed for this artwork.')
        : uiText('この作品の許可を取り消しました。', 'Permission revoked for this artwork.');
    } catch {
      feedback.textContent = unconfirmed(row.kind);
    } finally {
      changing = false;
      if (panel.isConnected) await refresh(row.kind);
    }
  }

  // 開き直すたびに設定を取り直し、閉じたらプレビューの内容を残さない。
  let version = 0;
  async function refresh(focus?: CardSharing['kind']) {
    const current = ++version;
    body.replaceChildren();
    const expanded = panel.open;
    if (!expanded && !changing) delete feedback.dataset.target;
    if (expanded) body.append(el('p', '', uiText('確認中…', 'Checking…')));
    try {
      const rows = await cardSharing(post, expanded, Date.now(), cloudOnly);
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
      body.append(...rows.map((row) => preview(row, changePermission)));
      showFeedback();
      if (focus && document.activeElement === document.body)
        body
          .querySelector<HTMLButtonElement>(`[data-sharing-target="${focus}"] .artwork-sharing-toggle`)
          ?.focus();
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
      showFeedback();
    }
  }
  panel.addEventListener('toggle', () => void refresh());
  void refresh();
  return panel;
}
