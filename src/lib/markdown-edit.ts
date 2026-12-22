// textarea の改行・選択位置に合わせて、変更する部分と変更後の選択範囲を返す。
function replace(start: number, end: number, text: string, from = text.length, to = from) {
  return { start, end, text, from: start + from, to: start + to };
}
export type MarkdownEdit = ReturnType<typeof replace>;
export type MarkdownFormat = 'bold' | 'italic' | 'heading' | 'link' | 'bullet' | 'number' | 'check' | 'code';

function lineStart(text: string, pos: number) {
  return pos ? text.lastIndexOf('\n', pos - 1) + 1 : 0;
}

const quote = /^ {0,3}>[ \t]?/;
const item = /^([ \t]*)([-+*]|(\d{1,9})[.)])(?:[ \t]+|$)(?:\[([ xX])\](?:[ \t]+|$))?/;
const indented = /^(?: {4}|\t)/;

// プレビューと同じ長さ・種類のフェンスが閉じるまで、コードのサンプルには手を加えない。
function inCode(text: string, start: number) {
  let fence = '';
  let quoted = false;
  let code = false;
  let blank = true;
  for (const raw of text.slice(0, start).split('\n')) {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(quoted ? raw.replace(quote, '') : raw);
      if (close?.[1].startsWith(fence)) fence = '';
    } else {
      code = (code || blank) && indented.test(raw);
      if (!code) {
        quoted = quote.test(raw);
        fence = /^ {0,3}(`{3,}|~{3,})/.exec(raw.replace(quote, ''))?.[1] ?? '';
      }
    }
    blank = !raw.trim();
  }
  return !!fence;
}

export function continueMarkdownList(text: string, pos: number) {
  const start = lineStart(text, pos);
  const end = text.indexOf('\n', pos);
  const line = text.slice(start, end < 0 ? undefined : end);
  const leader = quote.exec(line)?.[0] ?? '';
  const value = line.slice(leader.length);
  const match = item.exec(value);
  if (!match || /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,})$/.test(value)) return;
  const [prefix, indent, marker, number, task] = match;
  const body = start + leader.length + prefix.length;
  if (pos < body || inCode(text, start)) return;

  // 空行の後の字下げはコード。親のある入れ子の箇条書きは字下げを引き継ぐ。
  if (!leader && indented.test(line)) {
    let cursor = start;
    while (cursor) {
      const previous = lineStart(text, cursor - 1);
      const before = text.slice(previous, cursor - 1);
      if (!indented.test(before)) {
        if (!before.trim()) return;
        break;
      }
      cursor = previous;
    }
    if (!cursor) return;
  }
  if (!value.slice(prefix.length).trim()) return replace(start + leader.length, start + line.length, '');
  if (number === '999999999') return;
  const next = number ? String(Number(number) + 1).padStart(number.length, '0') + marker.at(-1) : marker;
  return replace(pos, pos, '\n' + leader + indent + next + (task === undefined ? ' ' : ' [ ] '));
}

function block(format: MarkdownFormat, source: string, from: number, to: number) {
  const start = lineStart(source, from);
  const next = source.indexOf('\n', to > from ? to - 1 : to);
  const end = next < 0 ? source.length : next;
  const lines = source
    .slice(start, end)
    .split('\n')
    .map((line) => {
      const leader = /^(?: {0,3}>[ \t]?)?[ \t]*/.exec(line)![0];
      const value = line.slice(leader.length);
      const list = item.exec(value);
      const heading = /^#{1,6}(?:[ \t]+|$)/.exec(value);
      const kind = heading
        ? 'heading'
        : !list
          ? undefined
          : list[4] !== undefined
            ? 'check'
            : list[3]
              ? 'number'
              : 'bullet';
      return { line, leader, kind, body: value.slice((list ?? heading)?.[0].length ?? 0) };
    });
  const clear =
    lines.every((row) => !row.line.trim() || row.kind === format) && lines.some((row) => row.kind);
  let number = 0;
  const text = lines
    .map(({ line, leader, body, kind }) => {
      if (lines.length > 1 && !line.trim()) return line;
      if (clear) return leader + body;
      if (kind === format && format !== 'number') return line;
      const marker =
        format === 'heading'
          ? '# '
          : format === 'check'
            ? '- [ ] '
            : format === 'number'
              ? ++number + '. '
              : '- ';
      return leader + marker + body;
    })
    .join('\n');
  if (from !== to) return replace(start, end, text, 0, text.length);
  const pos = Math.max(lines[0].leader.length, text.length - (end - from));
  return replace(start, end, text, pos);
}

export function formatMarkdown(
  format: MarkdownFormat,
  source: string,
  from: number,
  to: number,
  linkLabel: string,
) {
  if (format !== 'bold' && format !== 'italic' && format !== 'code' && format !== 'link')
    return block(format, source, from, to);

  // 強調記号のすぐ内側が空白だと太字・斜体にならない。
  let value = source.slice(from, to);
  if (value.trim() && format !== 'code') {
    from += value.length - value.trimStart().length;
    to -= value.length - value.trimEnd().length;
    value = value.trim();
  }
  if (format === 'link') {
    if (/[\n[\]]/.test(value)) return;
    if (/^https?:\/\/\S+$/i.test(value))
      return replace(from, to, '[' + linkLabel + '](' + value + ')', 1, 1 + linkLabel.length);
    const target = 'https://';
    const prefix = '[' + (value || linkLabel) + '](';
    return replace(from, to, prefix + target + ')', prefix.length, prefix.length + target.length);
  }

  if (format === 'code' && value.includes('\n')) {
    const fence = '`'.repeat(1 + longestTicks(value, 2));
    const prefix = (from && source[from - 1] !== '\n' ? '\n' : '') + fence + '\n';
    const suffix =
      (value.endsWith('\n') ? '' : '\n') + fence + (source[to] && source[to] !== '\n' ? '\n' : '');
    return replace(from, to, prefix + value + suffix, prefix.length, prefix.length + value.length);
  }
  const mark = format === 'bold' ? '**' : format === 'italic' ? '*' : '`'.repeat(longestTicks(value) + 1);
  const len = mark.length;
  if (source.slice(from - len, from) === mark && source.slice(to, to + len) === mark) {
    const double =
      format === 'italic' && source[from - 2] === '*' && source[to + 1] === '*' && source[from - 3] !== '*';
    if (!double) return replace(from - len, to + len, value, 0, value.length);
  }
  const styled = value
    .split('\n')
    .map((line) => {
      if (!line.trim() && value.includes('\n')) return line;
      if (
        line.length >= len * 2 &&
        line.startsWith(mark) &&
        line.endsWith(mark) &&
        !(format === 'italic' && line.startsWith('**') && !line.startsWith('***'))
      )
        return line.slice(len, -len);
      return mark + line + mark;
    })
    .join('\n');
  const margin = styled.length === value.length + len * 2 && !value.includes('\n') ? len : 0;
  return replace(from, to, styled, margin, styled.length - margin);
}

function longestTicks(value: string, longest = 0) {
  for (const ticks of value.matchAll(/`+/g)) longest = Math.max(longest, ticks[0].length);
  return longest;
}
