import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

test('共通処理は画面や端末固有のモジュールを直接読み込まない', () => {
  const violations: string[] = [];
  for (const name of readdirSync('src/lib', { recursive: true, encoding: 'utf8' })) {
    if (!name.endsWith('.ts')) continue;
    const file = resolve('src/lib', name);
    const source = readFileSync(file, 'utf8');
    for (const { fileName } of ts.preProcessFile(source, true, true).importedFiles) {
      if (!fileName.startsWith('.')) continue;
      const target = relative('.', resolve(dirname(file), fileName))
        .split(sep)
        .join('/');
      if (target.startsWith('src/lib/') || target.startsWith('src/integrations/')) continue;
      if (target === 'truefav.config.json') continue;
      violations.push(name + ' → ' + target);
    }
  }
  assert.deepEqual(violations, []);
});
