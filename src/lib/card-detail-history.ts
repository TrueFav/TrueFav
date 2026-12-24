// 履歴は開いた画面の中だけで使う。カード本文を複製せず、IDと復帰位置を渡す。
export function cardDetailHistory<T>(initial: T) {
  const entries = [initial];
  let index = 0;
  return {
    get current() {
      return entries[index];
    },
    get canBack() {
      return index > 0;
    },
    get canForward() {
      return index + 1 < entries.length;
    },
    // 一覧の隣のカードへの移動は、内部リンクをたどった回数に数えない。
    replace(next: T) {
      entries.splice(index, entries.length, next);
      return next;
    },
    visit(next: T) {
      entries.splice(index + 1, entries.length, next);
      if (entries.length > 64) entries.shift();
      index = entries.length - 1;
      return next;
    },
    back() {
      if (index) index--;
      return entries[index];
    },
    forward() {
      if (index + 1 < entries.length) index++;
      return entries[index];
    },
    reset(next: T) {
      entries.splice(0, entries.length, next);
      index = 0;
    },
  };
}
