const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

test('ui/strings.js has identical TR and EN keys, non-empty values, and matching placeholders', async () => {
  const { I18N } = await import(pathToFileURL(path.join(__dirname, '..', 'ui', 'strings.js')).href);
  assert.ok(I18N && I18N.tr && I18N.en);

  const trKeys = Object.keys(I18N.tr).sort();
  const enKeys = Object.keys(I18N.en).sort();
  assert.deepEqual(trKeys, enKeys, 'TR and EN translation key sets must match');

  const extractPlaceholders = str => [...String(str).matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(m => m[1]).sort();

  for (const key of trKeys) {
    assert.equal(typeof I18N.tr[key], 'string', `tr.${key} must be a string`);
    assert.equal(typeof I18N.en[key], 'string', `en.${key} must be a string`);
    assert.ok(I18N.tr[key].trim().length > 0, `tr.${key} must not be empty`);
    assert.ok(I18N.en[key].trim().length > 0, `en.${key} must not be empty`);
    assert.deepEqual(
      extractPlaceholders(I18N.tr[key]),
      extractPlaceholders(I18N.en[key]),
      `placeholder mismatch for i18n key "${key}"`
    );
  }
});
