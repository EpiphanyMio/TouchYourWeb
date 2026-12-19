const addressForm = document.getElementById('address-form');
const address = document.getElementById('address');
const back = document.getElementById('back');
const forward = document.getElementById('forward');
const reload = document.getElementById('reload');
const retry = document.getElementById('retry');
const toolbarPageTitle = document.getElementById('toolbar-page-title');
const pageTitle = document.getElementById('page-title');
const statusText = document.getElementById('status-text');
const largerText = document.getElementById('larger-text');
const question = document.getElementById('question');
const questionResult = document.getElementById('question-result');
let addressEdited = false;

function render(state) {
  const loading = state.status === 'loading';
  back.disabled = loading || !state.canGoBack;
  forward.disabled = loading || !state.canGoForward;
  reload.disabled = loading || !state.canReload;
  retry.hidden = !state.retryUrl || Boolean(state.validationError);
  if (!addressEdited && !state.validationError) address.value = state.url;
  address.setAttribute('aria-invalid', String(Boolean(state.validationError)));

  const title = state.title || (state.url ? new URL(state.url).host : '尚未打开网站');
  toolbarPageTitle.textContent = title;
  toolbarPageTitle.title = title;
  pageTitle.textContent = title;

  const messages = {
    idle: '等待输入网址',
    loading: '正在打开网页…',
    ready: '网页已打开',
    error: state.error || '网页打开失败',
  };
  const status = state.validationError ? 'error' : state.status;
  const showNotice = state.notice && status === 'ready';
  statusText.textContent = state.validationError || (showNotice ? state.notice : messages[status]);
  statusText.dataset.status = showNotice ? 'notice' : status;
}

address.addEventListener('input', () => { addressEdited = true; });
addressForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  addressEdited = false;
  await window.desktop.open(address.value);
});
back.addEventListener('click', () => { addressEdited = false; window.desktop.back(); });
forward.addEventListener('click', () => { addressEdited = false; window.desktop.forward(); });
reload.addEventListener('click', () => { addressEdited = false; window.desktop.reload(); });
retry.addEventListener('click', () => { addressEdited = false; window.desktop.retry(); });

document.getElementById('go-to-assistant').addEventListener('click', () => question.focus());
document.getElementById('back-to-address').addEventListener('click', () => address.focus());
largerText.addEventListener('click', () => {
  const enlarged = document.documentElement.classList.toggle('large-text');
  largerText.setAttribute('aria-pressed', String(enlarged));
});

question.addEventListener('input', () => {
  question.setCustomValidity('');
  questionResult.textContent = '';
});
for (const action of document.querySelectorAll('[data-question]')) {
  action.addEventListener('click', () => {
    question.value = action.dataset.question;
    question.setCustomValidity('');
    questionResult.textContent = '';
    question.focus();
  });
}
document.getElementById('question-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!question.value.trim()) {
    question.setCustomValidity('请输入想问的问题。');
    question.reportValidity();
    return;
  }
  questionResult.textContent = '演示问题已提交。页面问答接入后，这里会显示回答。';
});

window.desktop.onState(render);
window.desktop.getState().then(render);
