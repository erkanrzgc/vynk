const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.join(__dirname, '..');
const cssSource = fs.readFileSync(path.join(rootDir, 'style.css'), 'utf8');

test('Empty Trash button is hidden by CSS everywhere except when explicitly unhidden on Trash', async () => {
  const { VaultList } = await import('../ui/list.js');
  const app = { btnEmptyTrash: {}, trashedItems: () => [{}] };
  const list = new VaultList(app);
  for (const [category, count, hidden] of [['all', 1, true], ['trash', 1, false], ['trash', 0, true]]) {
    app.currentCategory = category;
    app.trashedItems = () => Array(count);
    list.renderTagFilterBar();
    assert.equal(app.btnEmptyTrash.hidden, hidden);
  }
  assert.match(
    cssSource,
    /\.btn\[hidden\]\s*\{[^}]*display:\s*none\s*!important/s,
    'generic button { display: inline-flex } must not override the hidden attribute'
  );
});
