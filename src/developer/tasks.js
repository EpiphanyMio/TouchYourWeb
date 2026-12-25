const byId = (id) => document.getElementById(id);
const editor = byId('editor');
const version = byId('version');
const save = byId('save');
const copy = byId('copy');
const run = byId('run');
const historyLink = byId('history');
const steps = byId('steps');
const state = byId('state');
const nameField = byId('name');
const page = byId('page');
const message = byId('message');
let current;
let dirty = false;
let library;
let loading = false;

async function api(url, body) {
  const response = await fetch(url, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : {});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '工作台请求失败。');
  return data;
}

function notify(text = '', error = false) {
  message.textContent = text;
  message.dataset.error = String(error);
}

function updateState(changed) {
  dirty = changed;
  state.dataset.dirty = String(changed);
  state.textContent = dirty ? '未保存' : current.id ? '修订 ' + current.revision : '示例模板';
  copy.hidden = !current.id;
  historyLink.hidden = !current.id;
  if (current.id) historyLink.href = '/developer/runs?taskId=' + current.id;
  run.disabled = loading || dirty || !current.id;
  run.title = run.disabled ? '请先保存任务再评测' : '在独立会话运行本次修订';
  save.classList.toggle('primary', !current.id || changed);
  save.disabled = loading || Boolean(!dirty && current.id);
  byId('add').disabled = current.steps.length >= 16;
  const last = current.steps.at(-1);
  byId('condition').textContent = last.kind === 'expect' ? '完成条件　结果区或弹窗出现“' + last.target + '”。'
    : '请在最后添加“检查结果”。';
}

function changed() {
  notify();
  updateState(true);
}

function selectTask(task) {
  current = structuredClone(task);
  nameField.value = task.name;
  page.value = task.page;
  editor.hidden = false;
  editor.scrollTop = 0;
  notify();
  updateState(false);
  renderLibrary();
  renderSteps();
  const query = new URLSearchParams({ pageVersion: version.value });
  if (current.id) query.set('task', current.id);
  else query.set('example', current.page);
  history.replaceState(null, '', '/developer/tasks?' + query);
}

function canLeave() {
  return !dirty || window.confirm('当前修改尚未保存。确定放弃修改并切换吗？');
}

function renderLibrary() {
  const { tasks, examples } = library;
  byId('count').textContent = tasks.length;
  for (const [target, entries] of [[byId('examples'), examples], [byId('saved'), tasks]]) {
    target.replaceChildren();
    for (const task of entries) {
      const button = document.createElement('button');
      button.type = 'button';
      const selected = task.id ? task.id === current.id : !current.id && task.page === current.page;
      button.setAttribute('aria-pressed', String(selected));
      button.textContent = task.name;
      const subtitle = document.createElement('span');
      const kind = task.page === 'search' ? '查询' : '填写';
      subtitle.textContent = kind + ' · ' + task.steps.length + ' 步' + (task.id ? ' · 修订 ' + task.revision : ' · 示例');
      button.append(subtitle);
      button.addEventListener('click', () => {
        if (!loading && canLeave()) {
          selectTask(task);
          nameField.focus();
        }
      });
      target.append(button);
    }
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = '还没有任务。选择上方的示例，修改后保存到这里。';
      target.append(empty);
    }
  }
}

