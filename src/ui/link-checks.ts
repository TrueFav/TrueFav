import { currentLanguage, uiText } from '../lib/i18n';
import { safeUrl } from '../lib/validation';
import { webext } from '../lib/extension';
import {
  checkTarget,
  linkIssue,
  planChecks,
  runChecks,
  loadChecks,
  writeChecks,
  clearChecks,
  type LinkResult,
  type LinkVerdict,
} from '../lib/link-check';
import type { FeatureContext, LibraryCard, LibraryFeature } from '../integrations/features/library';

const scheduleKey = 'truefav-weekly-links';

const title = () => uiText('リンク確認', 'Link checks');
const label = (kind: LinkVerdict | 'all' | 'pending' | 'skip') =>
  ({
    all: uiText('すべて', 'All'),
    pending: uiText('未確認', 'Unchecked'),
    ok: uiText('応答あり', 'Responding'),
    broken: uiText('リンク切れ候補', 'Possibly broken'),
    unknown: uiText('判定不能', 'Inconclusive'),
    skip: uiText('対象外', 'Excluded'),
  })[kind];

function resultHint(code: number) {
  switch (linkIssue(code)) {
    case 'gone':
      return uiText('削除済みとの応答', 'Reported gone');
    case 'notFound':
      return uiText(
        '見つかりません。移転や公開範囲の変更も考えられます。',
        'Not found. The address or visibility may have changed.',
      );
    case 'restricted':
      return uiText(
        'ログインや閲覧許可が必要な可能性があります。',
        'Sign-in or access approval may be required.',
      );
    case 'limited':
      return uiText(
        'アクセスが集中しています。時間をおいてください。',
        'Too many requests. Try again later.',
      );
    case 'temporary':
      return uiText('一時的な障害の可能性があります。', 'The service may be temporarily unavailable.');
    case 'unsupported':
      return uiText('このサイトでは簡易確認ができません。', 'This site does not support this check.');
    case 'unreadable':
      return uiText(
        '通信エラー、転送、ブラウザの制限などで応答を確認できません。',
        'No readable response. Check the connection, redirects or browser restrictions.',
      );
  }
}

function element<K extends keyof HTMLElementTagNameMap>(name: K, cls = '', text = '') {
  const node = document.createElement(name);
  node.className = cls;
  node.textContent = text;
  return node;
}

function control(text: string, click: () => void, cls = 'button secondary small') {
  const button = element('button', cls, text);
  button.type = 'button';
  button.onclick = click;
  return button;
}

function scheduled() {
  try {
    const sites = JSON.parse(localStorage.getItem(scheduleKey) || '[]');
    return new Set<string>(Array.isArray(sites) ? sites.filter((s) => typeof s === 'string') : []);
  } catch {
    return new Set<string>();
  }
}

