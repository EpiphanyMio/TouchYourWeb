const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { matchEntries, createSearch } = require('../src/find-entry.cjs');

const candidates = ['营业时间表', '图书馆营业时间', '营业时间', '本周营业时间', '时间'].map((name, i) =>
  ({ name, id: '7-' + i, role: 'link', location: '页眉' }));

test('按相同、开头、包含排序，最多三项，不猜测和不返回禁用控件', () => {
  const names = (q) => matchEntries(candidates, q).map((item) => item.name);
  assert.deepEqual(names('请帮我找营业时间在哪里？'), ['营业时间', '营业时间表', '图书馆营业时间']);
  assert.deepEqual(names('非营业日哪里查询'), []);
  assert.deepEqual(names('在哪里？'), []);
  assert.deepEqual(matchEntries([{ ...candidates[0], disabled: true },
    { ...candidates[1], role: 'textbox' }], '营业时间'), []);
  assert.equal(matchEntries([{ name: 'Docs', role: 'link' }], 'ＤＯＣＳ')[0].reason, '文字完全相同');
});

test('提问、定位和排除写入同一条记录，旧编号失效，隐私检查与保留上限生效', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const snapshot = { pageVersion: 7, url: 'https://example.org/demo', candidates };
  let highlighted;
  const search = createSearch({
    read: async () => ({ ok: true, snapshot }),
    highlight: async (ref) => { highlighted = ref; return { ok: true }; },
    clear: async () => ({ ok: true }),
  }, db);
  const rows = () => db.prepare('SELECT * FROM searches').all();
  for (const unsafe of ['', '地址 https://example.org', 'sample@example.org', '13800000000', 'x'.repeat(101)]) {
    assert.equal((await search.find(unsafe)).ok, false);
  }
  assert.equal(rows().length, 0);
  const { searchId, matches } = await search.find('营业时间在哪里？');
  assert.equal(highlighted, undefined);
  const ref = { searchId, id: matches[0].id, action: 'locate' };
  assert.equal((await search.respond(ref)).ok, true);
  assert.deepEqual(highlighted, { id: '7-2', pageVersion: 7 });
  assert.equal(rows()[0].status, 'located');
  assert.ok((await search.respond({ ...ref, action: 'dismiss' })).ok);
  assert.equal(rows().length, 1);
  assert.equal(rows()[0].url, snapshot.url);
  assert.equal(rows()[0].dismissed, 1);
  assert.equal((await search.respond(ref)).ok, false);
  await search.find('不存在');
  assert.equal((await search.respond({ ...ref, id: matches[1].id })).ok, false);
  assert.equal(rows()[1].status, 'no-match');
  for (let i = 0; i < 60; i++) await search.find('第' + i + '条');
  assert.equal(rows().length, 50);
  assert.equal(rows()[0].question, '第10条');
  assert.ok(search.erase().ok);
  assert.equal(rows().length, 0);
});
