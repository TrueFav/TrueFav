import assert from 'node:assert/strict';
import test from 'node:test';
import { tiktokPlayerEvent, tiktokPlayerFailed } from '../src/integrations/tiktok/player';
import { tiktokStatusText, type TiktokStatusKey } from '../src/integrations/tiktok/player-text';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';

const source = {} as Window;
const event = (type: string, value?: unknown) => ({
  origin: 'https://www.tiktok.com',
  source,
  data: { 'x-tiktok-player': true, type, value },
});

test('TikTokの準備完了と再生開始を区別し、停止やバッファリングは再生成功に数えない', () => {
  const ready = event('onPlayerReady');
  const playing = event('onStateChange', 1);
  assert.equal(tiktokPlayerEvent(ready, source), 'ready');
  assert.equal(tiktokPlayerEvent(playing, source), 'playing');
  assert.equal(tiktokPlayerFailed(playing, source), false);
  for (const value of [-1, 0, 2, 3]) {
    const message = event('onStateChange', value);
    assert.equal(tiktokPlayerEvent(message, source), 'inactive');
    assert.equal(tiktokPlayerFailed(message, source), false);
  }
  for (const value of [4, '1', '2', null, true, { state: 1 }])
    assert.equal(tiktokPlayerEvent(event('onStateChange', value), source), undefined);
});

test('TikTokの状態は対象の公式枠からの通知だけを採用する', () => {
  for (const message of [
    event('onPlayerReady'),
    event('onStateChange', 1),
    event('onStateChange', 2),
    event('onPlayerError', { errorCode: 2005 }),
  ]) {
    assert.equal(tiktokPlayerEvent(message, null), undefined);
    assert.equal(tiktokPlayerEvent(message, {} as Window), undefined);
    assert.equal(tiktokPlayerEvent({ ...message, origin: 'null' }, source), undefined);
    for (const data of [null, 'onPlayerReady', { ...message.data, 'x-tiktok-player': 'true' }])
      assert.equal(tiktokPlayerEvent({ ...message, data }, source), undefined);
  }
});

test('TikTokの準備後のエラーでも内容を分類し、自動再生の拒否は無視する', () => {
  for (const [errorCode, expected] of [
    [1001, 'invalid'],
    [2001, 'network'],
    [2005, 'network'],
    [3001, 'playback'],
    [1000, 'unknown'],
    [3999, 'unknown'],
    [3002, undefined],
    [999, undefined],
    [4000, undefined],
    ['2005', undefined],
    [2005.5, undefined],
  ] as const) {
    const msg = event('onPlayerError', { errorCode });
    assert.equal(tiktokPlayerEvent(msg, source), expected);
    assert.equal(tiktokPlayerFailed(msg, source), expected !== undefined);
  }
});

test('TikTokの案内と再試行は5言語で切り替わり、通信制限を断定しない', () => {
  const saved = currentLanguage();
  const keys: TiktokStatusKey[] = [
    'invalid',
    'network',
    'playback',
    'unknown',
    'timeout',
    'unconfirmed',
    'paused',
    'retry',
    'waiting',
  ];
  try {
    for (const locale of Object.keys(languages)) {
      setLanguage(locale);
      assert.equal(new Set(keys.map(tiktokStatusText)).size, keys.length);
      for (const key of keys) {
        const text = tiktokStatusText(key);
        assert.ok(text.trim());
        if (key !== 'retry') assert.match(text, /TikTok/);
        if (locale !== 'en') assert.match(text, /[^\x00-\x7f]/);
      }
      assert.doesNotMatch(tiktokStatusText('network'), /429|制限|限制|제한|limit/i);
    }
  } finally {
    setLanguage(saved);
  }
});
