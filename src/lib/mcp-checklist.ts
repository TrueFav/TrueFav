import { markdownChecklist } from './markdown';

// サーバーも端末も同じ Markdown 解析で、指定した全行のチェック欄だけを反転する。
// 元の文字列と同じ UTF-16 の位置で記号だけを差し替え、絵文字や改行をそのまま保つ。
export function setChecklistLines(source: string, lines: readonly number[], checked: boolean) {
  const selected = new Set(lines);
  if (!selected.size || selected.size !== lines.length) return;
  let start = 0;
  let result = '';
  for (const task of markdownChecklist(source)) {
    if (!selected.delete(task.line) || checked === task.checked) continue;
    result += source.slice(start, task.offset) + (checked ? 'x' : ' ');
    start = task.offset + 1;
  }
  if (selected.size) return;
  return result + source.slice(start);
}
