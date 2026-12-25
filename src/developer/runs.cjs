const { randomUUID } = require('node:crypto');
const { RequestError } = require('./tasks.cjs');

function createRuns(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS runs (' +
    'id TEXT PRIMARY KEY, source TEXT NOT NULL, taskId TEXT NOT NULL, revision INTEGER NOT NULL, ' +
    'name TEXT NOT NULL, page TEXT NOT NULL, pageVersion TEXT NOT NULL, plan TEXT NOT NULL, ' +
    'total INTEGER NOT NULL, status TEXT NOT NULL, startedAt TEXT NOT NULL, finishedAt TEXT, ' +
    'elapsedMs INTEGER, engine TEXT, isolated INTEGER, failure TEXT);' +
    'CREATE TABLE IF NOT EXISTS run_steps (' +
    'runId TEXT NOT NULL REFERENCES runs(id), ordinal INTEGER NOT NULL, kind TEXT NOT NULL, ' +
    'target TEXT NOT NULL, ok INTEGER NOT NULL, url TEXT NOT NULL, focus TEXT NOT NULL, ' +
    'elapsedMs INTEGER NOT NULL, reason TEXT NOT NULL, screenshot BLOB, PRIMARY KEY(runId,ordinal));' +
    'CREATE INDEX IF NOT EXISTS runs_by_task ON runs(taskId,startedAt)'
  );
  const fields = 'id,source,taskId,revision,name,page,pageVersion,total,status,startedAt,finishedAt,' +
    'elapsedMs,engine,isolated,failure,(SELECT count(*) FROM run_steps WHERE runId=runs.id) AS recorded';
  const insert = db.prepare('INSERT INTO runs(id,source,taskId,revision,name,page,pageVersion,plan,total,status,startedAt)' +
    " VALUES(?,'evaluation',?,?,?,?,?,?,?,'running',?)");
  const step = db.prepare('INSERT INTO run_steps(runId,ordinal,kind,target,ok,url,focus,elapsedMs,reason,screenshot)' +
    ' VALUES (?,?,?,?,?,?,?,?,?,?)');
  const finish = db.prepare("UPDATE runs SET status=?,failure=?,finishedAt=?,elapsedMs=? WHERE id=? AND status='running'");
  const one = db.prepare('SELECT ' + fields + ',plan FROM runs WHERE id=?');
  const rows = db.prepare('SELECT ordinal,kind,target,ok,url,focus,elapsedMs,reason,' +
    'screenshot IS NOT NULL AS hasScreenshot FROM run_steps WHERE runId=? ORDER BY ordinal');
  const image = db.prepare('SELECT screenshot FROM run_steps WHERE runId=? AND ordinal=? AND ok=0');
  const browser = db.prepare('UPDATE runs SET engine=?,isolated=? WHERE id=?');

  function start(task) {
    const id = randomUUID();
    insert.run(id, task.id, task.revision, task.name, task.page, task.pageVersion,
      JSON.stringify(task.steps), task.steps.length + 1, new Date().toISOString());
    return id;
  }
  function record(id, ordinal, item, screenshot = null) {
    step.run(id, ordinal, item.kind, item.target, Number(item.ok), item.url, item.focus,
      item.elapsedMs, item.reason, screenshot);
  }
  function get(id) {
    const row = one.get(id);
    if (!row) throw new RequestError('运行记录不存在。', 404);
    return { ...row, plan: JSON.parse(row.plan), steps: rows.all(id).map((s) =>
      ({ ...s, ok: Boolean(s.ok), hasScreenshot: Boolean(s.hasScreenshot) })) };
  }
  function list(params) {
    const where = [];
    const values = [];
    for (const field of ['taskId', 'pageVersion', 'status']) {
      const value = params.get(field);
      if (value) {
        where.push(field + '=?');
        values.push(value);
      }
    }
    const offset = Number(params.get('offset') || 0);
    if (!Number.isSafeInteger(offset) || offset < 0) throw new RequestError('无效的列表起点。');
    const from = ' FROM runs' + (where.length ? ' WHERE ' + where.join(' AND ') : '');
    const { total } = db.prepare('SELECT count(*) AS total' + from).get(...values);
    const runs = db.prepare('SELECT ' + fields + from + ' ORDER BY rowid DESC LIMIT 30 OFFSET ?').all(...values, offset);
    return { runs, total, offset };
  }
  function complete(id, error = '') {
    const run = get(id);
    if (run.status !== 'running') return;
    const failure = run.steps.find((s) => !s.ok);
    // Never infer a pass from the absence of an exception or from a partial trace.
    const full = run.isolated === 1 && run.total === run.steps.length && run.steps[0].kind === 'open' &&
      run.steps.at(-1).kind === 'expect' && run.steps.every((s, i) => s.ordinal === i + 1 &&
        (!i || (s.kind === run.plan[i - 1].kind && s.target === run.plan[i - 1].target)));
    const reason = failure ? failure.reason || '步骤执行失败。' :
      error || (!full && '运行未完成，缺少完整的步骤记录。') || null;
    finish.run(reason ? 'failed' : 'passed', reason, new Date().toISOString(),
      Math.max(0, Date.now() - Date.parse(run.startedAt)), id);
  }
  function screenshot(id, ordinal) {
    const data = image.get(id, ordinal)?.screenshot;
    if (!data) throw new RequestError('此步骤没有保存截图。', 404);
    return Buffer.from(data);
  }
  function recover() {
    for (const row of db.prepare("SELECT id FROM runs WHERE status='running'").all()) {
      complete(row.id, '上次评测在应用关闭时中断，请重新运行。');
    }
  }
  return { start, record, list, get, screenshot, complete, recover,
    environment: (id, engine, isolated) => browser.run(engine, Number(isolated), id) };
}
module.exports = { createRuns };