export function createLinkChecks(options: FeatureContext): LibraryFeature {
  const extension = !!webext()?.runtime?.id;
  const results = new Map<string, LinkResult>();
  let active = new Set<string>();

  let controller: AbortController | undefined;
  let repaint: (() => void) | undefined;
  let status = '';
  let checked = 0,
    total = 0;
  let ready = false;

  const failed = () => uiText('確認結果を保存できませんでした。', 'Could not save link results.');
  const permissionError = () =>
    uiText('このサイトへのアクセスが許可されませんでした。', 'Site access denied.');
  const originOf = (item: LibraryCard) => checkTarget(item.url)?.origin;
  const state = (item: LibraryCard) => results.get(item.id)?.verdict ?? (originOf(item) ? 'pending' : 'skip');

  const update = () => {
    repaint?.();
    options.refresh();
  };

  // カードをゴミ箱に移したときなどに、一覧から消えた項目の結果も表示対象から外す。
  function track(items: readonly LibraryCard[]) {
    active = new Set(items.map((i) => i.id));
    for (const key of results.keys()) if (!active.has(key)) results.delete(key);
    repaint?.();
  }

  async function reload() {
    try {
      const loaded = await loadChecks(active);
      let badgesChanged = false;

      // 読み込みを待つ間に確認が始まっていたら、進行中の結果は書き換えない。
      if (!controller) {
        // 一覧に影響するのはリンク切れの印だけ。変化がなければ画像を読み込み直さない。
        for (const [id, result] of results) {
          if (result.verdict === 'broken' && loaded.get(id)?.verdict !== 'broken') badgesChanged = true;
        }
        for (const [id, result] of loaded) {
          if (active.has(id) && result.verdict === 'broken' && results.get(id)?.verdict !== 'broken')
            badgesChanged = true;
        }
        results.clear();
        for (const [id, r] of loaded) if (active.has(id)) results.set(id, r);
      }
      ready = true;
      repaint?.();
      if (badgesChanged) options.refresh();
    } catch {
      options.error(failed());
    }
  }

  function count() {
    let n = 0;
    for (const result of results.values()) if (result.verdict === 'broken') n++;
    return n;
  }

  async function scan(items: readonly LibraryCard[], automatic = false) {
    if (controller || !ready) return;

    // 同じURLを持つカードはまとめて調べるため、進捗もURL単位で数える。
    const plan = planChecks(
      items,
      automatic ? { results, origins: scheduled(), now: Date.now() } : undefined,
    );
    if (!plan.size) return;
    if (automatic && plan.size > 30) {
      for (const key of [...plan.keys()].slice(30)) plan.delete(key);
    }

    // 拡張の手動確認では、利用者が一度に許可するサイト数に上限を設ける。
    const origins = [...new Set([...plan.keys()].map((url) => new URL(url).origin))];
    if (extension && !automatic && origins.length > 20) {
      status = uiText(
        '一度に20サイトまでです。サイトかカードを絞ってください。',
        'Select up to 20 sites or a smaller set of cards.',
      );
      repaint?.();
      return;
    }

    const run = (controller = new AbortController());
    checked = 0;
    total = plan.size;
    status = '';

    try {
      // 権限のリクエストは、ボタンを押した直後にほかの非同期処理を挟まず始める。
      const grant =
        extension && !automatic
          ? webext().permissions.request({ origins: origins.map((origin) => origin + '/*') })
          : true;
      repaint?.();
      if (!(await grant)) {
        status = permissionError();
        return;
      }

      const perform = async () => {
        if (automatic) {
          // 自動確認では許可を求めない。設定がオフになったサイトや権限を失ったサイトは除く。
          const enabled = scheduled();
          for (const origin of origins) {
            if (enabled.has(origin) && (await webext().permissions.contains({ origins: [origin + '/*'] })))
              continue;
            for (const key of plan.keys()) if (new URL(key).origin === origin) plan.delete(key);
          }

          // 別のタブが先に確認を済ませたURLは、最新の結果を読み直して対象から外す。
          const recent = await loadChecks(active);
          for (const [id, result] of recent) if (active.has(id)) results.set(id, result);
          const due = planChecks(items, { results, origins: enabled, now: Date.now() });
          for (const key of plan.keys()) if (!due.has(key)) plan.delete(key);
          total = plan.size;
        }

        await runChecks(
          plan,
          run.signal,
          async (ids, result) => {
            await writeChecks(ids, result);
            for (const id of ids) if (active.has(id)) results.set(id, result);
            checked++;
            repaint?.();
          },
          (id) => active.has(id),
        );

        status = run.signal.aborted
          ? uiText('中止しました', 'Stopped')
          : checked < total
            ? uiText(
                '一部のサイトは応答制限などのため残りを保留しました。',
                'Paused remaining checks on unresponsive or restricted sites.',
              )
            : uiText('確認が完了しました', 'Checks complete');
      };

      // ほかのタブが確認中なら、順番待ちで同じ確認を繰り返さずに状況を知らせる。
      if (navigator.locks) {
        await navigator.locks.request('truefav-check-links', { ifAvailable: true }, async (lock) => {
          if (lock) await perform();
          else status = uiText('別のタブで確認中です。', 'Checking in another tab.');
        });
      } else await perform();
    } catch {
      status = failed();
    } finally {
      controller = undefined;
      update();
    }
  }

  function start() {
    void reload().then(periodic);

    // 拡張の一覧を表示している間だけ定期確認する。手動の確認画面が開いているときは見送る。
    function periodic() {
      if (extension && !document.hidden && navigator.onLine !== false && scheduled().size && !repaint) {
        void scan(options.items(), true);
      }
    }

    if (extension) {
      setInterval(periodic, 30 * 60_000);
      window.addEventListener('storage', (e) => {
        if (e.key === scheduleKey) {
          controller?.abort();
          repaint?.();
        }
      });
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !controller) void reload().then(periodic);
    });
  }

  function badgeKey(item: LibraryCard) {
    return results.get(item.id)?.verdict === 'broken';
  }

  function badge(item: LibraryCard) {
    if (!badgeKey(item)) return;
    return control(label('broken'), () => open(item), 'link-flag');
  }

  function open(single?: LibraryCard) {
    const { box, body, footer, close } = options.dialog(
      title(),
      uiText(
        'Cookieを送らずにリンクを確認します。ページが見つからなくても、カードは残ります。',
        'Links are checked without sending cookies. Missing pages are flagged. Your cards are kept.',
      ),
    );
    box.classList.add('link-dialog');

    const pick = new Set(single ? [single.id] : options.selection);
    const scope = element('select', 'link-scope');
    scope.setAttribute('aria-label', uiText('確認範囲', 'Check scope'));

    const sites = new Set(
      options
        .items()
        .map(originOf)
        .filter((s): s is string => !!s),
    );
    // カードが残っていないサイトも、定期確認を解除できるよう候補に残す。
    for (const site of scheduled()) sites.add(site);

    const option = (key: string, name: string) => {
      const node = element('option', '', name);
      node.value = key;
      scope.append(node);
    };
    if (pick.size) option('picked', uiText('選択した{0}件', '{0} selected', pick.size));
    option('all', uiText('ライブラリ全体', 'Entire library'));
    const weeklySites = scheduled();
    for (const site of [...sites].sort()) option(site, (weeklySites.has(site) ? '✓ ' : '') + site);

    const weekly = element('input');
    weekly.type = 'checkbox';
    const auto = element('label', 'link-auto');
    auto.append(
      weekly,
      uiText(
        'ライブラリを開いている間に、このサイトを週1回確認する',
        'Check this site weekly while the library is open.',
      ),
    );

    const summary = element('div', 'link-stats');
    const list = element('div', 'link-list');
    const message = element('div', 'link-message');
    message.setAttribute('role', 'status');
    const meter = element('progress');
    meter.setAttribute('aria-label', title());

    // 結果を消去しても、保存済みのカードと定期確認の設定は残す。
    const reset = control(
      uiText('結果を消去', 'Clear results'),
      async () => {
        if (
          controller ||
          !window.confirm(
            uiText('この端末の確認結果をすべて消去しますか？', 'Clear all link results on this device?'),
          )
        )
          return;

        try {
          await clearChecks();
          results.clear();
          status = '';
          total = 0;
          filter = 'all';
          update();
        } catch {
          options.error(failed());
        }
      },
      'link-clear',
    );

    const hint = element('details', 'link-help');
    hint.append(
      element(
        'summary',
        '',
        uiText('判定の仕組みと対象外のURL', 'How checks work and which URLs are excluded'),
      ),
      element(
        'p',
        '',
        uiText(
          'ログインや転送、通信エラーで確認できない場合があります。IPアドレスや端末名のリンク、手動保存専用のSNSなどは対象外です。結果はこの端末だけに保存します。',
          'Sign-in prompts, redirects and connection errors can prevent a check. IP addresses, local names and manual-only social sites are excluded. Results stay on this device.',
        ),
      ),
    );
    if (extension) {
      hint.append(
        element(
          'p',
          '',
          uiText(
            '定期確認はHTTPSのリンクが対象です。検索条件などが付いたリンクやクラウドの共有リンクは除きます。',
            'Weekly checks cover HTTPS links only. Links with search parameters and cloud sharing links are skipped.',
          ),
        ),
      );
    } else hint.open = true;

    body.append(scope, auto, summary, message, meter, list, hint);
    if (!extension)
      body.append(
        element(
          'p',
          'link-web',
          uiText(
            '確認を始めると、対象のリンク先にこの端末から接続します。サイトが応答の読み取りを許可しない場合、リンク切れとは判定しません。',
            'Starting a check contacts the selected sites from this device. A site that blocks access to the response is not marked as broken.',
          ),
        ),
      );

    // 対象は選択範囲と判定結果で絞る。40件の制限は画面表示だけに使う。
    let filter: LinkVerdict | 'pending' | 'all' | 'skip' = 'all',
      limit = 40;
    const scoped = () =>
      options
        .items()
        .filter(
          (item) =>
            item.url &&
            (scope.value === 'all' ||
              (scope.value === 'picked' ? pick.has(item.id) : originOf(item) === scope.value)),
        );
    const filtered = () => scoped().filter((item) => filter === 'all' || state(item) === filter);

    const go = control(
      '',
      () => {
        if (controller) controller.abort();
        else void scan(filtered());
      },
      'button primary',
    );
    footer.append(reset, control(uiText('閉じる', 'Close'), close, 'button secondary'), go);

    scope.onchange = () => {
      filter = 'all';
      limit = 40;
      status = '';
      total = 0;
      paint();
    };

    weekly.onchange = async () => {
      const site = scope.value;
      const next = weekly.checked;
      if (!extension || !sites.has(site) || !site.startsWith('https://')) return;

      weekly.disabled = true;
      try {
        if (next && !(await webext().permissions.request({ origins: [site + '/*'] }))) {
          status = permissionError();
          return;
        }

        const enabled = scheduled();
        if (next) enabled.add(site);
        else enabled.delete(site);
        localStorage.setItem(scheduleKey, JSON.stringify([...enabled]));
        for (const entry of scope.options)
          if (entry.value === site) entry.textContent = (next ? '✓ ' : '') + site;
        status = '';
      } catch {
        status = permissionError();
      } finally {
        paint();
      }
    };

    function paint() {
      const rows = scoped();
      const running = !!controller;
      scope.disabled = running;

      const enabled = scheduled();
      weekly.checked = enabled.has(scope.value);
      weekly.disabled = running || !scope.value.startsWith('https://');
      auto.hidden = !extension;

      // 件数は判定結果で絞り込む前に数える。別の区分に何件あるかも分かるようにする。
      const counts = { all: rows.length, broken: 0, unknown: 0, ok: 0, pending: 0, skip: 0 };
      for (const item of rows) counts[state(item)]++;
      summary.replaceChildren();
      for (const key of ['all', 'broken', 'unknown', 'ok', 'pending', 'skip'] as const) {
        const tab = control(
          label(key),
          () => {
            filter = key;
            limit = 40;
            paint();
          },
          'link-stat ' + key,
        );
        tab.append(element('strong', '', String(counts[key])));
        tab.setAttribute('aria-pressed', String(filter === key));
        summary.append(tab);
      }

      const showing = filter === 'all' ? rows : rows.filter((item) => state(item) === filter);
      message.textContent =
        (total ? checked + ' / ' + total + '　' : '') +
        (running
          ? uiText('確認中…', 'Checking…')
          : status ||
            (extension && weekly.disabled
              ? uiText(
                  'サイトを選ぶと定期確認を設定できます（有効 {0}）。',
                  'Choose a site for weekly checks ({0} enabled).',
                  enabled.size,
                )
              : ''));

      meter.hidden = !running;
      meter.max = total || 1;
      meter.value = checked;
      go.textContent = running ? uiText('中止', 'Stop') : uiText('表示対象を確認', 'Check matching links');
      go.disabled = !running && (!ready || !showing.some(originOf));
      reset.disabled = running || results.size === 0;

      // 進捗が変わるたびに一覧を作り直すため、見ていた位置を覚えておく。
      const scroll = list.scrollTop;
      list.replaceChildren();
      for (const item of showing.slice(0, limit)) {
        const result = results.get(item.id);
        const row = element('div', 'link-entry');
        const text = element('div', 'link-about');
        const dest = element('a', '', (item.kind === 'bookmark' ? item.title : item.text) || item.url);
        if (safeUrl(item.url)) dest.href = item.url;
        dest.target = '_blank';
        dest.rel = 'noopener noreferrer';
        dest.title = item.url;
        text.append(dest, element('small', '', item.url));

        const detail = element('div', 'link-result ' + state(item), label(state(item)));
        if (result) {
          const hint = resultHint(result.code);
          if (hint) text.append(element('small', 'link-reason', hint));
          detail.append(
            element(
              'small',
              '',
              new Date(result.at).toLocaleString(currentLanguage(), {
                dateStyle: 'short',
                timeStyle: 'short',
              }),
            ),
          );
        }

        const retry = control(
          result ? uiText('再確認', 'Recheck') : uiText('確認', 'Check'),
          () => void scan([item]),
        );
        retry.disabled = running || !ready || !originOf(item);
        row.append(text, detail, retry);
        list.append(row);
      }

      if (!showing.length)
        list.append(element('p', 'link-blank', uiText('対象のカードはありません。', 'No matching cards.')));
      if (showing.length > limit)
        list.append(
          control(uiText('もっと見る', 'Show more'), () => {
            limit += 40;
            paint();
          }),
        );

      list.scrollTop = scroll;
    }

    repaint = paint;
    box.addEventListener('close', () => {
      if (repaint === paint) {
        repaint = undefined;
        controller?.abort();
      }
    });
    paint();
  }

  return { icon: 'link', supportsSelection: true, open, count, track, badge, badgeKey, start, title };
}
