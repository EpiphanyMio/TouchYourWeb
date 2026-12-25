const assert = require('node:assert/strict');
const { app } = require('electron');
const { DatabaseSync } = require('node:sqlite');
const { writeFileSync } = require('node:fs');
const path = require('node:path');
const { runDesktop, until } = require('./desktop-harness.cjs');
const { workbench } = require('./workbench-harness.cjs');

runDesktop(async ({ ui, site, page }) => {
  const demo = await ui(() => window.desktop.openDemo('search'));
  assert.ok(demo.ok);
  await page(() => {
    document.querySelector('input').value = '用户窗口保留的草稿';
    document.cookie = 'demo_isolation=present; Path=/; SameSite=Strict';
    localStorage.setItem('demo_isolation', 'present');
    sessionStorage.setItem('demo_isolation', 'present');
  });
  const userState = () => page(() => ({
    url: location.href, input: document.querySelector('input').value,
    result: document.getElementById('result').textContent, cookie: document.cookie,
    local: localStorage.getItem('demo_isolation'), session: sessionStorage.getItem('demo_isolation'),
  }));
  const baseline = await userState();
  assert.ok(baseline.cookie.includes('demo_isolation=present'));
  const { dev, change, click, text, save, reload, ready, capture, window } = await workbench(ui);
  const listReady = () => until(() => dev(() => !document.getElementById('library')?.hidden &&
    Boolean(document.querySelector('#rows a'))), '运行列表');
  const runReady = () => until(() => dev(() => ['failed', 'passed'].includes(
    document.getElementById('status')?.dataset.status)), '完成评测', 45000);
  const details = () => dev(async () => (await fetch(location.pathname.slice('/developer'.length))).json());
  async function run(status) {
    await click('#run');
    await runReady();
    const result = await details();
    console.log(JSON.stringify({ id: result.id, revision: result.revision, page: result.page,
      version: result.pageVersion, status: result.status, ms: result.elapsedMs, engine: result.engine,
      isolated: result.isolated, steps: result.steps.map((s) => [s.kind, s.ok, s.elapsedMs]), reason: result.failure }));
    assert.equal(result.status, status, result.failure || result.name);
    assert.equal(result.source, 'evaluation');
    assert.equal(result.isolated, 1);
    assert.equal(result.steps[0].kind, 'open');
    assert.equal(result.steps.at(-1).ok, status === 'passed');
    assert.ok(result.steps.every((s, i) => s.elapsedMs >= 0 && s.focus && s.ordinal === i + 1 &&
      s.url.startsWith(new URL(baseline.url).origin + '/demo/')));
    assert.deepEqual(await userState(), baseline);
    return result;
  }
  // A template cannot run until saved. A changed task must first receive a new revision.
  assert.ok(await dev(() => document.getElementById('run').disabled));
  const taskId = await save();
  await capture('week-5-task');
  const query = await run('passed');
  assert.equal(query.steps.length, 5);
  assert.equal(query.steps.at(-1).kind, 'expect');
  assert.ok(query.steps.every((s) => !s.hasScreenshot));
  await capture('week-5-success');
  await click('#task');
  await ready();
  await change('#steps li:nth-child(3) .target', '查询服务（误写）');
  assert.ok(await dev(() => document.getElementById('run').disabled));
  assert.equal(await save(), taskId);
  const wrong = await run('failed');
  assert.equal(wrong.steps.length, 4);
  assert.equal(wrong.steps.at(-1).kind, 'click');
  assert.equal(wrong.steps.at(-1).hasScreenshot, true);
  assert.match(wrong.failure, /没有找到可见的/);
  assert.equal(await dev(() => document.querySelectorAll('#timeline [data-status="skipped"]').length), 1);
  const imageReady = () => until(() => dev(() => document.getElementById('thumbnail')?.naturalWidth === 1120), '保存的失败截图');
  await click('[data-step="1"]');
  assert.ok(await dev(() => document.getElementById('snapshot').hidden));
  await click('[data-step="4"]');
  await imageReady();
  assert.equal(await text('#reason'), wrong.failure);
  await capture('week-5-failure');
  await click('#expand');
  await until(() => dev(() => document.getElementById('preview').open &&
    document.getElementById('full').naturalWidth === 1120), '放大截图');
  await click('#close');
  await reload();
  await runReady();
  await imageReady();
  assert.equal((await details()).id, wrong.id);
  assert.equal(await text('#reason'), wrong.failure);
  const source = await dev(() => document.getElementById('thumbnail').src);
  assert.equal((await fetch(source)).status, 403);
  const db = new DatabaseSync(path.join(app.getPath('userData'), 'touchyourweb.sqlite'), { readOnly: true });
  const image = db.prepare('SELECT screenshot FROM run_steps WHERE runId=? AND ordinal=4').get(wrong.id);
  assert.equal(Buffer.from(image.screenshot).subarray(1, 4).toString(), 'PNG');
  if (process.argv.includes('--evidence')) {
    writeFileSync(path.join(__dirname, '../docs/screenshots/week-5-page.png'), image.screenshot);
  }
  db.close();

  await click('#task');
  await ready();
  await click('#history');
  await listReady();
  assert.equal(await dev(() => document.querySelectorAll('#rows tr').length), 2);
  await click('#rows tr:last-child a');
  await runReady();
  const first = await details();
  assert.equal(first.id, query.id);
  assert.equal(first.revision, 1);
  assert.equal(first.plan[2].target, '查询服务');
  await click('#task');
  await ready();
  await change('#version', 'v2');
  await until(() => dev(() => document.querySelector('#steps .target').value === '想查什么'), '简明版');
  await click('#examples button:nth-child(2)');
  await save();
  const appointment = await run('passed');
  assert.equal(appointment.steps.length, 8);
  assert.equal(appointment.steps[5].kind, 'expect');
  assert.equal(appointment.steps[6].target, '完成演示');
  await capture('week-5-appointment');
  await click('nav a[href="/developer/runs"]');
  await listReady();
  assert.equal(await dev(() => document.querySelectorAll('#rows tr').length), 3);
  await capture('week-5-list');
  await change('#filter', 'failed');
  await until(() => dev(() => document.querySelectorAll('#rows tr').length === 1), '筛选失败');
  assert.ok(await dev((id) => document.querySelector('#rows a').href.includes(id), wrong.id));
  await click('#rows a');
  await runReady();
  await imageReady();
  if (window.isMaximized()) window.unmaximize();
  window.setContentSize(900, 650);
  await until(() => dev(() => Math.abs(innerWidth - 900) <= 1 && Math.abs(innerHeight - 650) <= 1), '最小窗口');
  assert.ok(await dev(() => document.documentElement.scrollWidth <= innerWidth));
  window.close();
  const again = await workbench(ui);
  await again.click('nav a[href="/developer/runs"]');
  await until(() => again.dev(() => document.querySelectorAll('#rows tr').length === 3), '工作台重开后读取历史');
  const index = await again.dev((id) => [...document.querySelectorAll('#rows a')].findIndex((link) => link.href.includes(id)), wrong.id);
  await again.click('#rows tr:nth-child(' + (index + 1) + ') a');
  await until(() => again.dev(() => document.getElementById('thumbnail')?.naturalWidth === 1120), '工作台重开后读取截图');
  assert.equal(await again.text('#reason'), wrong.failure);
  assert.equal(site().getURL(), baseline.url);
  assert.deepEqual(await userState(), baseline);
  console.log('通过：真实列表与详情、任务快照、失败后停止、放大截图、刷新、重开、筛选、用户页与登录标记隔离。');
});
