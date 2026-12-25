const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: delay } = require('node:timers/promises');
const { createRuns } = require('../src/developer/runs.cjs');
const { createTasks, exampleTasks } = require('../src/developer/tasks.cjs');
const { createEvaluations } = require('../src/developer/evaluation.cjs');

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const tasks = createTasks(db);
  const runs = createRuns(db);
  const task = tasks.save(exampleTasks('v1')[0]);
  return { db, tasks, runs, task };
}

const open = { kind: 'open', target: '查询' };
const row = (step) => ({ kind: step.kind, target: step.target, ok: true,
  url: 'http://127.0.0.1:3000/demo/search', reason: '已执行', elapsedMs: 5, focus: '页面主体' });

test('没有记录、少步骤、步骤错位、未核对隔离状态及中断均不得标为通过', (t) => {
  const { runs, task } = setup(t);
  const plan = [open, ...task.steps];
  for (const [steps, isolated] of [
    [[], 1], [plan.slice(0, 2), 1], [[open, ...task.steps.slice().reverse()], 1], [plan, 0],
  ]) {
    const id = runs.start(task);
    runs.environment(id, 'test', isolated);
    steps.forEach((step, i) => runs.record(id, i + 1, row(step)));
    runs.complete(id);
    assert.equal(runs.get(id).status, 'failed');
  }
  const interrupted = runs.start(task);
  runs.recover();
  assert.equal(runs.get(interrupted).status, 'failed');
  assert.match(runs.get(interrupted).failure, /中断/);
  const passed = runs.start(task);
  runs.environment(passed, 'test', true);
  plan.forEach((step, i) => runs.record(passed, i + 1, row(step)));
  runs.complete(passed);
  assert.equal(runs.get(passed).status, 'passed');
  assert.equal(runs.list(new URLSearchParams('status=failed')).total, 5);
  assert.equal(runs.list(new URLSearchParams('status=passed')).total, 1);
  assert.throws(() => runs.screenshot(passed, 1), { status: 404 });
  assert.throws(() => runs.get('missing'), { status: 404 });
});

test('任务修订不改写历史，截图跟随失败步骤，按任务和状态筛选并分页', (t) => {
  const { runs, task, tasks } = setup(t);
  const image = Buffer.from('test fixture');
  const id = runs.start(task);
  runs.record(id, 1, row(open));
  runs.record(id, 2, { ...row(task.steps[0]), ok: false, reason: '找不到' }, image);
  runs.complete(id);
  assert.equal(runs.get(id).failure, '找不到');
  assert.equal(runs.get(id).steps[1].hasScreenshot, true);
  assert.deepEqual(runs.screenshot(id, 2), image);
  assert.throws(() => runs.screenshot(id, 1), { status: 404 });
  const changed = tasks.save({ ...task, name: '另一名称' });
  assert.equal(runs.get(id).name, task.name);
  assert.equal(runs.get(id).revision, 1);
  for (let i = 0; i < 31; i++) runs.complete(runs.start(changed), '中止');
  const other = tasks.save(exampleTasks('v2')[1]);
  runs.complete(runs.start(other), '关闭');
  const q = new URLSearchParams({ taskId: task.id, status: 'failed' });
  assert.equal(runs.list(q).runs.length, 30);
  q.set('offset', '30');
  assert.equal(runs.list(q).runs.length, 2);
  assert.equal(runs.list(q).runs[1].id, id);
  q.set('offset', '-1');
  assert.throws(() => runs.list(q), { status: 400 });
});

test('模拟网页不响应时到期关闭会话，运行中拒绝重复启动和旧修订', async (t) => {
  const { runs, task, tasks } = setup(t);
  let closes = 0;
  let release;
  const hanging = new Promise((resolve) => { release = resolve; });
  const browser = {
    newContext: async () => ({
      route: async () => {},
      newPage: async () => ({
        goto: () => hanging,
        url: () => 'about:blank',
        isClosed: () => closes > 0,
      }),
    }),
    close: async () => { closes++; release(null); },
  };
  const service = createEvaluations({ tasks, runs, maxMs: 55, launch: async () => ({ browser }),
    getDemo: () => ({ origin: 'http://127.0.0.1:3000' }) });
  const input = { taskId: task.id, revision: task.revision };
  assert.throws(() => service.start({ ...input, revision: 0 }), { status: 409 });
  const { id } = service.start(input);
  assert.equal(runs.get(id).status, 'running');
  assert.throws(() => service.start(input), { status: 409 });
  await delay(130);
  const result = runs.get(id);
  assert.equal(result.status, 'failed');
  assert.match(result.failure, /时限/);
  assert.equal(result.steps[0].hasScreenshot, false);
  assert.equal(closes, 1);
  await service.close();
});
