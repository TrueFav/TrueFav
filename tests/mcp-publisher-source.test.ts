import assert from 'node:assert/strict';
import test from 'node:test';
import { publisherSource as sharedSource } from '../src/lib/mcp-publisher';

// 送信先の登録はアプリの起動から終了まで有効。全件試験でも他の画面とインスタンスを分ける。
const isolated = new URL('../src/lib/mcp-publisher.ts?mobile-source', import.meta.url);
const { attachMobilePublisher, officialServer, publisherSource }: typeof import('../src/lib/mcp-publisher') =
  await import(isolated.href);

test('共有元は公式接続に対する製品の種類だけ。画面幅や拡張ID・端末の情報を共有しない', () => {
  const other = 'https://mcp.remote.example';
  const original = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  try {
    assert.equal(publisherSource(officialServer), 'web');
    assert.equal(publisherSource(other), undefined);
    Object.defineProperty(globalThis, 'chrome', {
      configurable: true,
      value: { runtime: { id: 'test-extension' } },
    });
    assert.equal(publisherSource(officialServer), 'chrome');
    assert.equal(publisherSource(other), undefined);
    const noPost = async (): Promise<never> => assert.fail('No connection needed');
    attachMobilePublisher(noPost, 'android');
    assert.equal(publisherSource(officialServer), 'android');
    assert.equal(publisherSource(other), undefined);
    attachMobilePublisher(noPost);
    assert.equal(publisherSource(officialServer), 'ios');
    assert.equal(publisherSource(other), undefined);
  } finally {
    if (original) Object.defineProperty(globalThis, 'chrome', original);
    else Reflect.deleteProperty(globalThis, 'chrome');
  }
  assert.equal(sharedSource(officialServer), 'web');
});
