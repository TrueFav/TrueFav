import { uiText } from '../lib/i18n';
import type { NotionColumns } from '../lib/migration-csv';
import { button, el } from './elements';

// 任意列に迷った場合は取り込まない。項目の値は表示せず、列名だけで対応を選ぶ。
export function chooseNotionColumns(names: string[]) {
  const overlay = el('dialog', 'dialog migration-preview migration-notion');
  const heading = el('div', 'dialog-heading');
  const title = el('h2', '', uiText('Notionの列を選択', 'Choose Notion columns'));
  title.id = 'notion-columns-title';
  heading.append(title);
  overlay.setAttribute('aria-labelledby', title.id);
  const body = el('div', 'dialog-body');
  body.append(
    el(
      'p',
      '',
      uiText(
        'URL列は必須です。リンクのない行と選ばなかった列は取り込みません。タグはカンマで区切ります。',
        'Choose a URL column. Rows without links and unselected columns are skipped. Tags are separated by commas.',
      ),
    ),
  );
  const footer = el('div', 'dialog-footer');
  overlay.append(heading, body, footer);

  function column(field: keyof NotionColumns, label: string, match: RegExp) {
    const group = el('label', 'notion-column');
    const select = el('select', 'text-input');
    select.name = field;
    select.required = field === 'url';
    const empty = el(
      'option',
      '',
      select.required ? uiText('列を選択', 'Choose a column') : uiText('取り込まない', 'Skip column'),
    );
    empty.value = '';
    select.append(empty);
    const matches: string[] = [];
    names.forEach((name, i) => {
      const option = el('option', '', name);
      option.value = String(i);
      if (match.test(name.normalize('NFKC'))) matches.push(option.value);
      select.append(option);
    });
    select.value = matches.length === 1 ? matches[0] : '';
    group.append(el('span', '', label), select);
    body.append(group);
    return select;
  }
  const fields = [
    column('url', 'URL', /^(url|link|website|リンク|ウェブサイト|링크|웹사이트|链接|連結|网址|網址)$/i),
    column(
      'title',
      uiText('タイトル', 'Title'),
      /^(name|title|名前|タイトル|이름|제목|名称|名稱|标题|標題)$/i,
    ),
    column('tags', uiText('マイタグ', 'My tags'), /^(tags?|タグ|태그|标签|標籤)$/i),
    column('note', uiText('メモ', 'Note'), /^(notes?|memo|メモ|備考|메모|비고|备注|備註)$/i),
  ];
  const cancel = button(uiText('キャンセル', 'Cancel'), 'button secondary', () => overlay.close());
  const next = button(uiText('取り込み内容を確認', 'Preview import'), 'button primary', () =>
    overlay.close('preview'),
  );
  const warning = el(
    'p',
    'migration-help',
    uiText('同じ列は1回だけ選べます。', 'Choose each column only once.'),
  );
  warning.setAttribute('role', 'status');
  body.append(warning);
  footer.append(cancel, next);
  function refresh() {
    const selected = fields.map((select) => select.value).filter(Boolean);
    warning.hidden = new Set(selected).size === selected.length;
    next.disabled = !warning.hidden || !fields[0].value;
  }
  body.addEventListener('change', refresh);
  return new Promise<NotionColumns | undefined>((resolve) => {
    overlay.addEventListener(
      'close',
      () => {
        overlay.remove();
        if (overlay.returnValue !== 'preview' || next.disabled) return resolve(undefined);
        const columns: NotionColumns = { url: Number(fields[0].value) };
        for (const select of fields.slice(1)) {
          if (select.value) columns[select.name as keyof NotionColumns] = Number(select.value);
        }
        resolve(columns);
      },
      { once: true },
    );
    document.body.append(overlay);
    refresh();
    overlay.showModal();
  });
}
