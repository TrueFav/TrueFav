import { currentLanguage, uiText } from '../../lib/i18n';
import { sharingExpiresAt } from '../../lib/mcp-duration';
import { preparePagedIndex } from '../../lib/mcp-paged';
import { detailUsage } from '../../lib/mcp-remote';
import { maxBytes, previewRemoteBytes } from '../../lib/mcp-remote-index';
import { targetPartBytes } from '../../lib/mcp-split';
import { el } from '../elements';
import { library } from '../library-state';
import { automaticPending } from './automatic';
import { hint, type Remote, type RequestCount } from './common';
import { selectedCount, type ShareSelection } from './scope';

function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? Math.ceil(bytes / 1024) + ' KiB' : (bytes / 1024 / 1024).toFixed(2) + ' MiB';
}
const capacity = (bytes: number) => fileSize(bytes) + ' / 4 MiB';
const indexLabel = () => uiText('検索索引', 'Search index');
const catalogLabel = () => uiText('索引の目次', 'Search catalog');
const indexSize = (bytes: number, pages?: number) =>
  !pages ? capacity(bytes) : uiText('{0}（{1}ファイル）', '{0} ({1} files)', capacity(bytes), pages);
const detailLabel = () => uiText('詳細データ', 'Card details');
export const splitLimit = () =>
  uiText(
    '索引または詳細の上限を超えています。タグで絞るか、共有する内容を減らしてください。',
    'The index or details exceed the limit. Narrow the tag or share less content.',
  );
const detailSize = (bytes: number, parts: number) =>
  uiText('{0}（{1} / 8ファイル）', '{0} ({1} of 8 files)', fileSize(bytes), parts);

// 容量の上限内でも、件数や1回に処理する量によってサーバーの処理時間を超えることがある。
// 試験時の目安だけを伝え、別の運用環境を使う人の共有は制限しない。
function loadWarning(count = 0, bytes = 0, largest = 0) {
  return count > 120 || bytes > targetPartBytes || largest > targetPartBytes
    ? uiText(
        '容量の上限内でもサーバーの処理時間を超えることがあります。更新や検索に失敗するときは、対象のタグを絞るか、メモ全文や記事本文を外してください。',
        'Large shares may time out even within the storage limits. If updates or searches fail, narrow the tag selection or exclude full notes or articles.',
      )
    : '';
}

export function renderStats(summary: HTMLElement, state?: Remote, checked?: RequestCount) {
  summary.replaceChildren();
  summary.hidden = !state;
  if (!state) return;
  const expired = sharingExpiresAt(state) <= Date.now();
  const warning = state.paused || state.problem || state.unverified || expired;
  const title = state.paused
    ? uiText('クラウド共有の解除待ち', 'Cloud disconnection pending')
    : state.problem || state.unverified
      ? uiText('共有の更新に失敗しました', 'Sharing update failed')
      : expired
        ? uiText('検索期限が切れました', 'Search expired')
        : uiText('クラウドの検索データ', 'Cloud search data');
  summary.classList.toggle('is-warning', warning);
  const grid = el('dl');
  const metric = (name: string, value: string) => {
    const item = el('div');
    item.append(el('dt', '', name), el('dd', '', value));
    grid.append(item);
    return item;
  };
  const date = (time: number) =>
    new Date(time).toLocaleString(currentLanguage(), { dateStyle: 'short', timeStyle: 'short' });
  const { sharedCount, totalCount, sharedBytes, updatedAt } = state;
  metric(
    uiText('前回の共有件数 / 全体', 'Last shared / total'),
    sharedCount != null && totalCount != null ? sharedCount + ' / ' + totalCount : '—',
  );
  const size = metric(
    state.split ? indexLabel() : uiText('使用容量', 'Storage used'),
    sharedBytes != null ? indexSize(sharedBytes, state.indexPages) : '—',
  );
  if (state.catalogBytes) metric(catalogLabel(), fileSize(state.catalogBytes));
  if (state.split)
    metric(
      detailLabel(),
      state.detailBytes != null && state.detailParts != null
        ? detailSize(state.detailBytes, state.detailParts)
        : '—',
    );
  if (sharedBytes != null) {
    const meter = el('meter');
    meter.max = maxBytes;
    meter.high = maxBytes * 0.9;
    meter.optimum = 0;
    meter.value = sharedBytes;
    meter.setAttribute('aria-label', uiText('使用容量', 'Storage used'));
    size.append(meter);
  }
  metric(uiText('最終更新', 'Last shared'), updatedAt ? date(updatedAt) : '—');
  metric(uiText('検索期限', 'Search until'), updatedAt ? date(sharingExpiresAt(state)) : '—');
  summary.append(el('strong', '', title), grid);
  if (state.split) {
    const advice = loadWarning(sharedCount, sharedBytes, state.largestPartBytes);
    if (advice) summary.append(hint(advice));
  }
  if (state.allowed.length) {
    metric(
      uiText('変更の最終受信', 'Last AI change received'),
      state.receivedAt ? date(state.receivedAt) : '—',
    );
    metric(
      uiText('端末への最終反映', 'Last AI change applied on this device'),
      state.appliedAt ? date(state.appliedAt) : '—',
    );
    if (state.receiveFailed)
      summary.append(
        hint(
          uiText(
            'AIとの更新が完了していません。接続と変更履歴を確認してください。',
            'AI updates are incomplete. Check the connection and change history.',
          ),
        ),
      );
    summary.append(
      hint(
        checked?.key === state.key
          ? uiText(
              '確認が必要な変更 {0}件（{1} 時点・最大20件表示）',
              'Changes to review: {0} (as of {1}, up to 20 shown)',
              checked.count,
              date(checked.time),
            )
          : state.automaticOps?.length
            ? uiText('AIの変更を自動で反映', 'Apply AI changes automatically') + ' · ' + uiText('オン', 'On')
            : automaticPending(),
      ),
    );
  } else summary.append(hint(uiText('読み取り専用', 'Read-only access')));
}

