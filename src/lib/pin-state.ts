// カードとタグは別々に並べる。order が大きい順に表示し、0 は古い端末で復活させないための解除記録。
// ID・位置・変更時刻だけを同期する。タイトル、検索条件、端末の表示設定は含めない。
// at はピン留め・解除の時刻。移動だけでは、他端末で解除済みのピンを復活させない。
export type PinMark = { id: string; at: number; order: number; movedAt?: number };
export type PinState = { version: 1; cards: PinMark[]; tags: PinMark[] };
export type PinKind = 'card' | 'tag';
const base = 2 ** 40;
const byId = (a: PinMark, b: PinMark) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
export function parseMarks(input: unknown, kind: PinKind) {
  if (!Array.isArray(input)) throw Error('Invalid pin list');
  const seen = new Set<string>();
  return input
    .map((row): PinMark => {
      const { id, at, order, movedAt } = row ?? {};
      const moved = movedAt !== undefined;
      if (
        typeof id !== 'string' ||
        !id.trim() ||
        id.length > (kind === 'card' ? 8500 : 80) ||
        seen.has(id) ||
        !Number.isSafeInteger(at) ||
        at < 1 ||
        at >= Number.MAX_SAFE_INTEGER ||
        !Number.isSafeInteger(order) ||
        order < 0 ||
        (moved &&
          (!order ||
            !Number.isSafeInteger(movedAt) ||
            movedAt <= at ||
            movedAt >= Number.MAX_SAFE_INTEGER)) ||
        Object.keys(row).length !== (moved ? 4 : 3)
      )
        throw Error('Invalid pin');
      seen.add(id);
      return moved ? { id, at, order, movedAt } : { id, at, order };
    })
    .sort(byId);
}
export function parsePinState(input: unknown): PinState {
  const state = input as PinState;
  if (state?.version !== 1 || Object.keys(state).length !== 3) throw Error('Invalid pin data');
  return { version: 1, cards: parseMarks(state.cards, 'card'), tags: parseMarks(state.tags, 'tag') };
}

// 同じミリ秒に異なる端末で操作しても、どちらから読み始めても同じ順序に収束する。解除を優先。
function prefer(mark: PinMark, old: PinMark) {
  if (mark.at !== old.at) return mark.at > old.at;
  if (!mark.order || !old.order) return !mark.order && !!old.order;
  const moved = mark.movedAt ?? mark.at;
  const previous = old.movedAt ?? old.at;
  return moved !== previous ? moved > previous : mark.order < old.order;
}
function combine(a: PinMark[], b: PinMark[]) {
  const result = new Map(a.map((mark) => [mark.id, mark]));
  for (const mark of b) {
    const old = result.get(mark.id);
    if (!old || prefer(mark, old)) result.set(mark.id, mark);
  }
  return [...result.values()].sort(byId);
}
export function mergePins(a: PinState, b: PinState): PinState {
  return { version: 1, cards: combine(a.cards, b.cards), tags: combine(a.tags, b.tags) };
}

export function pinnedIds(marks: readonly PinMark[]) {
  return marks
    .filter((m) => m.order > 0)
    .sort((a, b) => b.order - a.order || byId(a, b))
    .map((m) => m.id);
}
export function changeMark(id: string, order: number, old?: PinMark, now = Date.now()): PinMark {
  return { id, order, at: Math.max(now, (old?.at ?? 0) + 1) };
}

// 先頭へのピン留めと末尾への復元は、既存のピンの時刻を変えない。旧設定は最も古い版として扱う。
export function addPins(
  marks: PinMark[],
  ids: readonly string[],
  position: 'first' | 'last',
  legacy = false,
) {
  const byKey = new Map(marks.map((mark) => [mark.id, mark]));
  const added = [...new Set(ids)].filter((id) => !byKey.get(id)?.order);
  if (!added.length) return marks;
  const active = marks.filter((m) => m.order);
  const first = active.reduce((n, m) => Math.max(n, m.order), base);
  const last = active.reduce((n, m) => Math.min(n, m.order), base);
  if (last <= added.length || first + added.length >= Number.MAX_SAFE_INTEGER) {
    const current = pinnedIds(marks);
    return applyOrder(marks, position === 'first' ? [...added, ...current] : [...current, ...added]);
  }
  let order = position === 'first' ? first + added.length : last - 1;
  for (const id of added) {
    const old = byKey.get(id);
    byKey.set(id, changeMark(id, order--, old, legacy ? 1 : undefined));
  }
  return [...byKey.values()].sort(byId);
}

// 並べ替えた位置だけ更新する。同順位があるときは、順番が一意になるよう振り直す。
function applyOrder(marks: PinMark[], ids: string[]) {
  const byKey = new Map(marks.map((mark) => [mark.id, mark]));
  const slots = marks
    .filter((m) => m.order)
    .map((m) => m.order)
    .sort((a, b) => b - a);
  const reset = slots.length !== ids.length || new Set(slots).size !== slots.length;
  ids.forEach((id, i) => {
    const old = byKey.get(id);
    const order = reset ? base + ids.length - i : slots[i];
    if (!old?.order) byKey.set(id, changeMark(id, order, old));
    else if (old.order !== order) {
      const movedAt = Math.max(Date.now(), (old.movedAt ?? old.at) + 1);
      byKey.set(id, { ...old, order, movedAt });
    }
  });
  return [...byKey.values()].sort(byId);
}

// 絞り込み中やページ送り中でも、表示していないピンの位置は変えない。
export function arrangePins(marks: PinMark[], visible: readonly string[]) {
  const selected = new Set(visible);
  const current = pinnedIds(marks);
  let i = 0;
  const next = current.map((id) => (selected.has(id) ? visible[i++] : id));
  if (i !== visible.length) throw Error('Pin selection changed');
  return current.every((id, index) => next[index] === id) ? marks : applyOrder(marks, next);
}
