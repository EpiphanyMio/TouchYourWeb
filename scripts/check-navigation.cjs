const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const http = require('node:http');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { app, BrowserWindow } = require('electron');

app.setPath('userData', mkdtempSync(path.join(tmpdir(), 'touch-your-web-test-')));
require('../src/main.cjs');

async function waitForState(shell, predicate) {
  const deadline = Date.now() + 10000;
  let state;
  do {
    state = await shell.executeJavaScript('window.desktop?.getState()');
    if (state && await predicate(state)) return state;
    await delay(50);
  } while (Date.now() < deadline);
  throw new Error(`等待导航状态超时。最后状态为 ${JSON.stringify(state)}`);
}

function evaluate(shell, callback, ...args) {
  return shell.executeJavaScript(`(${callback})(...${JSON.stringify(args)})`);
}

function press(shell, keyCode) {
  shell.sendInputEvent({ type: 'keyDown', keyCode });
  if (keyCode === 'Enter') shell.sendInputEvent({ type: 'char', keyCode });
  shell.sendInputEvent({ type: 'keyUp', keyCode });
}

async function checkAssistant(window, site) {
  const shell = window.webContents;
  window.setContentSize(900, 600);
  window.focus();
  shell.focus();
  await evaluate(shell, () => document.getElementById('open').focus());
  press(shell, 'Tab');
  await evaluate(shell, () => new Promise(requestAnimationFrame));
  assert.equal(await evaluate(shell, () => document.activeElement.id), 'go-to-assistant');
  assert.equal(await evaluate(shell, () => document.activeElement.matches(':focus-visible')), true);
  press(shell, 'Enter');
  await evaluate(shell, () => new Promise(requestAnimationFrame));
  assert.equal(await evaluate(shell, () => document.activeElement.id), 'question');

  const result = await evaluate(shell, () => {
    const question = document.getElementById('question');
    const normalSize = parseFloat(getComputedStyle(question).fontSize);
    const toggle = document.getElementById('larger-text');
    toggle.click();
    const enlarged = toggle.getAttribute('aria-pressed') === 'true' &&
      parseFloat(getComputedStyle(question).fontSize) > normalSize;
    document.querySelector('[data-question]').click();
    const preset = question.value;
    document.getElementById('ask').click();
    const message = document.getElementById('question-result').textContent;
    document.querySelectorAll('[data-question]')[1].click();
    const secondPreset = question.value;
    document.getElementById('back-to-address').click();
    const dock = document.querySelector('.assistant').getBoundingClientRect();
    const toolbar = document.querySelector('.toolbar').getBoundingClientRect();
    return {
      enlarged, preset, message, secondPreset, focus: document.activeElement.id,
      dockStart: dock.left, toolbarBottom: toolbar.bottom,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  assert.equal(result.enlarged, true);
  assert.match(result.preset, /看懂当前页/);
  assert.match(result.message, /演示问题已提交/);
  assert.match(result.secondPreset, /找我要办的事/);
  assert.equal(result.focus, 'address');
  assert.equal(result.horizontalOverflow, false);
  const bounds = site.getBounds();
  assert.ok(bounds.x + bounds.width <= result.dockStart);
  assert.ok(bounds.y >= result.toolbarBottom);
  await evaluate(shell, () => document.getElementById('larger-text').click());
  window.setContentSize(1280, 800);
  console.log('通过：900×600 下的键盘焦点、字号切换、两个演示入口、提问反馈和区域布局。');
}

async function checkPublicNavigation(shell) {
  async function open(url, withKeyboard) {
    await evaluate(shell, (url, withKeyboard) => {
      const input = document.getElementById('address');
      input.focus();
      input.value = url;
      input.dispatchEvent(new Event('input'));
      if (!withKeyboard) document.getElementById('open').click();
    }, url, withKeyboard);
    if (withKeyboard) press(shell, 'Enter');
  }

  const example = 'https://example.com/';
  const iana = 'https://www.iana.org/domains/reserved';
  const unavailable = 'https://touchyourweb-week1.invalid/';
  async function expectPage(url, title) {
    const state = await waitForState(shell, (state) =>
      state.url === url && ['ready', 'error'].includes(state.status));
    assert.equal(state.status, 'ready', state.error);
    const rendered = await evaluate(shell, () => ({
      url: document.getElementById('address').value,
      title: document.getElementById('toolbar-page-title').textContent,
    }));
    assert.deepEqual(rendered, { url, title });
    console.log(`通过：${rendered.title} ${rendered.url}`);
  }

  await open('example.com', true);
  await expectPage(example, 'Example Domain');
  await open(iana, false);
  await expectPage(iana, 'IANA-managed Reserved Domains');
  await evaluate(shell, () => document.getElementById('back').click());
  await expectPage(example, 'Example Domain');
  await evaluate(shell, () => document.getElementById('forward').click());
  await expectPage(iana, 'IANA-managed Reserved Domains');
  await evaluate(shell, () => {
    window.reloadObserved = false;
    window.desktop.onState((state) => {
      if (state.status === 'loading') window.reloadObserved = true;
    });
    document.getElementById('reload').click();
  });
  await waitForState(shell, (state) => state.status === 'ready' &&
    shell.executeJavaScript('window.reloadObserved'));
  await expectPage(iana, 'IANA-managed Reserved Domains');
  await open(unavailable, false);
  const failed = await waitForState(shell, (state) => state.status === 'error' && state.retryUrl === unavailable);
  assert.deepEqual(await evaluate(shell, () => ({
    message: document.getElementById('status-text').textContent,
    retryVisible: !document.getElementById('retry').hidden,
  })), { message: failed.error, retryVisible: true });
  await evaluate(shell, () => {
    window.reloadObserved = false;
    document.getElementById('retry').click();
  });
  await waitForState(shell, (state) => state.status === 'error' && state.retryUrl === unavailable &&
    shell.executeJavaScript('window.reloadObserved'));
  console.log(`通过：无效域名显示失败与重试入口（${failed.error}）`);
  await open('file:///tmp/week1.txt', true);
  await waitForState(shell, (state) => state.validationError.includes('只支持 http 或 https'));
  assert.equal(await evaluate(shell, () => document.getElementById('address').getAttribute('aria-invalid')), 'true');
}

async function checkNavigation() {
  let recovered = false;
  const server = http.createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    if (request.url === '/slow') {
      response.write('<title>慢速网页</title>');
      const timer = setTimeout(() => response.end(), 20000);
      response.once('close', () => clearTimeout(timer));
      return;
    }

    if (request.url === '/retry' && !recovered) {
      response.writeHead(503).end('<title>暂不可用</title>');
      return;
    }
    response.end('<title>网页已就绪</title>');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const window = BrowserWindow.getAllWindows()[0];
    const shell = window.webContents;
    await waitForState(shell, (state) => state.status === 'idle');
    const open = (pathname) => shell.executeJavaScript(`window.desktop.open(${JSON.stringify(base + pathname)})`);

    const slow = open('/slow');
    await waitForState(shell, (state) => state.status === 'loading' && state.url === base + '/slow');
    // Wait for the old document to commit while its response remains open.
    const siteView = window.contentView.children.find((view) => view.webContents && view.webContents !== shell);
    const site = siteView.webContents;
    const deadline = Date.now() + 5000;
    while (site.getURL() !== base + '/slow' && Date.now() < deadline) await delay(50);
    assert.equal(site.getURL(), base + '/slow');
    assert.deepEqual(await open('/fast'), { ok: true });
    assert.equal((await slow).ok, false);
    const ready = await waitForState(shell, (state) => state.status === 'ready');
    assert.equal(ready.url, base + '/fast');
    assert.equal(ready.title, '网页已就绪');

    assert.equal((await open('/retry')).ok, false);
    const failed = await waitForState(shell, (state) => state.status === 'error');
    assert.equal(failed.retryUrl, base + '/retry');
    assert.match(failed.error, /HTTP 503/);
    recovered = true;
    await shell.executeJavaScript("document.getElementById('retry').click()");
    await waitForState(shell, (state) => state.status === 'ready' && state.url === base + '/retry');
    console.log('通过：切换未加载完的网页、HTTP 503 错误及按钮重试。');
    await checkAssistant(window, siteView);
    if (process.argv.includes('--public')) await checkPublicNavigation(shell);
    console.log(`环境：${process.platform} ${process.arch}，Electron ${process.versions.electron}，Chromium ${process.versions.chrome}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

app.whenReady().then(checkNavigation).then(
  () => app.exit(0),
  (error) => {
    console.error(error);
    app.exit(1);
  },
);
