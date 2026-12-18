import type { Job } from './contract';

// 追加機能が予約に失敗しても、一覧の読み込み結果や他の機能には影響させない。
export function createJobs(jobs: Job[], onError: () => void) {
  const timers: ReturnType<typeof setInterval>[] = [];

  async function schedule(job: Job, periodic = false) {
    try {
      await job.schedule(periodic);
    } catch {
      onError();
    }
  }

  return {
    afterRefresh() {
      for (const job of jobs) void schedule(job);
    },
    start() {
      if (timers.length) return;
      for (const job of jobs) {
        if (job.intervalMs && job.intervalMs > 0)
          timers.push(setInterval(() => void schedule(job, true), job.intervalMs));
      }
    },
    stop() {
      for (const timer of timers) clearInterval(timer);
      timers.length = 0;
    },
  };
}
