import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { developmentId, editionName, identifyEdition } from '../src/lib/edition';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';
import { storeId } from '../src/lib/launcher-protocol';

test('edition reflects the current build and gives demo mode priority', (t) => {
  const before = currentLanguage();
  t.after(() => setLanguage(before));
  const { key } = JSON.parse(readFileSync('public/manifest.json', 'utf8'));
  const id = createHash('sha256')
    .update(Buffer.from(key, 'base64'))
    .digest('hex')
    .slice(0, 32)
    .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
  assert.equal(id, developmentId);
  assert.equal(identifyEdition(false, false, id), 'chrome-dev');
  assert.equal(identifyEdition(false, false, storeId), 'chrome-store');
  assert.equal(identifyEdition(false, false, 'unrecognized'), 'extension');
  assert.equal(identifyEdition(false, false), 'extension');
  assert.equal(identifyEdition(false, true, storeId), 'web');
  assert.equal(identifyEdition(true, false, id), 'demo');
  assert.equal(identifyEdition(true, true), 'demo');
  for (const language of Object.keys(languages)) {
    setLanguage(language);
    const labels = (['chrome-dev', 'chrome-store', 'extension', 'web', 'demo'] as const).map(editionName);
    assert.ok(labels.every((label) => label.length && !label.includes(id)));
    assert.equal(new Set(labels).size, 5);
  }
});
