import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { browserLanguage, languages } from '../src/lib/i18n';
import { translations, translationTables } from '../src/lib/translations';

test('each UI message belongs to just one feature or plugin', () => {
  const owners = new Map<string, string>();
  for (const [name, messages] of Object.entries(translationTables)) {
    for (const key of Object.keys(messages)) {
      assert.ok(!owners.has(key), key + ' appears in ' + owners.get(key) + ' and ' + name);
      owners.set(key, name);
    }
  }
});

test('browser locales and extension messages cover all supported languages', () => {
  for (const [input, expected] of Object.entries({
    'en-US': 'en',
    'ja-JP': 'ja',
    'de-DE': 'en',
    'fr-FR': 'en',
    es: 'en',
    KO_kr: 'ko',
    'zh-Hans': 'zh-CN',
    zh: 'zh-CN',
    zh_Hant: 'zh-TW',
    'zh-HK': 'zh-TW',
    'zh-MO': 'zh-TW',
    'zh-SG': 'zh-CN',
  }))
    assert.equal(browserLanguage(input), expected);
  const manifest = readFileSync('public/manifest.json', 'utf8');
  const keys = [...manifest.matchAll(/__MSG_(\w+)__/g)].map((match) => match[1]);
  assert.ok(keys.length);
  for (const lang of Object.keys(languages)) {
    const messages = JSON.parse(
      readFileSync('public/_locales/' + lang.replace('-', '_') + '/messages.json', 'utf8'),
    );
    for (const key of keys) assert.ok(messages[key]?.message?.trim(), lang + ' missing ' + key);
  }
});

test('all UI translations have text and keep the same placeholders', () => {
  const placeholders = (text: string) => [...new Set(text.match(/\{\d+\}/g))].sort();

  function literals(node: ts.Expression): string[] {
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isConditionalExpression(node)) return [...literals(node.whenTrue), ...literals(node.whenFalse)];
    throw new Error('Use literal translations for ' + node.getText());
  }

  for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts')) continue;
    const source = ts.createSourceFile(
      file,
      readFileSync('src/' + file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );

    function visit(node: ts.Node) {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'uiText'
      ) {
        for (const en of literals(node.arguments[1])) {
          const row = translations[en];
          assert.equal(row?.length, 3, file + ' missing translation for ' + en);
          for (const value of [...literals(node.arguments[0]), ...row]) {
            assert.ok(value.length, file + ' empty translation for ' + en);
            assert.deepEqual(placeholders(value), placeholders(en), file + ' placeholder mismatch for ' + en);
          }
        }
      }
      ts.forEachChild(node, visit);
    }

    visit(source);
  }
});
