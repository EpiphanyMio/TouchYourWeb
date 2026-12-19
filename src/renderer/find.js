const entryFinder = (() => {
  const form = document.getElementById('question-form');
  const question = document.getElementById('question');
  const note = document.getElementById('question-result');
  const list = document.getElementById('matches');
  const erase = document.getElementById('erase');
  const eraseResult = document.getElementById('erase-result');
  const roles = { heading: '标题', button: '按钮', link: '链接' };
  let generation = 0;

  function say(message, type = 'info') {
    note.textContent = message;
    note.dataset.type = type;
  }
  function reset() {
    generation++;
    question.removeAttribute('aria-invalid');
    say('');
    list.hidden = true;
    list.replaceChildren();
    eraseResult.textContent = '';
  }
  function unselect() {
    for (const card of list.children) {
      card.classList.remove('selected');
      const button = card.querySelector('[data-action="locate"]');
      button.textContent = '带我过去';
      button.setAttribute('aria-label', button.dataset.label);
    }
    if (list.children.length) say('请选择要查看的位置。');
  }
  function edit() {
    question.focus();
    question.select();
    note.scrollIntoView({ block: 'nearest' });
  }
  function addCard(item, searchId, request) {
    const card = document.createElement('article');
    const context = document.createElement('p');
    context.textContent = item.location + ' · ' + roles[item.role];
    const name = document.createElement('h3');
    name.textContent = item.name;
    const reason = document.createElement('p');
    reason.textContent = item.reason;
    const actions = document.createElement('div');
    const locate = document.createElement('button');
    locate.type = 'button';
    locate.dataset.action = 'locate';
    locate.className = 'primary';
    locate.textContent = '带我过去';
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.dataset.action = 'dismiss';
    dismiss.textContent = '不是这个';
    actions.append(locate, dismiss);
    card.append(context, name, reason, actions);
    list.append(card);
    for (const button of [locate, dismiss]) {
      button.dataset.label = button.textContent + '，' + item.location + '的' + item.name;
      button.setAttribute('aria-label', button.dataset.label);
      button.addEventListener('click', async () => {
        if (list.getAttribute('aria-busy') === 'true') return;
        list.setAttribute('aria-busy', 'true');
        const result = await window.desktop.respond({ searchId, id: item.id, action: button.dataset.action });
        if (generation !== request) return;
        list.removeAttribute('aria-busy');
        if (!result.ok) {
          reset();
          say(result.error, 'error');
          edit();
          return;
        }
        unselect();
        const warning = result.warning || '';
        if (button === locate) {
          card.classList.add('selected');
          locate.textContent = '再次标出';
          locate.setAttribute('aria-label', '再次标出，' + item.name);
          say('已用蓝黄边框标出位置。请在原网页核对。' + warning, 'success');
          card.scrollIntoView({ block: 'nearest' });
        } else {
          card.remove();
          const next = list.querySelector('button');
          if (next) {
            say('已排除这个位置，可以试试其他选项。' + warning);
            next.focus();
            next.closest('article').scrollIntoView({ block: 'nearest' });
          } else {
            list.hidden = true;
            say('已排除这些位置，请换个词再找。' + warning);
            edit();
          }
        }
      });
    }
  }

  question.addEventListener('input', reset);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    reset();
    const request = generation;
    if (!question.value.trim()) {
      question.setAttribute('aria-invalid', 'true');
      say('请先输入想找的名称或问题。', 'error');
      edit();
      return;
    }
    say('正在当前网页查找…');
    const result = await window.desktop.find(question.value.trim());
    if (request !== generation) return;
    if (result.snapshot) pageSummary.showSearchPage(result.snapshot);
    if (!result.ok || !result.matches.length) {
      say(result.error || '没找到相符的入口。请换个词，或查看下方的页面概要。', 'error');
      edit();
      return;
    }
    say('找到 ' + result.matches.length + ' 个位置。选“带我过去”只会标出位置。');
    list.hidden = false;
    list.removeAttribute('aria-busy');
    for (const item of result.matches) addCard(item, result.searchId, request);
    note.focus({ preventScroll: true });
    note.scrollIntoView({ block: 'start' });
  });

  erase.addEventListener('click', async () => {
    const result = await window.desktop.eraseSearches();
    reset();
    if (result.ok) question.value = '';
    eraseResult.textContent = result.ok ? '本机查找记录已清空。' : result.error;
    eraseResult.scrollIntoView({ block: 'nearest' });
  });
  return { reset, unselect };
})();
