const assert = require('node:assert/strict');
const { runDesktop, until } = require('./desktop-harness.cjs');

runDesktop(async ({ ui, site, page, open, capture }) => {
  const read = async () => {
    const result = await ui(() => window.desktop.readPage());
    assert.ok(result.ok, result.error);
    return result.snapshot;
  };
  const highlight = (ref) => ui((ref) => window.desktop.highlight(ref), ref);
  const ref = (snapshot, candidate) => ({ pageVersion: snapshot.pageVersion, id: candidate.id });
  const summaryReady = () => until(() => ui(() =>
    document.querySelector('#summary-list button')?.textContent), '页面概要');
  async function markFirst(name, index = 0) {
    await summaryReady();
    const before = site().getURL();
    await ui((i) => {
      const button = document.querySelectorAll('#summary-list button')[i];
      button.scrollIntoView({ block: 'nearest' });
      button.click();
    }, index);
    await until(() => ui(() => document.querySelector('#summary-list .selected')?.textContent), '列表项高亮');
    assert.equal(site().getURL(), before);
    assert.ok(await page(() => document.getAnimations().some((a) =>
      a.effect?.getKeyframes().some((frame) => frame.outlineColor || frame.outline))));
    if (name) await capture(name);
  }

  assert.equal((await ui(() => window.desktop.readPage())).ok, false);
  assert.equal((await ui(() => window.desktop.openDemo('other'))).ok, false);
  await ui(() => document.querySelector('#site-welcome [data-demo="search"]').click());
  await summaryReady();
  assert.ok(site().getURL().endsWith('/demo/search'));
  await markFirst('week-2-search', 3);
  const search = await read();
  assert.ok(search.candidates.some((item) => item.name === '查询内容' && item.role === 'textbox'));
  assert.ok(search.candidates.some((item) => item.name === '查询服务' && item.role === 'button'));
  const beforeRefresh = ref(search, search.candidates[0]);
  await page(() => {
    const input = document.getElementById('keyword');
    input.value = '营业时间';
    document.querySelector('button[type=submit]').click();
  });
  assert.match(await page(() => document.querySelector('#result').textContent), /09:00/);
  await page(() => document.getElementById('reset').click());
  assert.deepEqual(await page(() => [document.getElementById('keyword').value,
    document.getElementById('result').textContent]), ['', '']);
  const prevKey = await ui(async () => (await window.desktop.getState()).pageKey);
  await ui(() => document.getElementById('reload').click());
  await until(() => ui(async (v) => (await window.desktop.getState()).pageKey !== v,
    prevKey), '刷新完成');
  await summaryReady();
  assert.equal((await highlight(beforeRefresh)).ok, false);

  await page(() => {
    const password = document.createElement('input');
    password.type = 'password';
    password.value = 'private-password';
    password.placeholder = 'secret-password-label';
    const hidden = document.createElement('button');
    hidden.hidden = true;
    hidden.textContent = 'hidden-control';
    document.body.append(password, hidden);
    document.getElementById('keyword').value = 'private-search';
  });
  const filtered = await read();
  assert.doesNotMatch(JSON.stringify(filtered), /private-|hidden-control|secret-password-label/);
  const control = filtered.candidates.find((item) => item.name === '查询服务');
  const target = ref(filtered, control);
  assert.equal((await highlight(target)).ok, true);
  await page(() => {
    const btn = document.querySelector('button[type=submit]');
    btn.replaceWith(btn.cloneNode(true));
  });
  assert.equal((await highlight(target)).stale, true);
  console.log('通过：查询、重置、敏感字段过滤、刷新和同名节点替换后旧编号失效。');

  const opened = await ui(() => window.desktop.openDemo('appointment'));
  assert.ok(opened.ok);
  await summaryReady();
  await page(() => {
    document.getElementById('name').value = '林小青';
    document.getElementById('date').value = '2027-03-12';
    document.getElementById('appointment').requestSubmit();
  });
  assert.equal(await page(() => document.querySelector('dialog').open), true);
  await capture('week-2-appointment');
  await page(() => document.getElementById('change').click());
  assert.equal(await page(() => document.querySelector('dialog').open), false);
  await page(() => {
    document.getElementById('appointment').requestSubmit();
    document.getElementById('confirm').click();
  });
  assert.match(await page(() => document.getElementById('result').textContent), /演示预约已完成/);
  await page(() => document.getElementById('reset').click());
  assert.deepEqual(await page(() => ['name', 'date'].map((id) => document.getElementById(id).value)), ['', '']);
  assert.ok(await page(() => !window.desktop && !window.require && !window.process));
  console.log('通过：预约、弹窗、返回修改、演示确认与重置。');

  if (!process.argv.includes('--public')) return;
  for (const [url, label] of [['https://www.iana.org/domains/reserved', 'iana'], ['https://www.python.org/', 'python']]) {
    await open(url);
    await markFirst('week-2-' + label, label === 'python' ? 3 : 1);
    const snapshot = await read();
    assert.ok(snapshot.candidates.some((item) => item.role === 'link'));
    console.log(JSON.stringify({ ...snapshot, candidates: snapshot.candidates.slice(0, 5) }));
  }
});
