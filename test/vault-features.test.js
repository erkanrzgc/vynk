const { test } = require('node:test');
const assert = require('node:assert/strict');

const VaultUtils = require('../vault-utils.js');

test('foldText ignores case and Turkish diacritics (I/ı/İ fold to i)', () => {
  assert.equal(VaultUtils.foldText('ŞİFRE Güçlü'), 'sifre guclu');
  assert.equal(VaultUtils.foldText('IBM'), 'ibm');
  assert.equal(VaultUtils.foldText('ığüşöç'), 'igusoc');
  assert.equal(VaultUtils.foldText(undefined), '');
});

test('fuzzyScore ranks prefix > word boundary > substring > subsequence and rejects non-matches', () => {
  const prefix = VaultUtils.fuzzyScore('git', 'GitHub');
  const boundary = VaultUtils.fuzzyScore('hub', 'git-hub');
  const inner = VaultUtils.fuzzyScore('hub', 'GitHub');
  const subseq = VaultUtils.fuzzyScore('gthb', 'GitHub');
  assert.ok(prefix > boundary && boundary > inner && inner > subseq && subseq > 0);
  assert.equal(VaultUtils.fuzzyScore('xyz', 'GitHub'), -1);
  assert.equal(VaultUtils.fuzzyScore('', 'GitHub'), 0);
  assert.equal(VaultUtils.fuzzyScore('a', ''), -1);
  assert.ok(VaultUtils.fuzzyScore('sifre', 'Şifre Merkezi') > 0);
});

test('rankItems orders by relevance across weighted fields and respects the limit', () => {
  const items = [
    { id: '1', title: 'Notion', username: 'me@github.com' },
    { id: '2', title: 'GitHub', username: 'dev' },
    { id: '3', title: 'GitLab', username: 'ops' },
    { id: '4', title: 'Banka', notes: 'github recovery' }
  ];
  const ranked = VaultUtils.rankItems(items, 'github');
  assert.equal(ranked[0].id, '2');
  assert.deepEqual(ranked.map(i => i.id).sort(), ['1', '2', '4']);
  assert.equal(VaultUtils.rankItems(items, 'git', 2).length, 2);
  assert.deepEqual(VaultUtils.rankItems(items, 'zzz'), []);
});

test('nextPasswordHistory records only real changes, newest first, capped', () => {
  const t = '2026-12-15T00:00:00.000Z';
  assert.deepEqual(VaultUtils.nextPasswordHistory(null, 'new', t), []);
  assert.deepEqual(VaultUtils.nextPasswordHistory({ password: '' }, 'new', t), []);
  assert.deepEqual(VaultUtils.nextPasswordHistory({ password: 'same' }, 'same', t), []);

  const once = VaultUtils.nextPasswordHistory({ password: 'old' }, 'new', t);
  assert.deepEqual(once, [{ password: 'old', changedAt: t }]);

  let item = { password: 'p0', passwordHistory: [] };
  for (let i = 1; i <= 15; i++) {
    item = { password: `p${i}`, passwordHistory: VaultUtils.nextPasswordHistory(item, `p${i}`, t) };
  }
  assert.equal(item.passwordHistory.length, VaultUtils.PASSWORD_HISTORY_LIMIT);
  assert.equal(item.passwordHistory[0].password, 'p14');
});

test('purgeExpiredTrash keeps active and recently trashed items only', () => {
  const now = Date.parse('2026-12-15T00:00:00.000Z');
  const day = 24 * 60 * 60 * 1000;
  const items = [
    { id: 'active' },
    { id: 'recent', deletedAt: new Date(now - 5 * day).toISOString() },
    { id: 'old', deletedAt: new Date(now - 31 * day).toISOString() },
    { id: 'garbled', deletedAt: 'not-a-date' }
  ];
  assert.deepEqual(VaultUtils.purgeExpiredTrash(items, now).map(i => i.id), ['active', 'recent', 'garbled']);
  assert.equal(VaultUtils.isTrashed(items[1]), true);
  assert.equal(VaultUtils.isTrashed(items[0]), false);
});

test('diffItems reports added, removed and changed items (key order independent)', () => {
  const current = [
    { id: 'a', title: 'A', isFavorite: false },
    { id: 'b', title: 'B' },
    { id: 'c', title: 'C', passwordHistory: [{ password: 'x', changedAt: 't' }] }
  ];
  const target = [
    { isFavorite: true, title: 'A', id: 'a' },
    { title: 'C', id: 'c', passwordHistory: [{ changedAt: 't', password: 'x' }] },
    { id: 'd', title: 'D' }
  ];
  const diff = VaultUtils.diffItems(current, target);
  assert.deepEqual(diff.added.map(i => i.id), ['d']);
  assert.deepEqual(diff.removed.map(i => i.id), ['b']);
  assert.deepEqual(diff.changed.map(i => i.id), ['a']);
});

test('parseTags normalizes, deduplicates, strips # and feeds into rankItems & CSV folder import', () => {
  assert.deepEqual(VaultUtils.parseTags(' #İş, finans ; #iş, KRİPTO , '), ['iş', 'finans', 'kripto']);
  assert.deepEqual(VaultUtils.parseTags(['#Dev', 'dev', 'ops']), ['dev', 'ops']);
  assert.deepEqual(VaultUtils.parseTags(null), []);

  const items = [
    { id: '1', title: 'Ziraat', tags: ['finans', 'banka'] },
    { id: '2', title: 'Steam', tags: ['oyun'] }
  ];
  assert.deepEqual(VaultUtils.rankItems(items, '#finans').map(i => i.id), ['1']);

  const [imported] = VaultUtils.csvToItems('folder,name,login_username,login_password\nFinans,Garanti,erkan,pw123\n');
  assert.deepEqual(imported.tags, ['finans']);
});

test('rankItems searches SSH SHA256 fingerprints, Kadran targets and .env variable names', () => {
  const items = [
    {
      id: 'ssh1',
      type: 'ssh',
      title: 'Hetzner Admin Key',
      sshHost: 'kadran-client@203.0.113.10',
      sshFingerprint: 'SHA256:xswBYM+T3HVoROplnm8/sM+8PbB81hu2PX6viu6UGes'
    },
    {
      id: 'env1',
      type: 'env',
      title: 'Nabiz Worker',
      kadranApp: 'nabiz',
      kadranServer: '-s hetzner',
      envVars: [{ key: 'PING_TOKEN', value: 'super-secret' }, { key: 'TELEGRAM_TOKEN', value: 'bot-secret' }]
    }
  ];

  assert.deepEqual(VaultUtils.rankItems(items, 'xswBYM').map(i => i.id), ['ssh1']);
  assert.deepEqual(VaultUtils.rankItems(items, 'PING_TOKEN').map(i => i.id), ['env1']);
  assert.deepEqual(VaultUtils.rankItems(items, 'super-secret'), [], 'env secret values are never indexed in search');
});


