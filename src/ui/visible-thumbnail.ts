import { watchForegroundImage } from './foreground-image';

type Consumer = { enabled: () => boolean; show: (url?: string) => void };
type Task = {
  consumers: Set<Consumer>;
  controller: AbortController;
  run: (signal: AbortSignal) => Promise<string | undefined>;
};

// 同じ作品を待つ一覧と詳細で照会を共有する。取得したURLは画面の短期記録に限る。
export function visibleThumbnails() {
  const cached = new Map<string, { expires: number; url?: string }>();
  const waiting = new Map<string, Task>();
  const running = new Map<string, Task>();

  function deliver(task: Task, url?: string) {
    for (const consumer of task.consumers) if (consumer.enabled()) consumer.show(url);
  }

  async function resolve(key: string, task: Task) {
    const { signal } = task.controller;
    try {
      const url = await task.run(signal).catch(() => undefined);
      if (signal.aborted) return;
      if (cached.size >= 256) cached.delete(cached.keys().next().value!);
      cached.set(key, { url, expires: Date.now() + (url ? 300_000 : 30_000) });
      deliver(task, url);
    } finally {
      if (running.get(key) === task) running.delete(key);
      pump();
    }
  }

  function pump() {
    for (const [key, task] of waiting) {
      if (running.size >= 2) return;
      waiting.delete(key);
      if (![...task.consumers].some((client) => client.enabled())) continue;
      if (!navigator.onLine) {
        deliver(task);
        continue;
      }
      running.set(key, task);
      void resolve(key, task);
    }
  }

  function subscribe(key: string, run: Task['run'], consumer: Consumer) {
    const hit = cached.get(key);
    if (hit && hit.expires > Date.now()) {
      consumer.show(hit.url);
      return;
    }
    let task = running.get(key) ?? waiting.get(key);
    if (!task) {
      task = { consumers: new Set(), controller: new AbortController(), run };
      waiting.set(key, task);
    }
    task.consumers.add(consumer);
    pump();
    return () => {
      if (!task.consumers.delete(consumer) || task.consumers.size) return;
      task.controller.abort();
      if (waiting.get(key) === task) waiting.delete(key);
      if (running.get(key) === task) running.delete(key);
      queueMicrotask(pump);
    };
  }

  function watch(
    image: HTMLImageElement,
    key: string,
    run: Task['run'],
    enabled: () => boolean,
    done: Consumer['show'],
    retry = false,
  ) {
    if (retry) cached.delete(key);
    return watchForegroundImage(image, enabled, done, (show) => {
      let cancel: (() => void) | undefined;
      let stopped = false;
      const observer = new IntersectionObserver((entries) => {
        if (stopped) return;
        if (!entries.at(-1)?.isIntersecting || !enabled() || document.hidden) {
          cancel?.();
          cancel = undefined;
          return;
        }
        cancel ??= subscribe(key, run, {
          enabled,
          show: (src) => {
            stopped = true;
            observer.disconnect();
            show(src);
          },
        });
      });
      observer.observe(image);
      return () => {
        stopped = true;
        observer.disconnect();
        cancel?.();
      };
    });
  }

  return {
    watch,
    clear() {
      for (const task of running.values()) task.controller.abort();
      running.clear();
      waiting.clear();
      cached.clear();
    },
  };
}
