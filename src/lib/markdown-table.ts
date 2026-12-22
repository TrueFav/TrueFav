import Papa from 'papaparse';
import { markdownTableMarkers, type MarkdownTable } from './markdown';

function tableCell(value: string, protectOpeners = false) {
  const text = value.replace(/\r\n?|\n/g, ' ').trim();
  const parts: string[] = [];
  let start = 0;
  // 入力欄には元の Markdown をそのまま出すため、未保護の区切りだけをエスケープする。
  for (const pos of markdownTableMarkers(text, protectOpeners)) {
    parts.push(text.slice(start, pos), '\\');
    start = pos;
  }
  return parts.join('') + text.slice(start);
}

// 元の表があれば字下げと改行形式を継承する。末尾の改行は置換範囲の外。
export function serializeMarkdownTable(
  { rows, align }: Pick<MarkdownTable, 'rows' | 'align'>,
  original = '',
): string {
  const width = rows.reduce((max, row) => Math.max(max, row.length), align.length);
  if (!rows.length || !width) return '';
  const indent = /^ {0,3}/.exec(original)![0];
  const newline = /\r\n?|\n/.exec(original)?.[0] ?? '\n';
  const line = (cells: string[]) => indent + '| ' + cells.join(' | ') + ' |';
  const lines = rows.map((row) => {
    const cells = Array.from({ length: width }, (_, column) => tableCell(row[column] ?? ''));
    const text = line(cells);
    if (!/\x60|\[\[/.test(text)) return text;
    // 書きかけのコードや [[ が隣のセルの記号で閉じる場合だけ、未完の開始記号も保護する。
    const boundaries = markdownTableMarkers(text);
    let pos = indent.length;
    for (const [i, cell] of cells.entries()) {
      pos += cell.length + 3;
      if (pos !== boundaries[i + 1]) return line(cells.map((value) => tableCell(value, true)));
    }
    return text;
  });
  lines.splice(
    1,
    0,
    line(
      Array.from({ length: width }, (_, column) =>
        align[column] === 'center' ? ':---:' : align[column] === 'right' ? '---:' : '---',
      ),
    ),
  );
  return lines.join(newline);
}

// 表計算ソフトの TSV。末尾の行区切りを一つだけ外し、末尾の空セルと途中の空行は残す。
export function parseTablePaste(text: string): string[][] {
  const source = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const { data, errors } = Papa.parse<string[]>(source, { delimiter: '\t', newline: '\n' });
  // 対応する引用符がなければ通常の文章として扱い、入力した文字を失わない。
  if (errors.length) return source.split('\n').map((line) => line.split('\t'));
  return data.map((row) => row.map((value) => value.replaceAll('\n', ' ')));
}