function renderSteps() {
  const items = current.steps;
  const captions = {
    find: ['控件名称', '仅有一个可见、可用的目标。'],
    fill: ['输入框名称', ''],
    click: ['链接或按钮文字', '点击唯一目标。网页反馈由后续步骤核对。'],
    expect: ['结果应包含', '等待结果区或弹窗出现指定文字。'],
  };
  byId('length').textContent = items.length;
  steps.replaceChildren();
  items.forEach((step, i) => {
    const row = byId('step').content.firstElementChild.cloneNode(true);
    const kind = row.querySelector('.kind');
    const target = row.querySelector('.target');
    const value = row.querySelector('.value');
    const expectation = row.querySelector('.expectation');
    row.querySelector('.number').textContent = String(i + 1).padStart(2, '0');
    row.setAttribute('aria-label', '第 ' + (i + 1) + ' 步');
    kind.value = step.kind;
    target.value = step.target;
    value.value = step.value || '';
    function configure() {
      row.dataset.kind = step.kind;
      const fill = step.kind === 'fill';
      row.querySelector('.target-label').textContent = captions[step.kind][0];
      expectation.textContent = captions[step.kind][1];
      expectation.hidden = fill;
      row.querySelector('.fill-label').hidden = !fill;
    }
    configure();
    kind.addEventListener('change', () => {
      step.kind = kind.value;
      if (step.kind === 'fill') step.value = value.value;
      else delete step.value;
      configure();
      changed();
    });
    target.addEventListener('input', () => { step.target = target.value; changed(); });
    value.addEventListener('input', () => { step.value = value.value; changed(); });
    for (const control of row.querySelectorAll('[data-edit]')) {
      const action = control.dataset.edit;
      control.setAttribute('aria-label', control.title + '第 ' + (i + 1) + ' 步');
      control.disabled = action === 'up' ? i === 0 : action === 'down' ? i === items.length - 1 : items.length <= 2;
      control.addEventListener('click', () => {
        const next = action === 'up' ? i - 1 : action === 'down' ? i + 1 : Math.min(i, items.length - 2);
        items.splice(i, 1);
        if (action !== 'remove') items.splice(next, 0, step);
        renderSteps();
        changed();
        steps.children[next].querySelector('.kind').focus();
      });
    }
    steps.append(row);
  });
}

async function loadLibrary(pageVersion, params = new URLSearchParams()) {
  loading = true;
  run.disabled = true;
  version.disabled = true;
  editor.inert = true;
  try {
    library = await api('/tasks?pageVersion=' + pageVersion);
    version.value = pageVersion;
    const task = library.tasks.find((t) => t.id === params.get('task')) ||
      library.examples.find((t) => t.page === params.get('example')) || library.examples[0];
    selectTask(task);
    if (params.has('task') && !task.id) notify('没有找到此版本的任务，已显示查询示例。', true);
  } catch (error) {
    notify(error.message, true);
    if (current) version.value = current.pageVersion;
  } finally {
    loading = false;
    editor.inert = false;
    version.disabled = false;
    if (current) updateState(dirty);
  }
}

async function saveTask(asCopy) {
  if (loading || !current) return;
  const draft = structuredClone(current);
  if (asCopy) {
    delete draft.id;
    delete draft.revision;
    if (draft.name.trim()) draft.name = draft.name.slice(0, 55) + '（副本）';
  }
  loading = true;
  run.disabled = save.disabled = copy.disabled = version.disabled = editor.inert = true;
  try {
    const stored = await api('/tasks', draft);
    library.tasks = [stored, ...library.tasks.filter((task) => task.id !== stored.id)];
    selectTask(stored);
    notify('已保存“' + stored.name + '”。此次保存没有执行网页操作。');
  } catch (error) {
    notify(error.message, true);
  } finally {
    loading = false;
    copy.disabled = version.disabled = editor.inert = false;
    updateState(dirty);
  }
}

version.addEventListener('change', () => {
  if (canLeave()) loadLibrary(version.value);
  else version.value = current.pageVersion;
});
nameField.addEventListener('input', () => { current.name = nameField.value; changed(); });
page.addEventListener('change', () => { current.page = page.value; changed(); });
byId('add').addEventListener('click', () => {
  const last = current.steps.at(-1);
  const index = current.steps.length - Number(last.kind === 'expect');
  current.steps.splice(index, 0, { kind: last.kind === 'expect' ? 'find' : 'expect', target: '' });
  renderSteps();
  changed();
  steps.children[index].querySelector('.target').focus();
});
save.addEventListener('click', () => saveTask(false));
copy.addEventListener('click', () => saveTask(true));
run.addEventListener('click', async () => {
  if (loading || dirty || !current?.id) return;
  loading = true;
  run.disabled = save.disabled = copy.disabled = version.disabled = editor.inert = true;
  notify('正在创建独立评测会话…');
  try {
    const result = await api('/runs/evaluations', { taskId: current.id, revision: current.revision });
    location.assign('/developer/runs/' + result.id);
  } catch (error) {
    loading = false;
    copy.disabled = version.disabled = editor.inert = false;
    updateState(false);
    notify(error.message, true);
  }
});
for (const link of document.querySelectorAll('.mast a, #history')) {
  link.addEventListener('click', (event) => {
    if (loading || !canLeave()) event.preventDefault();
  });
}
const params = new URLSearchParams(location.search);
loadLibrary(params.get('pageVersion') === 'v2' ? 'v2' : 'v1', params);
