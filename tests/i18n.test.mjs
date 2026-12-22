import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MESSAGES, SUPPORTED_LOCALES, getMessages, normalizeLocale } from '../src/i18n.ts';

const EXPECTED_LOCALES = [
  'en', 'zh-CN', 'zh-TW', 'zh-HK', 'ja', 'ko',
  'es', 'fr', 'de', 'pt-BR', 'ru', 'it',
];

function collectLeafKeys(obj, prefix = '') {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (Array.isArray(v)) {
      assert.ok(v.length > 0, `Empty array at ${p}`);
      v.forEach((item, idx) => {
        assert.equal(typeof item, 'string', `Expected string at ${p}[${idx}]`);
        assert.ok(item.trim().length > 0, `Empty string at ${p}[${idx}]`);
      });
      keys.push(`${p}[${v.length}]`);
    } else if (v && typeof v === 'object') {
      keys.push(...collectLeafKeys(v, p));
    } else {
      assert.equal(typeof v, 'string', `Expected string at ${p}`);
      assert.ok(v.trim().length > 0, `Empty string at ${p}`);
      keys.push(p);
    }
  }
  return keys.sort();
}

test('All 12 locales exist in src/i18n.ts and maka.extension.json with zero missing keys', () => {
  assert.deepEqual([...SUPPORTED_LOCALES], EXPECTED_LOCALES);

  const enKeys = collectLeafKeys(MESSAGES.en);
  for (const loc of EXPECTED_LOCALES) {
    assert.ok(MESSAGES[loc], `Missing locale ${loc}`);
    assert.deepEqual(collectLeafKeys(MESSAGES[loc]), enKeys, `Locale ${loc} key mismatch`);
  }

  const manifest = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, '../maka.extension.json'), 'utf8'),
  );
  assert.deepEqual(Object.keys(manifest.localizations).sort(), [...EXPECTED_LOCALES].sort());
  for (const loc of EXPECTED_LOCALES) {
    assert.ok(manifest.localizations[loc].displayName.trim().length > 0);
    assert.ok(manifest.localizations[loc].description.trim().length > 0);
  }
});

test('normalizeLocale maps language variants cleanly', () => {
  assert.equal(normalizeLocale('zh_Hant_TW'), 'zh-TW');
  assert.equal(normalizeLocale('yue-HK'), 'zh-HK');
  assert.equal(normalizeLocale('zh-Hans-CN'), 'zh-CN');
  assert.equal(normalizeLocale('pt_BR'), 'pt-BR');
  assert.equal(normalizeLocale('ja-JP'), 'ja');
  assert.equal(normalizeLocale('unknown-XX'), 'en');
  assert.equal(getMessages('zh-CN').blueTeam, '蓝队');
});
