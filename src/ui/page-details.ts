import { articleDigest } from '../lib/article-search';
import { articleVersionKey } from '../lib/article-store';
import { attachmentSummary } from '../lib/attachment-summary';
import { fetchPageDetails, type PageDetails } from '../lib/page-details';
import { pageImageTarget } from '../lib/page-image';
import { getMeta, updatePageDetails, type ArticleVersion } from '../lib/client';
import { canReadPage } from '../lib/page-read-access';
import type { Bookmark, Favorite } from '../lib/types';
import { uiText } from '../lib/i18n';
import { el, button as makeButton } from './elements';
import { action } from './dialogs';
import './styles/page-details.css';

function button(label: string, work: () => Promise<void>, style = 'secondary') {
  const b = makeButton(label, 'button ' + style, () => {
    if (b.getAttribute('aria-busy')) return;
    b.setAttribute('aria-busy', 'true');
    void action(work).finally(() => b.removeAttribute('aria-busy'));
  });
  return b;
}

export { canReadPage };

export function addPageActions(
  body: HTMLElement,
  modal: HTMLDialogElement,
  card: Favorite,
  saved: () => Promise<void>,
) {
  if (!canReadPage(card) || card.kind !== 'bookmark') return;
  const target = pageImageTarget(card.url);
  if (!target) return;
  const controller = new AbortController();
  modal.addEventListener('close', () => controller.abort(), { once: true });
  const visible = () => !controller.signal.aborted && modal.open && body.isConnected;
  const section = el('section', 'page-details');
  const preview = el('div');
  preview.id = 'page-preview';
  const status = el('p', 'help');
  status.setAttribute('role', 'status');
  const fetch = button(uiText('ページ情報と本文を取得', 'Fetch page details and article'), async () => {
    preview.replaceChildren();
    status.textContent = uiText('読み込み中…', 'Loading…');
    const before = await getMeta<ArticleVersion>(articleVersionKey(card.id));
    if (!visible()) return;
    const details = await fetchPageDetails(card.url, controller.signal);
    if (!visible()) return;
    if (!details) {
      status.textContent = uiText(
        'ページを読み込めません。サイト側で取得が制限されている場合があります。',
        'Could not load the page. The site may restrict access.',
      );
      return;
    }
    const article = details.article;
    if (article && before?.digest === (await articleDigest(article.text, article.truncated)))
      delete details.article;
    if (!visible()) return;
    const fields = choices(preview, card, details);
    if (!fields.length) {
      status.textContent = uiText('更新できる項目はありません。', 'No page updates found.');
      return;
    }
    status.textContent = uiText(
      '保存する項目を選んでください。選んだ項目だけを置き換えます。',
      'Choose what to save. Only selected fields will be replaced.',
    );
    const apply = button(
      uiText('選んだ項目を保存', 'Save selected fields'),
      async () => {
        const selected: PageDetails = {};
        for (const { input, select } of fields) if (input.checked) select(selected);
        if (!visible() || !Object.keys(selected).length) return;
        section.inert = true;
        try {
          if (!(await updatePageDetails(card, before, selected))) {
            preview.replaceChildren();
            status.textContent = uiText(
              'このカードは別の操作で変更されました。最新の内容を確認してください。',
              'This card has changed. Check the latest version.',
            );
            return;
          }
          if (visible()) await saved();
        } finally {
          section.inert = false;
        }
      },
      'primary',
    );
    apply.id = 'page-apply';
    const enable = () => {
      apply.disabled = !fields.some(({ input }) => input.checked);
    };
    for (const { input } of fields) input.onchange = enable;
    enable();
    preview.append(apply);
  });
  fetch.id = 'page-fetch';
  if (card.pageImage)
    section.append(el('small', 'url', uiText('ページの画像URL', 'Page image URL') + ' · ' + card.pageImage));
  section.append(
    el(
      'p',
      'help',
      uiText(
        '下のURLにログイン情報を送らずにアクセスします。画像はURLだけ取得します。',
        'Fetch this URL without signing in. Only the image URL is read.',
      ),
    ),
    el('small', 'page-source url', target.href),
    fetch,
    status,
    preview,
  );
  body.append(section);
}

function choices(preview: HTMLElement, card: Bookmark, details: PageDetails) {
  const fields: { input: HTMLInputElement; select: (selection: PageDetails) => void }[] = [];
  const add = (
    id: string,
    label: string,
    value: string,
    checked: boolean,
    select: (selection: PageDetails) => void,
  ) => {
    const row = el('div', 'page-choice');
    const heading = el('label', 'check');
    const input = el('input');
    input.type = 'checkbox';
    input.id = 'page-' + id;
    input.checked = checked;
    heading.append(input, label);
    row.append(heading, el('p', 'page-value plain', value));
    preview.append(row);
    fields.push({ input, select });
  };
  const { title, text, pageImage, article } = details;
  if (title && card.title !== title)
    add('title', uiText('タイトル', 'Title'), title, !card.title, (out) => {
      out.title = title;
    });
  if (text && card.text !== text)
    add('text', uiText('概要', 'Description'), text, !card.text && !card.textEdited, (out) => {
      out.text = text;
    });
  if (pageImage && card.pageImage !== pageImage)
    add(
      'image',
      uiText('ページの画像URL', 'Page image URL'),
      pageImage,
      card.pageImage === undefined && !attachmentSummary(card),
      (out) => {
        out.pageImage = pageImage;
      },
    );
  if (article) {
    add('article', uiText('記事本文', 'Article text'), article.text, false, (out) => {
      out.article = article;
    });
    if (article.truncated)
      preview.append(
        el(
          'small',
          'help',
          uiText('この記事は一部のみ保存されています。', 'Only part of this article was saved.'),
        ),
      );
  }
  return fields;
}
