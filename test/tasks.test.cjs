const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createTasks, validateTask, exampleTasks } = require('../src/developer/tasks.cjs');
const { startDeveloper } = require('../src/developer/server.cjs');

test('两个版本的查询和填写模板独立，保存后跨数据库重开，旧修订无法覆盖', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'tyw-tasks-'));
  const file = path.join(dir, 'tasks.sqlite');
  let db = new DatabaseSync(file);
  t.after(() => { db.close(); rmSync(dir, { recursive: true }); });
  let tasks = createTasks(db);
  const v1 = tasks.list('v1');
  const v2 = tasks.list('v2');
  assert.equal(v1.tasks.length, 0);
  assert.equal(v1.examples.length, 2);
  assert.notEqual(v1.examples[1].steps[0].target, v2.examples[1].steps[0].target);
  const task = tasks.save(v1.examples[0]);
  assert.equal(task.revision, 1);
  task.steps[1].value = '交通路线';
  const edited = tasks.save(task);
  assert.equal(edited.revision, 2);
  assert.throws(() => tasks.save(task), { status: 409 });
  assert.throws(() => tasks.save({ ...edited, pageVersion: 'v2' }), { status: 409 });
  db.close();
  db = new DatabaseSync(file);
  tasks = createTasks(db);
  assert.deepEqual(tasks.get(task.id), edited);
  assert.equal(tasks.list('v2').tasks.length, 0);
  assert.equal(tasks.list('v1').examples[0].steps[1].value, '营业时间');
});

test('任务卡限制起点、文本和动作，最后一步必须检查结果', () => {
  const task = exampleTasks('v1')[0];
  for (const change of [
    { page: 'https://example.org' }, { name: '  ' }, { pageVersion: 'v7' }, { steps: [] },
    { steps: [task.steps[0], task.steps[2]] }, { steps: [null, task.steps[3]] },
    { steps: [{ kind: 'script', target: '任意动作' }, task.steps[3]] },
    { steps: [{ kind: 'fill', target: '姓名', value: '13800000000' }, task.steps[3]] },
    { steps: [{ kind: 'find', target: ' ' }, task.steps[3]] },
  ]) assert.throws(() => validateTask({ ...task, ...change }), { status: 400 });
  assert.deepEqual(validateTask({ ...task, extra: '忽略其他字段' }), task);
});

test('工作台接口只接收本机工作台会话，按版本读取，返回保存结果及明确的错误状态', async (t) => {
  const db = new DatabaseSync(':memory:');
  const server = await startDeveloper(db);
  t.after(() => { server.close(); db.close(); });
  const { origin, token } = server;
  const headers = { authorization: 'Bearer ' + token, origin, 'content-type': 'application/json' };
  const post = (body) => fetch(origin + '/tasks', { method: 'POST', body, headers });
  assert.equal((await fetch(origin + '/developer/tasks')).status, 403);
  assert.equal((await fetch(origin + '/tasks', { headers: { ...headers, origin: 'https://example.org' } })).status, 403);
  assert.equal((await fetch(origin + '/tasks?pageVersion=v8', { headers })).status, 400);
  assert.equal((await post('{')).status, 400);
  assert.equal((await post(JSON.stringify(exampleTasks('v2')[1]))).status, 201);
  const response = await fetch(origin + '/tasks?pageVersion=v2', { headers });
  const saved = (await response.json()).tasks[0];
  assert.equal(saved.page, 'appointment');
  assert.equal((await post(JSON.stringify(saved))).status, 200);
  assert.equal((await post(JSON.stringify(saved))).status, 409);
  assert.equal((await fetch(origin + '/tasks/000', { headers })).status, 404);
  assert.equal((await fetch(origin + '/tasks/' + saved.id, { headers })).status, 200);
});
