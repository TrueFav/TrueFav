// 1件数ごとに別プロセス。架空データとメモリ内の同期先で保護プロファイルを計測する。
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createLibraryQuery } from '../src/lib/query.ts';
import { bindProfile, reserveProfile } from '../src/lib/profile-context.ts';
import { commitWrites } from '../src/lib/indexed-db.ts';
import { createProfile, unlockProfile } from '../src/lib/profiles.ts';
import { openVault, awaitVault } from '../src/lib/profile-vault.ts';
import { syncProfile, encodeProfileData } from '../src/lib/profile-sync.ts';
import { listRecords, pendingIds, updateMemo, validatedRecord } from '../src/lib/repository.ts';
import { noteBacklinks } from '../src/lib/note-backlinks.ts';
import { measureProfileSync } from '../src/lib/profile-measure.ts';
import { sampleRecord } from './sample-library.mjs';

const sizes = [1000, 5000, 10000];
if (!process.argv[2]) {
  for (const count of sizes)
    execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), String(count)], {
      stdio: 'inherit',
    });
  console.log('PASS encrypted profile benchmark with simulated storage');
} else {
  const count = Number(process.argv[2]);
  assert.ok(sizes.includes(count));
  const result = { count };
  async function measure(name, fn) {
    const start = performance.now();
    const value = await fn();
    result[name] = Math.round((performance.now() - start) * 10) / 10;
    return value;
  }
  const password = 'Profile benchmark 211';
  const p = await createProfile('試験', password, 'a'.repeat(64));
  const id = p.descriptor.id;
  const key = await unlockProfile(p.descriptor, password);
  const data = await Promise.all(Array.from({ length: count }, (_, i) => validatedRecord(sampleRecord(i))));
  const db = await openVault(id, key);
  const tx = db.transaction(['posts', 'pending'], 'readwrite');
  await measure('localWriteMs', () =>
    commitWrites(tx, () => {
      for (const row of data) {
        tx.objectStore('posts').add(row);
        tx.objectStore('pending').put({ id: row.id, updatedAt: row.updatedAt });
      }
    }),
  );
  await awaitVault(db);
  db.close();
  reserveProfile();
  const items = await measure('unlockLoadMs', async () => {
    const unlocked = await unlockProfile(p.descriptor, password);
    bindProfile(await openVault(id, unlocked), p.descriptor);
    return listRecords();
  });
  assert.equal(items.length, count);
  const query = createLibraryQuery(new WeakMap());
  const search = (text) => query(items, { text, sort: 'saved-desc' }).length;
  assert.equal(await measure('firstSearchMs', () => search('お気に入り')), count / 10);
  assert.equal(await measure('nextSearchMs', () => search('music')), count);
  await measure('backlinksMs', () => noteBacklinks(items));
  const encoded = await measure('encodeMs', () => encodeProfileData(p, key, items, []));
  result.bytes = Buffer.byteLength(encoded);
  assert.equal(await measure('capacityMs', () => measureProfileSync(p, () => true)), result.bytes);
  const files = new Map();
  let writes = 0;
  const cloud = {
    list: async () => Array.from(files.keys()),
    write: async (name, text) => {
      files.set(name, text);
      if (name.endsWith('.data')) writes++;
    },
    read: async (name) => files.get(name),
  };
  async function sync() {
    const conflicts = await syncProfile(p, key, cloud, () => {});
    assert.deepEqual(conflicts, []);
    assert.equal((await pendingIds()).size, 0);
  }
  await measure('firstSyncMs', sync);
  assert.equal(writes, 1);
  await measure('unchangedMs', sync);
  assert.equal(writes, 1);
  await measure('oneEditMs', () => updateMemo(items[0].id, '変更後のメモ', items[0].memo));
  await measure('editedSyncMs', sync);
  assert.equal(writes, 2);
  console.log(JSON.stringify(result));
  process.exit(0);
}
