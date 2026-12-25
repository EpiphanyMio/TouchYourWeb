const { runAction } = require('../demo/action.cjs');
const { RequestError, validateTask } = require('./tasks.cjs');

const elapsed = (start) => Math.round(performance.now() - start);
const failed = (message) => new RequestError(message, 503);

async function launchBrowser() {
  const { chromium } = require('playwright-core');
  const options = process.platform === 'win32' ? ['msedge', 'chrome', undefined] : ['chrome', undefined, 'msedge'];
  for (const channel of options) {
    try {
      const browser = await chromium.launch({ channel, headless: true, timeout: 6000 });
      return { browser, engine: (channel || 'chromium') + ' ' + browser.version() };
    } catch {
      // A development machine may have only one of these browsers installed.
    }
  }
  throw failed('无法启动独立评测浏览器。请检查本机 Edge、Chrome 或 Playwright Chromium。');
}

async function runEvaluation({ id, task, runs, getDemo, signal, launch, maxMs }) {
  let browser;
  let page;
  let url = '';
  let timer;
  let expired = false;
  let ordinal = 1;
  let current = { kind: 'open', target: task.page === 'search' ? '服务查询' : '活动预约' };
  let started = performance.now();
  let error = '';
  let closing;
  const stop = () => {
    if (browser) closing ??= browser.close().catch(() => {});
    return closing;
  };
  signal.addEventListener('abort', stop, { once: true });

  async function record(item) {
    let screenshot;
    if (!item.ok && page && !page.isClosed() && page.url().startsWith('http://127.0.0.1:')) {
      screenshot = await page.screenshot({ fullPage: true, type: 'png', animations: 'disabled', timeout: 2200 })
        .catch(() => undefined);
    }
    runs.record(id, ordinal++, item, screenshot);
  }

  try {
    timer = setTimeout(() => { expired = true; stop(); }, maxMs);
    const { origin } = await getDemo();
    if (signal.aborted || expired) throw failed('评测已终止。');
    const { page: route, pageVersion } = validateTask(task);
    url = origin + '/demo/' + route + '?version=' + pageVersion;
    const session = await launch();
    browser = session.browser;
    if (expired || signal.aborted) throw failed('评测已终止。');
    const context = await browser.newContext({
      viewport: { width: 1120, height: 800 }, locale: 'zh-CN', serviceWorkers: 'block', acceptDownloads: false,
    });
    await context.route('**/*', (route) => {
      const request = route.request();
      const target = new URL(request.url());
      const allowed = request.method() === 'GET' && target.origin === origin &&
        ['/demo/search', '/demo/appointment', '/demo/site.css', '/demo/site.js'].includes(target.pathname);
      return allowed ? route.continue() : route.abort();
    });
    page = await context.newPage();
    const response = await page.goto(url, { waitUntil: 'load', timeout: 6500 });
    if (!response?.ok() || page.url() !== url) throw failed('练习页面没有成功加载。');
    // Only check whether this new session is empty. Never copy any user cookies.
    const isolated = !(await context.cookies()).length &&
      await page.evaluate(() => localStorage.length === 0 && sessionStorage.length === 0);
    runs.environment(id, session.engine, isolated);
    if (!isolated) throw failed('评测环境已有会话数据，已停止。');
    await record({ ...current, ok: true, url, reason: '在独立的空白会话打开练习网页。',
      focus: '页面主体', elapsedMs: elapsed(started) });

    for (const step of task.steps) {
      current = { kind: step.kind, target: step.target };
      started = performance.now();
      if (signal.aborted || expired || page.isClosed()) throw failed('评测会话已关闭。');
      const item = await runAction((fn, data) => page.evaluate(fn, data), { origin, pageVersion }, step);
      await record(item);
      if (!item.ok) break;
    }
  } catch (cause) {
    error = expired ? '超出评测时限，已停止并关闭会话。' :
      signal.aborted ? '应用正在关闭，评测已中断。' :
      cause instanceof RequestError ? cause.message :
      cause.name === 'TimeoutError' ? '网页响应超时，评测已停止。' : '无法继续评测，请检查练习站和浏览器。';
    await record({ ...current, ok: false, url: page?.url().startsWith('http') ? page.url() : url,
      focus: '未取得', elapsedMs: elapsed(started), reason: error });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    await stop();
    runs.complete(id, error);
  }
}

function createEvaluations({ tasks, runs, getDemo, launch = launchBrowser, maxMs = 30000 }) {
  let active;
  let closing = false;
  runs.recover();
  function start(input) {
    if (closing || active) throw new RequestError('已有评测在运行，请稍后再试。', 409);
    const task = tasks.get(input?.taskId);
    if (task.revision !== input?.revision) throw new RequestError('任务已有新修订，请重新打开后再评测。', 409);
    validateTask(task);
    const id = runs.start(task);
    const controller = new AbortController();
    const done = runEvaluation({ id, task, runs, getDemo, signal: controller.signal, launch, maxMs })
      .catch(() => {
        try {
          runs.complete(id, '记录评测结果时发生错误，请检查本机存储。');
        } catch {
          console.error('本机存储不可用，无法更新评测结果。');
        }
      })
      .finally(() => { active = undefined; });
    active = { controller, done };
    return { id, status: 'running', source: 'evaluation' };
  }
  async function close() {
    closing = true;
    active?.controller.abort();
    await active?.done;
  }
  return { start, close };
}

module.exports = { createEvaluations };