// 共有前の見積もり。設定変更・「戻る」・パネルを閉じる操作で前の計算を止める。
export function capacityPreview(start: HTMLButtonElement) {
  const count = el('strong');
  count.setAttribute('aria-live', 'polite');
  const usage = hint('');
  usage.id = 'remote-usage';
  usage.setAttribute('aria-live', 'polite');
  let measuring: AbortController | undefined;
  function cancel() {
    measuring?.abort();
    measuring = undefined;
  }
  function preview({ scope, details }: ShareSelection, allow: boolean) {
    start.disabled = !allow;
    count.textContent = uiText('共有対象は{0}件です。', '{0} cards to share.', selectedCount(scope));
    cancel();
    usage.textContent = '';
    if (start.disabled) return;
    const { signal } = (measuring = new AbortController());
    if (details) {
      start.disabled = true;
      usage.className = 'field-hint';
      usage.textContent = uiText('処理中…', 'Working…');
      // 連続入力時に古い集計を破棄し、対象のカードと本文だけを端末内で見積もる。
      const timer = setTimeout(async () => {
        try {
          const result = await preparePagedIndex(scope, details, signal);
          if (signal.aborted) return;
          const stats = detailUsage(result.parts);
          const bytes = new TextEncoder().encode(result.text).length;
          const indexBytes = 'indexBytes' in result ? result.indexBytes : bytes;
          count.textContent = uiText('共有対象は{0}件です。', '{0} cards to share.', result.count);
          usage.textContent =
            uiText('検索索引（概算）', 'Estimated index size') +
            ' ' +
            ('pages' in result
              ? indexSize(indexBytes, result.pages.length) + ' · ' + catalogLabel() + ' ' + fileSize(bytes)
              : capacity(indexBytes)) +
            ' · ' +
            detailLabel() +
            ' ' +
            detailSize(stats.detailBytes, stats.detailParts);
          const advice = loadWarning(result.count, indexBytes, stats.largestPartBytes);
          if (advice) usage.append(el('strong', 'recovery-error', ' ' + advice));
          start.disabled = false;
        } catch (error) {
          if (signal.aborted) return;
          usage.className = 'recovery-error';
          usage.textContent =
            error instanceof RangeError
              ? splitLimit()
              : uiText(
                  '共有内容を確認できません。対象を絞るか、選択を確認してください。',
                  'Could not verify the shared data. Narrow the scope or check your selection.',
                );
        }
      }, 200);
      signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
      return;
    }
    // 開始時には常に保存元から再計算し、プレビュー後に変更されたカードも検査する。
    void previewRemoteBytes(library.posts, scope, signal)
      .then((bytes) => {
        if (signal.aborted || bytes == null) return;
        start.disabled = bytes > maxBytes;
        usage.className = start.disabled ? 'recovery-error' : 'field-hint';
        usage.textContent = start.disabled
          ? uiText(
              '4 MiBを超えています。共有するマイタグを絞るか、メモやファイルを外してください。',
              'Over 4 MiB. Choose a narrower tag or exclude notes or files.',
            )
          : uiText('使用容量', 'Storage used') + '  ' + capacity(bytes);
      })
      .catch(() => {
        // 見積もり不能時も、開始前の完全検査は省略しない。
        if (!signal.aborted) usage.textContent = '';
      });
  }
  return { count, usage, cancel, preview };
}
