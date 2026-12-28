import { detailTarget } from '../lib/card-detail-target';
import { inProfile } from '../lib/profile-context';
import {
  listPositionLimit,
  onRecordingChanged,
  recentCards,
  saveListPosition,
  type ListPosition,
} from '../lib/recent-cards';
import type { Favorite } from '../lib/types';

interface ListView {
  items(): readonly Favorite[];
  pageSize: number;
  extend(count: number): void;
  capture(): ListPosition | undefined;
  row(id: string): HTMLElement | undefined;
}

// 最初の描画で大量のカードを一度に読み込まない。位置が変わったら現在の並びで探す。
export function resumePage(items: readonly Favorite[], saved: ListPosition, pageSize: number) {
  if (!Number.isFinite(saved.top) || !Number.isSafeInteger(saved.count) || saved.count < 1) return;
  const target = detailTarget(items, saved);
  if (!target) return;
  const index = items.indexOf(target);
  if (index >= listPositionLimit) return;
  // 複数列の段組みは表示件数で隣のカードが変わる。前回と同じ件数まで開く。
  const required = Math.max(index + 1, saved.count);
  return Math.min(listPositionLimit, items.length, Math.ceil(required / pageSize) * pageSize);
}

// 通常起動の1回だけ復元。同期や検索のたびに過去の位置へ戻さない。
export function createListPosition(view: ListView, ordinary: () => boolean) {
  const startup = new AbortController();
  const { signal } = startup;
  const cancel = () => startup.abort();
  for (const event of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'hashchange', 'pagehide'])
    window.addEventListener(event, cancel, { signal, capture: true, passive: true });

  let generation: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function allowed() {
    return !inProfile() && !document.body.hidden && !document.querySelector('dialog[open]') && ordinary();
  }

  function flush() {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    if (!generation || !allowed()) return;
    const top = window.scrollY <= 1;
    const saved = top ? undefined : view.capture();
    if (top || saved) void saveListPosition(generation, saved).catch(() => {});
  }

  function moved() {
    if (!generation || !allowed() || !signal.aborted) return;
    clearTimeout(timer);
    timer = setTimeout(flush, 250);
  }

  function restore(saved: ListPosition) {
    const count = resumePage(view.items(), saved, view.pageSize);
    if (!count || !allowed() || signal.aborted) return cancel();
    view.extend(count);

    // 起動直後の画像と段組みの高さが落ち着くまでだけ補正する。操作が始まったら即座に譲る。
    function align() {
      if (signal.aborted) return;
      const row = view.row(saved.id);
      if (!row?.isConnected || !allowed()) return cancel();
      const { top, height } = row.getBoundingClientRect();
      const wanted = Math.min(innerHeight / 2, Math.max(1 - height, saved.top));
      if (Math.abs(top - wanted) >= 1) window.scrollBy({ top: top - wanted, behavior: 'instant' });
    }
    align();
    requestAnimationFrame(align);
    setTimeout(align, 150);
    setTimeout(align, 500);
    setTimeout(cancel, 600);
  }

  async function read(resume: boolean) {
    generation = undefined;
    clearTimeout(timer);
    timer = undefined;
    const history = await recentCards().catch(() => undefined);
    generation = history?.generation;
    if (resume && history?.position) restore(history.position);
    else cancel();
  }

  return function start(resume: boolean) {
    if (inProfile()) return cancel();
    window.addEventListener('scroll', moved, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flush();
    });
    window.addEventListener('pagehide', flush);
    onRecordingChanged(() => void read(false));
    void read(resume);
  };
}
