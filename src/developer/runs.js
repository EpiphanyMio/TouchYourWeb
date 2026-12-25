const byId = (id) => document.getElementById(id);
const statuses = { passed: '通过', failed: '失败', running: '运行中', skipped: '未执行', pending: '待执行' };
const labels = { open: '打开网页', find: '找到控件', fill: '填写', click: '点击', expect: '检查结果' };
const query = new URLSearchParams(location.search);
const runId = location.pathname.split('/')[3];
const filter = byId('filter');
const dialog = byId('preview');
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium', hour12: false });
let timer;
let generation = 0;
let selected = 0;
let pinned = false;

function el(tag, text, className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
function setStatus(node, status) {
  node.dataset.status = status;
  node.textContent = statuses[status];
}
function duration(ms) {
  if (ms == null) return '—';
  return ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' 秒';
}
function version(run) {
  return (run.pageVersion === 'v2' ? 'V2 简明版' : 'V1 标准版') + ' · 修订 ' + run.revision;
}

function showList({ runs, total, offset }) {
  const rows = byId('rows');
  const focused = document.activeElement.closest('#rows a')?.href;
  rows.replaceChildren();
  byId('library').hidden = false;
  byId('empty').hidden = Boolean(runs.length);
  byId('clear').hidden = !query.has('taskId');
  if (query.has('taskId')) byId('scope').textContent = '仅显示所选任务的各次独立评测。';
  for (const run of runs) {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    const link = el('a', run.name);
    link.href = '/developer/runs/' + run.id + location.search;
    name.append(link, el('span', '评测 · ' + run.id.slice(0, 8), 'short-id'));
    const status = document.createElement('td');
    const badge = el('span', '', 'badge');
    setStatus(badge, run.status);
    status.append(badge);
    row.append(name, el('td', version(run)), status, el('td', run.recorded + ' / ' + run.total),
      el('td', duration(run.elapsedMs)), el('td', date.format(new Date(run.startedAt))));
    rows.append(row);
    if (link.href === focused) link.focus({ preventScroll: true });
  }
  byId('previous').disabled = offset === 0;
  byId('next').disabled = offset + runs.length >= total;
  byId('total').textContent = total ? '第 ' + (offset + 1) + '–' + (offset + runs.length) + ' 条，共 ' + total + ' 条' : '共 0 条';
  return runs.some((run) => run.status === 'running');
}

function showStep(run, item) {
  selected = item.ordinal;
  for (const button of byId('timeline').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.step) === selected));
  }
  const action = item.kind === 'find' && !item.ok ? '查找控件' : labels[item.kind];
  byId('step-title').textContent = '第 ' + selected + ' 步 · ' + action;
  setStatus(byId('outcome'), item.ok ? 'passed' : 'failed');
  byId('reason').textContent = item.reason;
  byId('reason').dataset.error = String(!item.ok);
  const facts = byId('facts');
  facts.replaceChildren();
  for (const [key, value] of [
    [item.kind === 'expect' ? '预期文字' : item.kind === 'open' ? '起始页面' : '控件名称', item.target],
    ['执行耗时', duration(item.elapsedMs)], ['步骤后焦点', item.focus],
    ['当时网址', item.url || '尚未打开'], ['评测浏览器', run.engine || '未取得'],
  ]) facts.append(el('dt', key), el('dd', value));
  byId('snapshot').hidden = !item.hasScreenshot;
  byId('no-image').textContent = item.hasScreenshot ? '' : item.ok ? '本步已通过，仅为失败步骤保存截图。' :
    '未取得网页截图，请根据上述原因检查运行环境。';
  if (item.hasScreenshot) {
    const thumbnail = byId('thumbnail');
    thumbnail.alt = '第 ' + selected + ' 步失败时的网页，' + item.reason;
    thumbnail.src = '/runs/' + run.id + '/steps/' + selected + '/screenshot';
  }
}

