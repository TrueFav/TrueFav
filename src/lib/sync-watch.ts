// 通信の完了・件数の変化を観測するだけで、進行中の同期は中断しない。
// タブの休止や端末のスリープによりタイマーが飛んだ区間は待ち時間に含めない。
// 20秒のネットワークタイムアウトより先に、通信状態の確認を促す。
const SAMPLE_MS = 3_000;
const QUIET_MS = 15_000;

export class SyncWatch {
  private timer?: ReturnType<typeof setInterval>;
  private activityAt = 0;
  private previous = 0;
  private delayed = false;
  private readonly visibilityChanged = () => this.activity();

  constructor(
    private readonly change: (delayed: boolean) => void,
    private readonly now = () => performance.now(),
    private readonly hidden = () => typeof document !== 'undefined' && document.hidden,
  ) {}

  start() {
    this.stop();
    this.previous = this.activityAt = this.now();
    if (typeof document !== 'undefined')
      document.addEventListener?.('visibilitychange', this.visibilityChanged);
    this.timer = setInterval(() => {
      const at = this.now();
      const gap = at - this.previous;
      this.previous = at;
      if (this.hidden() || gap > SAMPLE_MS * 2 || gap < 0) {
        this.activity();
      } else if (!this.delayed && at - this.activityAt >= QUIET_MS) {
        this.delayed = true;
        this.change(true);
      }
    }, SAMPLE_MS);
  }

  activity() {
    if (this.timer === undefined) return;
    this.activityAt = this.now();
    if (this.delayed) {
      this.delayed = false;
      this.change(false);
    }
  }

  stop() {
    if (typeof document !== 'undefined')
      document.removeEventListener?.('visibilitychange', this.visibilityChanged);
    clearInterval(this.timer);
    this.timer = undefined;
    this.delayed = false;
  }
}
