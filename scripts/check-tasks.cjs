const assert = require('node:assert/strict');
const { runDesktop, until } = require('./desktop-harness.cjs');
const { workbench } = require('./workbench-harness.cjs');
const { runInDemoView } = require('../src/demo/action.cjs');
const { exampleTasks } = require('../src/developer/tasks.cjs');

runDesktop(async ({ ui, page, site, open }) => {
  await ui(() => window.desktop.openDemo('search'));
  const origin = new URL(site().getURL()).origin;
  const initial = site().getURL();
  const { dev, change, click, text, save, reload, ready, capture, window } = await workbench(ui);
  assert.equal(await dev(() => typeof window.require), 'undefined');
  assert.equal(await dev(() => typeof window.desktop), 'undefined');
  assert.equal(await dev(() => location.pathname), '/developer/tasks');
  assert.notEqual(window.webContents.session, site().session);
  const workOrigin = await dev(() => location.origin);
  assert.equal((await fetch(workOrigin + '/tasks?pageVersion=v1')).status, 403);
  assert.equal(await text('#state'), '示例模板');
  assert.equal(await text('#count'), '0');
  await capture('week-4-editor');
  await click('#add');
  assert.equal(await text('#length'), '5');
  await click('#steps li:nth-child(4) [data-edit="up"]');
  assert.equal(await dev(() => document.querySelector('#steps li:nth-child(3) .kind').value), 'find');
  await click('#steps li:nth-child(3) [data-edit="remove"]');
  await change('#name', '查询到站路线');
  await change('#steps li:nth-child(2) .value', '交通路线');
  await change('#steps li:last-child .target', '乘坐演示专线');
  const id = await save();
  assert.ok(id);
  assert.equal(await text('#count'), '1');
  await change('#steps li:nth-child(2) .value', '交通');
  await save();
  assert.equal(await text('#state'), '修订 2');
  await reload();
  await ready();
  assert.equal(await dev(() => document.getElementById('name').value), '查询到站路线');
  assert.equal(await dev(() => document.querySelector('#steps li:nth-child(2) .value').value), '交通');
  assert.equal(await dev(() => document.querySelector('#steps li:last-child .target').value), '乘坐演示专线');
  await capture('week-4-reopened');
  const edited = await dev(async (id) => (await fetch('/tasks/' + id)).json(), id);
  await change('#version', 'v2');
  await until(async () => await text('#count') === '0', '按版本过滤');
  await click('#examples button:nth-child(2)');
  assert.equal(await dev(() => document.querySelector('#steps .target').value), '参加人姓名');
  await save();
  await capture('week-4-appointment');
  await change('#version', 'v1');
  await until(() => dev(() => document.querySelector('#saved button')?.textContent.includes('到站')), '重读标准版');
  await click('#saved button');
  assert.equal(await text('#state'), '修订 2');
  await click('#copy');
  await until(async () => await text('#count') === '2', '另存副本');
  await change('#steps li:last-child .kind', 'click');
  await click('#save');
  await until(async () => (await text('#message')).includes('最后一步'), '拒绝缺少完成条件的任务');
  assert.equal(await text('#state'), '未保存');
  await capture('week-4-invalid');
  window.setContentSize(900, 650);
  await until(() => dev(() => innerWidth === 900), '最小窗口');
  assert.ok(await dev(() => ['body', '#editor', 'aside'].every((s) => {
    const node = document.querySelector(s);
    return node.scrollWidth <= node.clientWidth;
  })));
  window.close();
  assert.equal(site().getURL(), initial);
  assert.equal(await page(() => document.getElementById('keyword').value), '');
  console.log('通过：编辑、增删排序、修订、重开、按版本隔离、另存副本、错误提示与 900×650 布局。');

  for (const task of [edited, ...exampleTasks('v1'), ...exampleTasks('v2')]) {
    const url = origin + '/demo/' + task.page + '?version=' + task.pageVersion;
    await open(url);
    const results = [];
    for (const step of task.steps) {
      const row = await runInDemoView(site(), { origin, pageVersion: task.pageVersion }, step);
      results.push(row);
      assert.equal(row.url, url);
      assert.ok(row.ok, JSON.stringify(row));
    }
    console.log('通过：' + task.pageVersion + ' ' + task.name + ' ' + results.length + ' 步。');
  }
  await open(initial);
  const act = (target) => runInDemoView(site(), { origin, pageVersion: 'v1' }, { kind: 'click', target });
  const missing = await act('已删除的按钮');
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /没有找到/);
  await page(() => {
    const button = document.querySelector('button[type=submit]');
    button.after(button.cloneNode(true));
  });
  const duplicate = await act('查询服务');
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.reason, /2 个同名/);
  assert.equal(await page(() => document.getElementById('result').innerText), '');
  const other = await runInDemoView(site(), { origin, pageVersion: 'v2' }, { kind: 'fill', target: '查询内容', value: '营业时间' });
  assert.equal(other.ok, false);
  assert.equal(await page(() => document.getElementById('keyword').value), '');
  console.log('受控失败：' + missing.reason + ' ' + duplicate.reason + ' 版本不符时未填写。');
});
