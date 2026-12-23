import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';

test('保存先の入力欄と権限の案内はそのサービスだけに表示し、ほかの保存先に下書きを渡さない', async (t) => {
  const window = new Window();
  for (const key of ['document', 'location'] as const) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  t.after(() => window.happyDOM.close());

  const { appendProviderFields } = await import('../src/ui/storage-provider');
  const draft = 'draft@provider.example';
  const remote = document.createElement('form');
  const address = appendProviderFields(remote, 'remotestorage', true, draft);
  assert.equal(address?.value, draft);
  assert.equal(address?.required, true);

  for (const provider of ['googledrive', 'dropbox'] as const) {
    for (const available of [true, false]) {
      const form = document.createElement('form');
      assert.equal(appendProviderFields(form, provider, available, draft), undefined);
      assert.equal(form.querySelector('input'), null);
      assert.ok(!form.textContent?.includes(draft));
      assert.equal(!!form.querySelector('.provider-heading'), available);
      assert.equal(
        !!form.querySelector('.provider-permission-note'),
        provider === 'googledrive' && available,
      );
    }
  }
});
