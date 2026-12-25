// ヘッダーで確定した列数を超えた時点で止める。巨大な行をカンマで一括分割しない。
// 引用符内の改行と二重引用符を扱い、列ずれや閉じ忘れがあればファイル全体を中止する。
export function* csvRows(text: string, pos: number, width?: number) {
  const plain = /[^",\r\n]*/y;
  while (pos < text.length) {
    if (text[pos] === '\r' || text[pos] === '\n') {
      pos++;
      continue;
    }
    const row: string[] = [];
    for (;;) {
      if (row.length >= (width ?? 128)) throw new SyntaxError();
      if (text[pos] === '"') {
        const start = ++pos;
        for (;;) {
          const end = text.indexOf('"', pos);
          if (end < 0) throw new SyntaxError();
          pos = end + 1;
          if (text[pos] !== '"') {
            row.push(text.slice(start, end).replaceAll('""', '"').replace(/\r\n?/g, '\n'));
            break;
          }
          pos++;
        }
      } else {
        plain.lastIndex = pos;
        row.push(plain.exec(text)![0]);
        pos = plain.lastIndex;
      }
      if (text[pos] !== ',') break;
      pos++;
    }
    if ((width && row.length !== width) || (pos < text.length && text[pos] !== '\r' && text[pos] !== '\n'))
      throw new SyntaxError();
    yield row;
  }
}
