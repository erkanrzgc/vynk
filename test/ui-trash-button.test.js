const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.join(__dirname, '..');
const appSource = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
const cssSource = fs.readFileSync(path.join(rootDir, 'style.css'), 'utf8');

test('Empty Trash button is hidden by CSS everywhere except when explicitly unhidden on Trash', () => {
  assert.match(
    appSource,
    /if \(this\.btnEmptyTrash\) \{\s*this\.btnEmptyTrash\.hidden = !\(isTrash && this\.trashedItems\(\)\.length > 0\);\s*\}/,
    'app.js must only unhide Empty Trash on the Trash page when trash is non-empty'
  );
  assert.match(
    cssSource,
    /\.btn\[hidden\]\s*\{[^}]*display:\s*none\s*!important/s,
    'generic button { display: inline-flex } must not override the hidden attribute'
  );
});
