const addressForm = document.getElementById('address-form');
const address = document.getElementById('address');
const back = document.getElementById('back');
const forward = document.getElementById('forward');
const reload = document.getElementById('reload');
const retry = document.getElementById('retry');
const toolbarPageTitle = document.getElementById('toolbar-page-title');
const pageTitle = document.getElementById('page-title');
const statusText = document.getElementById('status-text');
const assistantContent = document.querySelector('.assistant-content');
const largerText = document.getElementById('larger-text');
const question = document.getElementById('question');
const questionForm = document.getElementById('question-form');
const questionResult = document.getElementById('question-result');
let addressEdited = false;
let lastState;

function focusAddress() {
  address.focus();
  address.select();
}

function reveal(element) {
  element.scrollIntoView({ block: 'nearest' });
}

function render(state) {
  const loading = state.status === 'loading';
  const validationError = !addressEdited && state.validationError;
  const active = document.activeElement;
  back.disabled = loading || !state.canGoBack;
  forward.disabled = loading || !state.canGoForward;
  reload.disabled = loading || !state.canReload;
  retry.hidden = !state.retryUrl || Boolean(validationError) || addressEdited;
  if (!addressEdited && !validationError) address.value = state.url;
  address.setAttribute('aria-invalid', String(Boolean(validationError)));
  address.setAttribute('aria-describedby', validationError ? 'status-text' : 'address-help');
  if (active.disabled || (active === retry && retry.hidden)) address.focus();

  const title = state.title || (state.url ? new URL(state.url).host : '尚未打开网站');
  toolbarPageTitle.textContent = title;
  toolbarPageTitle.title = title;
  if (pageTitle.textContent !== title) pageTitle.textContent = title;
  pageTitle.title = title;
  document.getElementById('site-welcome').hidden = Boolean(state.url);
  document.getElementById('site-failure').hidden = !state.siteUnavailable;
  document.getElementById('recovery-help').hidden = retry.hidden;

  const messages = {
    idle: '等待输入网址',
    loading: '正在打开网页…',
    ready: '网页已打开',
    error: state.error || '网页打开失败',
  };
  const status = validationError ? 'error' : state.status;
  const showNotice = state.notice && status === 'ready';
  const message = validationError || (showNotice ? state.notice : messages[status]);
  if (message !== statusText.textContent) statusText.textContent = message;
  statusText.dataset.status = showNotice ? 'notice' : status;

  if (validationError && addressForm.contains(active)) focusAddress();
  if (!addressEdited && (addressForm.contains(document.activeElement) || active === retry)) {
    assistantContent.scrollTop = 0;
  }
  if (lastState && state.url !== lastState.url) clearResult();
  pageSummary.update(state);
  lastState = state;
}

address.addEventListener('input', () => {
  if (addressEdited) return;
  addressEdited = true;
  // An error for the previous submission no longer describes this draft.
  if (lastState) render(lastState);
});
addressForm.addEventListener('submit', (event) => {
  event.preventDefault();
  addressEdited = false;
  window.desktop.open(address.value);
});
for (const [button, action] of [[back, 'back'], [forward, 'forward'], [reload, 'reload'], [retry, 'retry']]) {
  button.addEventListener('click', () => {
    addressEdited = false;
    window.desktop[action]();
  });
}

function focusQuestion() {
  question.focus();
  reveal(questionForm);
}

document.getElementById('go-to-assistant').addEventListener('click', focusQuestion);
document.getElementById('back-to-address').addEventListener('click', focusAddress);
// Handle local keystrokes synchronously, before the next edit. Only the
// separate website needs the main-process shortcut notification.
document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shift ||
      event.isComposing || event.key.toLowerCase() !== 'l') return;
  event.preventDefault();
  focusAddress();
});
window.desktop.onFocusAddress(focusAddress);
largerText.addEventListener('click', () => {
  const enlarged = document.documentElement.classList.toggle('large-text');
  largerText.setAttribute('aria-pressed', String(enlarged));
  largerText.textContent = enlarged ? '恢复原字号' : '放大界面文字';
  reveal(largerText);
});

function clearResult() {
  question.removeAttribute('aria-invalid');
  questionResult.textContent = '';
}

question.addEventListener('input', clearResult);
for (const action of document.querySelectorAll('[data-question]')) {
  action.addEventListener('click', () => {
    question.value = action.dataset.question;
    clearResult();
    focusQuestion();
  });
}
questionForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!question.value.trim()) {
    question.setAttribute('aria-invalid', 'true');
    questionResult.textContent = '请先输入问题，或选择上面的示例。';
    question.focus();
  } else {
    questionResult.textContent = '演示问题已提交。你可以修改问题，再试一次。';
  }
  reveal(questionResult);
});

for (const button of document.querySelectorAll('[data-demo]')) {
  button.addEventListener('click', async () => {
    addressEdited = false;
    focusAddress();
    document.querySelector('.practice-more').open = false;
    const result = await window.desktop.openDemo(button.dataset.demo);
    const note = document.getElementById('demo-note');
    note.textContent = result.ok ? '' : result.error;
    if (!result.ok) reveal(note);
  });
}

window.desktop.onState(render);
window.desktop.getState().then(render);
