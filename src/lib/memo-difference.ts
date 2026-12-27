export interface Fragment {
  text: string;
  changed: boolean;
}

// 同じ行番号で比較できる場合はチェック欄などの変更箇所だけに絞る。
// 行の挿入・削除や大量の変更では共通の前後だけを除き、比較の時間と表示要素数を抑える。
export function memoDifference(before: string, after: string) {
  const removed: Fragment[] = [],
    added: Fragment[] = [];
  function compare(a: string, b: string) {
    const left = Array.from(a),
      right = Array.from(b);
    const shortest = Math.min(left.length, right.length);
    let start = 0,
      tail = 0;
    while (start < shortest && left[start] === right[start]) start++;
    while (tail < shortest - start && left[left.length - 1 - tail] === right[right.length - 1 - tail]) tail++;
    function append(target: Fragment[], chars: string[]) {
      if (start) target.push({ text: chars.slice(0, start).join(''), changed: false });
      if (start + tail < chars.length)
        target.push({ text: chars.slice(start, chars.length - tail).join(''), changed: true });
      if (tail) target.push({ text: chars.slice(-tail).join(''), changed: false });
    }
    append(removed, left);
    append(added, right);
  }
  const a = before.split(/(?<=\n)/),
    b = after.split(/(?<=\n)/);
  if (a.length === b.length && a.length <= 300) {
    a.forEach((line, i) => compare(line, b[i]));
  } else compare(before, after);
  return { removed, added };
}