function showRun(run) {
  byId('detail').hidden = false;
  document.title = run.name + ' · 运行详情';
  byId('task').href = '/developer/tasks?pageVersion=' + run.pageVersion + '&task=' + run.taskId;
  byId('back').href = '/developer/runs' + location.search;
  byId('run-id').textContent = '编号 ' + run.id;
  byId('title').textContent = run.name;
  setStatus(byId('status'), run.status);
  byId('context').textContent = ['独立评测', version(run), date.format(new Date(run.startedAt)),
    '总耗时 ' + duration(run.elapsedMs), run.isolated ? '初始会话为空' : '会话未确认'].join('　');
  const failed = run.steps.find((s) => !s.ok);
  const completion = byId('completion');
  completion.dataset.status = run.status;
  const remaining = run.total - run.recorded;
  if (run.status === 'passed') {
    completion.textContent = '已完成全部 ' + run.total + ' 步，在网页中看到“' + run.plan.at(-1).target + '”。';
  } else if (run.status === 'failed') {
    completion.textContent = failed ? '在第 ' + failed.ordinal + ' 步停止。' +
      (remaining ? '后续 ' + remaining + ' 步未执行。' : '') + '选择失败步骤可查看原因。' : run.failure;
  } else {
    completion.textContent = '正在评测，步骤会自动更新。';
  }
  byId('progress').textContent = run.recorded + ' / ' + run.total;
  const list = byId('timeline');
  const hadFocus = document.activeElement.closest('#timeline button')?.dataset.step;
  list.replaceChildren();
  const plan = [{ kind: 'open', target: run.page === 'search' ? '服务查询' : '活动预约' }, ...run.plan];
  for (const [i, step] of plan.entries()) {
    const item = run.steps[i];
    const state = item ? (item.ok ? 'passed' : 'failed') : (run.status === 'running' ? 'pending' : 'skipped');
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.step = String(i + 1);
    button.dataset.status = state;
    button.disabled = !item;
    const label = el('span', '', 'description');
    const action = step.kind === 'find' && !item?.ok ? '查找控件' : labels[step.kind];
    label.append(el('strong', action), el('span', step.target));
    const result = el('span', '', 'mini-result');
    result.append(el('strong', statuses[state]), el('span', duration(item?.elapsedMs)));
    button.append(el('span', String(i + 1).padStart(2, '0'), 'marker'), label, result);
    button.addEventListener('click', () => {
      pinned = true;
      showStep(run, item);
    });
    row.append(button);
    list.append(row);
    if (hadFocus === button.dataset.step) button.focus({ preventScroll: true });
  }
  const chosen = (pinned && run.steps[selected - 1]) || failed || run.steps.at(-1);
  byId('facts').closest('section').hidden = !chosen;
  if (chosen) showStep(run, chosen);
  return run.status === 'running';
}

async function refresh() {
  clearTimeout(timer);
  const request = ++generation;
  const url = runId ? '/runs/' + runId : '/runs?' + query;
  try {
    const response = await fetch(url);
    const data = await response.json();
    if (request !== generation) return;
    if (!response.ok) throw new Error(data.error || '读取记录失败。');
    byId('alert').hidden = true;
    const again = runId ? showRun(data) : showList(data);
    if (again) timer = setTimeout(refresh, 500);
  } catch (error) {
    if (request !== generation) return;
    byId('alert').textContent = error.message + ' 可刷新页面重试或从顶部进入运行记录。';
    byId('alert').hidden = false;
  } finally {
    if (request === generation) byId('loading').hidden = true;
  }
}

function changePage(delta) {
  const offset = delta ? Math.max(0, Number(query.get('offset') || 0) + delta) : 0;
  if (offset) query.set('offset', offset);
  else query.delete('offset');
  if (filter.value) query.set('status', filter.value);
  else query.delete('status');
  history.replaceState(null, '', location.pathname + (query.size ? '?' + query : ''));
  window.scrollTo(0, 0);
  refresh();
}
filter.value = query.get('status') || '';
filter.addEventListener('change', () => changePage(0));
byId('previous').addEventListener('click', () => changePage(-30));
byId('next').addEventListener('click', () => changePage(30));
byId('refresh').addEventListener('click', refresh);
byId('thumbnail').addEventListener('error', () => {
  byId('snapshot').hidden = true;
  byId('no-image').textContent = '截图无法读取，请刷新页面。';
});
byId('expand').addEventListener('click', () => {
  byId('full').src = byId('thumbnail').src;
  dialog.showModal();
});
byId('close').addEventListener('click', () => dialog.close());
refresh();
