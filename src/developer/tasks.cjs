const { randomUUID } = require('node:crypto');

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function checkVersion(value) {
  if (!['v1', 'v2'].includes(value)) throw new RequestError('请选择标准版或简明版。');
  return value;
}

function exampleTasks(pageVersion) {
  const simple = checkVersion(pageVersion) === 'v2';
  const query = simple ? '想查什么' : '查询内容';
  const name = simple ? '参加人姓名' : '预约姓名';
  return [
    { name: '查询营业时间', page: 'search', pageVersion, steps: [
      { kind: 'find', target: query },
      { kind: 'fill', target: query, value: '营业时间' },
      { kind: 'click', target: simple ? '开始查询' : '查询服务' },
      { kind: 'expect', target: '营业时间为工作日 09:00–17:00' },
    ] },
    { name: '填写活动预约', page: 'appointment', pageVersion, steps: [
      { kind: 'find', target: name },
      { kind: 'fill', target: name, value: '林小青' },
      { kind: 'fill', target: simple ? '参加日期' : '预约日期', value: '2027-01-18' },
      { kind: 'click', target: simple ? '检查资料' : '核对预约' },
      { kind: 'expect', target: '请核对演示预约' },
      { kind: 'click', target: simple ? '完成演示' : '确认演示' },
      { kind: 'expect', target: '演示预约已完成' },
    ] },
  ];
}

function required(value, max, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f]/u.test(value)) {
    throw new RequestError(field + '应填写 1 至 ' + max + ' 个可见字符。');
  }
  return value.trim();
}

function validateTask(data) {
  const pageVersion = checkVersion(data?.pageVersion);
  const name = required(data.name, 60, '任务名称');
  if (!['search', 'appointment'].includes(data.page)) throw new RequestError('起点只支持两种自建练习页。');
  if (!Array.isArray(data.steps) || data.steps.length < 2 || data.steps.length > 16) {
    throw new RequestError('每个任务应包含 2 至 16 步。');
  }
  const steps = data.steps.map((step, i) => {
    const field = '第 ' + (i + 1) + ' 步';
    if (!['find', 'fill', 'click', 'expect'].includes(step?.kind)) {
      throw new RequestError(field + '的动作不支持。');
    }
    const item = { kind: step.kind, target: required(step.target, 100, field + '的目标文字') };
    if (step.kind === 'fill') {
      item.value = required(step.value, 80, field + '的虚构资料');
      if (/@|(?:\d[ -]*){11,}/u.test(item.value)) throw new RequestError(field + '请只使用虚构的演示资料。');
    }
    return item;
  });
  if (steps.at(-1).kind !== 'expect') throw new RequestError('最后一步应选择“检查结果”，写清完成时网页应显示的文字。');
  return { name, page: data.page, pageVersion, steps };
}

function createTasks(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS tasks (' +
    'id TEXT PRIMARY KEY, name TEXT NOT NULL, page TEXT NOT NULL, pageVersion TEXT NOT NULL, ' +
    'steps TEXT NOT NULL, revision INTEGER NOT NULL, updatedAt TEXT NOT NULL)'
  );
  const byId = db.prepare('SELECT * FROM tasks WHERE id=?');
  const byVersion = db.prepare('SELECT * FROM tasks WHERE pageVersion=? ORDER BY updatedAt DESC, rowid DESC');
  const add = db.prepare('INSERT INTO tasks (id,name,page,pageVersion,steps,revision,updatedAt) VALUES (?,?,?,?,?,1,?)');
  const edit = db.prepare('UPDATE tasks SET name=?,page=?,steps=?,updatedAt=?,revision=revision+1 ' +
    'WHERE id=? AND pageVersion=? AND revision=?');
  const parse = (row) => ({ ...row, steps: JSON.parse(row.steps) });

  function get(id) {
    const row = typeof id === 'string' && byId.get(id);
    if (!row) throw new RequestError('没有找到已保存的任务。', 404);
    return parse(row);
  }

  function list(version) {
    return { examples: exampleTasks(version), tasks: byVersion.all(version).map(parse) };
  }

  function save(data) {
    const { name, page, pageVersion, steps } = validateTask(data);
    const updatedAt = new Date().toISOString();
    if (data.id === undefined) {
      const id = randomUUID();
      add.run(id, name, page, pageVersion, JSON.stringify(steps), updatedAt);
      return get(id);
    }
    if (typeof data.id !== 'string' || !Number.isSafeInteger(data.revision)) {
      throw new RequestError('缺少任务编号或修订号，请重新打开。');
    }
    if (edit.run(name, page, JSON.stringify(steps), updatedAt, data.id, pageVersion, data.revision).changes !== 1) {
      throw new RequestError('此版本已变化。请重新打开任务，或将修改另存为副本。', 409);
    }
    return get(data.id);
  }
  return { get, list, save };
}

module.exports = { createTasks, RequestError, exampleTasks, validateTask };
