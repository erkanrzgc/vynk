const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const bridgeSource = fs.readFileSync(path.join(__dirname, '..', 'ui', 'bridge.js'), 'utf8');

test('pushMcpBridgeItems comment no longer claims exposed env values are sent to the server', () => {
  assert.doesNotMatch(
    bridgeSource,
    /except values of explicitly\s+exposed env records/i
  );
  assert.match(
    bridgeSource,
    /pushMcpBridgeItems\(\)[\s\S]{0,700}Never send secrets or \.env values/i
  );
});
