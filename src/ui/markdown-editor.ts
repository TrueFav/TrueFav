import { uiText } from '../lib/i18n';
import type { MarkdownTable } from '../lib/markdown';
import { serializeMarkdownTable } from '../lib/markdown-table';
import type { MemoRevision } from '../lib/memo-revisions';
import { gridEditor, type Cell } from './markdown-grid';
import { markdownHistory } from './markdown-history';
import { markdownNavigation } from './markdown-navigation';
import type { NoteLinkSource } from './markdown-link-picker';
import { markdownTools } from './markdown-tools';
import type { PreviewEvents } from './markdown-view';

export type TableFocus = Cell & { start: number };

type EditorOptions = {
  toolbar: HTMLElement;
  historyBar?: HTMLElement;
  preview: HTMLElement;
  render: (source: string, events: PreviewEvents, revision?: MemoRevision) => HTMLElement;
  feedback: (message: string) => void;
  links?: NoteLinkSource;
  showTable?: (focus: TableFocus) => void;
};

// 本文とプレビューで1つの履歴を使う。保存・下書きの通知先は常に本文の入力欄。
export function createMarkdownEditor(input: HTMLTextAreaElement, options: EditorOptions) {
  const { preview, toolbar, feedback } = options;
  let source = input.value;
  let writing = false;
  const tools = markdownTools(input, addTable, feedback);
  const historyBar = options.historyBar ?? toolbar;
  const history = markdownHistory(input, preview, historyBar, (text) => {
    write(text);
    paint();
  });
  const navigation = markdownNavigation(input, preview, toolbar, options.links, edit);
  preview.dataset.empty = uiText(
    '本文を入力すると、ここに表示されます。',
    'Start typing to see your preview.',
  );

  function tooLarge() {
    feedback(
      uiText(
        '表の編集は1,000セルまで、メモ全体は10万文字までです。',
        'Edit up to 1,000 cells per table and 100,000 characters per note.',
      ),
    );
  }

  function write(text: string) {
    source = text;
    writing = true;
    try {
      if (input.value !== text) input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } finally {
      writing = false;
    }
    feedback('');
  }

  function replace(start: number, end: number, text: string, field?: HTMLInputElement) {
    if (input.disabled || input.readOnly || input.value !== source) return false;
    const limit = input.maxLength < 0 ? 100000 : Math.min(100000, input.maxLength);
    if (source.length - (end - start) + text.length > limit) {
      tooLarge();
      return false;
    }
    history.capture();
    input.setRangeText(text, start, end, 'preserve');
    history.record(source, field);
    write(input.value);
    return true;
  }

  function edit(start: number, end: number, text: string, revision?: MemoRevision) {
    if (!replace(start, end, text)) return false;
    if (revision) history.revision = revision;
    paint();
    return true;
  }

  function paint(focus?: TableFocus) {
    if (preview.hidden) {
      // 切り替え式の画面では入力のたびに非表示の表や画像を生成しない。
      navigation.setHeadings([]);
      return;
    }
    const scroll = preview.scrollTop;
    // 編集中のセルは描き直さない。各表の長さの変化を後続の表・チェック・見出しの位置に加える。
    const tables: { element: HTMLTableElement; info: MarkdownTable; delta: number }[] = [];
    const headings: { node: HTMLHeadingElement; offset: number }[] = [];
    function position(offset: number) {
      let result = offset;
      for (const t of tables) if (t.info.end <= offset) result += t.delta;
      return result;
    }
    const body = options.render(
      source,
      {
        onCheck(offset, checked) {
          const pos = position(offset);
          if (
            preview.contains(body) &&
            /[ xX]/.test(source.charAt(pos)) &&
            replace(pos, pos + 1, checked ? 'x' : ' ')
          )
            navigation.refresh();
        },
        onTable: (element, info) => tables.push({ element, info, delta: 0 }),
        onHeading: (node, offset) => headings.push({ node, offset }),
      },
      history.revision,
    );
    if (!source.trim()) {
      preview.replaceChildren();
      navigation.setHeadings([]);
      return;
    }
    preview.replaceChildren(body);
    navigation.setHeadings(headings, position);
    let select: ReturnType<typeof gridEditor>;
    for (const table of tables) {
      const { element, info } = table;
      const controller = gridEditor(
        element,
        info,
        (next, target, field) => {
          if (!preview.contains(body)) return false;
          const start = position(info.start);
          const end = position(info.end);
          const text = serializeMarkdownTable(next, source.slice(start, end));
          if (!replace(start, end, text, field)) return false;
          if (target) paint({ start, ...target });
          else {
            table.delta = text.length - (info.end - info.start);
            navigation.refresh();
          }
          return true;
        },
        tooLarge,
      );
      if (focus?.start === info.start) select = controller;
    }
    preview.scrollTop = scroll;
    if (focus) select?.(focus);
  }

  function addTable() {
    // 本文や既存の表を途中で分断しない。選択中の文章も残す。
    const end = source.length;
    const gap = !end || source.endsWith('\n\n') ? '' : source.endsWith('\n') ? '\n' : '\n\n';
    const table = serializeMarkdownTable({
      rows: [
        ['', ''],
        ['', ''],
      ],
      align: ['left', 'left'],
    });
    if (!replace(end, end, gap + table)) return;
    const focus = { start: end + gap.length, row: 0, column: 0 };
    if (options.showTable) options.showTable(focus);
    else paint(focus);
  }

  input.addEventListener('input', (event) => {
    if (writing) return;
    history.record(source, event instanceof InputEvent ? event.inputType : undefined);
    source = input.value;
    feedback('');
    paint();
  });
  preview.addEventListener('input', (event) => event.stopPropagation());
  paint();
  return {
    tools,
    paint,
    edit,
    dismiss: navigation.dismiss,
    historyActions: history.actions,
    revision: () => history.revision,
    resumeLinks(noteLinks: NonNullable<MemoRevision['noteLinks']>) {
      history.revision = { memo: input.value, updatedAt: new Date().toISOString(), noteLinks };
      paint();
    },
  };
}
