const form = document.querySelector('form');
const result = document.getElementById('result');
const dialog = document.querySelector('dialog');

if (new URL(location.href).searchParams.get('version') === 'v2') {
  document.querySelector('.tag').textContent = '简明版 · 资料虚构';
  for (const link of document.querySelectorAll('a[href]')) link.search = '?version=v2';
  if (dialog) {
    document.querySelector('label[for="name"]').textContent = '参加人姓名';
    document.querySelector('label[for="date"]').textContent = '参加日期';
    form.querySelector('button').textContent = '检查资料';
    document.getElementById('confirm').textContent = '完成演示';
  } else {
    document.querySelector('label[for="keyword"]').textContent = '想查什么';
    form.querySelector('button').textContent = '开始查询';
  }
}

function showResult(text, success) {
  result.textContent = text;
  result.classList.toggle('warning', !success);
}
function reset() {
  form.reset();
  dialog?.close();
  if (dialog) document.getElementById('summary').textContent = '';
  result.textContent = '';
  form.querySelector('input').focus();
}
document.getElementById('reset').addEventListener('click', reset);
form.addEventListener('input', () => { result.textContent = ''; });

if (form.id === 'search') {
  const keyword = document.getElementById('keyword');
  const topics = [
    [/营业|开放|时间|几点/, '营业时间为工作日 09:00–17:00，周末休息。'],
    [/路线|交通|到站/, '交通路线为乘坐演示专线至青枫站，从东门进入。'],
    [/活动|手工|报名/, '本周活动为手工体验课，可在“活动预约”填写演示资料。'],
  ];
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = keyword.value.trim();
    if (!text) {
      showResult('请先填写要查询的内容。', false);
      keyword.focus();
      return;
    }
    const match = topics.find(([pattern]) => pattern.test(text));
    showResult(match?.[1] || '没有找到相关服务，请试试“营业时间”或“交通路线”。', Boolean(match));
  });
  for (const button of document.querySelectorAll('[data-topic]')) {
    button.addEventListener('click', () => {
      keyword.value = button.dataset.topic;
      form.requestSubmit();
      result.scrollIntoView({ block: 'nearest' });
    });
  }
} else {
  const name = document.getElementById('name');
  const date = document.getElementById('date');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!name.value.trim() || !date.value) {
      showResult(!name.value.trim() ? '请填写虚构的预约姓名。' : '请选择预约日期。', false);
      (!name.value.trim() ? name : date).focus();
      return;
    }
    document.getElementById('summary').textContent = name.value.trim() + '，' + date.value + '，手工体验课。';
    dialog.showModal();
  });
  document.getElementById('change').addEventListener('click', () => {
    dialog.close();
    name.focus();
  });
  document.getElementById('confirm').addEventListener('click', () => {
    dialog.close();
    showResult('演示预约已完成。没有提交任何真实资料。', true);
    result.scrollIntoView({ block: 'nearest' });
  });
}
