const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

test('pushMcpBridgeItems comment no longer claims exposed env values are sent to the server', () => {
  assert.doesNotMatch(
    appSource,
    /except values of explicitly\s+exposed env records/i
  );
  assert.match(
    appSource,
    /pushMcpBridgeItems\(\)[\s\S]{0,700}Never send secrets or \.env values/i
  );
});
