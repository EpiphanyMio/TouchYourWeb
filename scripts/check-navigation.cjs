const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const http = require('node:http');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { app, BrowserWindow } = require('electron');

app.setPath('userData', mkdtempSync(path.join(tmpdir(), 'touch-your-web-test-')));
require('../src/main.cjs');

async function waitForState(shell, predicate, timeout = 10000) {
  const deadline = Date.now() + timeout;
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

function press(shell, keyCode, modifiers = []) {
  shell.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
  if (keyCode === 'Enter') shell.sendInputEvent({ type: 'char', keyCode });
  shell.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
}

async function checkKeyboardJourney(shell, site, base, restoreConnection) {
  const frame = () => evaluate(shell, () => new Promise(requestAnimationFrame));
  async function expectFocus(id) {
    await frame();
    assert.ok(shell.isFocused(), '应用界面应持有焦点：' + id);
    assert.equal(await evaluate(shell, () => document.activeElement.id), id);
    assert.equal(await evaluate(shell, () => document.activeElement.matches(':focus-visible')), true);
  }
  async function expectVisible(selector) {
    const visible = await evaluate(shell, (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      const clip = document.querySelector('.assistant-content').getBoundingClientRect();
      return rect.height > 0 && rect.top >= clip.top && rect.bottom <= clip.bottom;
    }, selector);
    assert.ok(visible, selector + ' 应在助手可见区域内');
  }

  // Start in the separate site, then use the same keystrokes as a user.
  const shortcut = [process.platform === 'darwin' ? 'meta' : 'control'];
  const addressSelected = () => shell.isFocused() && evaluate(shell, () =>
    document.activeElement.id === 'address' && document.activeElement.selectionStart === 0 &&
    document.activeElement.selectionEnd === document.activeElement.value.length);
  site.webContents.focus();
  await frame();
  assert.ok(site.webContents.isFocused());
  press(site.webContents, 'L', shortcut);
  await waitForState(shell, addressSelected);

  await shell.insertText('file:///tmp/week1.txt');
  press(shell, 'Enter');
  await waitForState(shell, (s) => s.validationError.includes('只支持 http 或 https'));
  await expectFocus('address');
  await expectVisible('#status-text');
  await shell.insertText(base + '/redirect');
  assert.deepEqual(await evaluate(shell, () => {
    const input = document.getElementById('address');
    return [input.value, input.getAttribute('aria-invalid')];
  }), [base + '/redirect', 'false']);
  press(shell, 'Enter');
  await waitForState(shell, (s) => s.status === 'ready' && s.url === base + '/final');
  assert.deepEqual(await evaluate(shell, () => [
    document.getElementById('address').value,
    document.getElementById('toolbar-page-title').textContent,
    document.getElementById('page-title').textContent,
    document.getElementById('reload').disabled,
  ]), [base + '/final', '跳转后的网页', '跳转后的网页', false]);

  press(shell, 'Tab');
  await expectFocus('open');
  press(shell, 'Tab');
  await expectFocus('go-to-assistant');
  press(shell, 'Enter');
  await expectFocus('question');
  await expectVisible('#ask');
  await shell.insertText('   ');
  press(shell, 'Tab');
  await expectFocus('ask');
  press(shell, 'Enter');
  await expectFocus('question');
  await expectVisible('#question-result');
  assert.equal(await evaluate(shell, () => document.getElementById('question').getAttribute('aria-invalid')), 'true');
  await shell.insertText('服务入口在哪里？');
  press(shell, 'Tab');
  await expectFocus('ask');
  press(shell, 'Enter');
  await waitForState(shell, () => evaluate(shell, () =>
    document.getElementById('question-result').textContent.includes('没找到')));
  await expectVisible('#question-result');
  await expectFocus('question');
  press(shell, 'L', shortcut);
  await expectFocus('address');
  assert.ok(await addressSelected(), '从助手返回时应选中整个网址');
  await shell.insertText(base + '/disconnect');
  press(shell, 'Enter');
  await waitForState(shell, (s) => s.status === 'error' && s.siteUnavailable);
  await expectFocus('address');
  assert.equal(site.getVisible(), false);
  assert.equal(await evaluate(shell, () => document.getElementById('site-failure').hidden), false);
  await expectVisible('#retry');
  press(shell, 'L', shortcut);
  await waitForState(shell, addressSelected);
  restoreConnection();
  await evaluate(shell, () => document.getElementById('retry').click());
  await waitForState(shell, (s) => s.status === 'ready' && s.url === base + '/disconnect');
  assert.equal(site.getVisible(), true);
  assert.equal(await evaluate(shell, () => document.getElementById('site-failure').hidden), true);
  console.log('通过：连接中断后显示恢复指引，重试成功后恢复网页视图。');
  console.log('通过：从内置网页按快捷键返回、改正错误网址、重定向、键盘提问、空白校验与反馈可见性。');
}

async function checkAssistant(window, site, base, restoreConnection) {
  const shell = window.webContents;
  window.setContentSize(900, 600);
  window.focus();
  shell.focus();
  const normalSize = await evaluate(shell, () => {
    const size = parseFloat(getComputedStyle(document.getElementById('question')).fontSize);
    document.getElementById('larger-text').click();
    return size;
  });
  await checkKeyboardJourney(shell, site, base, restoreConnection);
  const result = await evaluate(shell, () => {
    const question = document.getElementById('question');
    const toggle = document.getElementById('larger-text');
    const enlarged = toggle.getAttribute('aria-pressed') === 'true';
    const fontSize = parseFloat(getComputedStyle(question).fontSize);
    document.querySelector('[data-question]').closest('details').open = true;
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
      enlarged, fontSize, preset, message, secondPreset, focus: document.activeElement.id,
      dockStart: dock.left, toolbarBottom: toolbar.bottom,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  assert.equal(result.enlarged, true);
  assert.ok(result.fontSize > normalSize);
  assert.match(result.preset, /营业时间/);
  assert.match(result.message, /正在当前网页查找/);
  assert.match(result.secondPreset, /预约/);
  assert.equal(result.focus, 'address');
  assert.equal(result.horizontalOverflow, false);
  const bounds = site.getBounds();
  assert.ok(bounds.x + bounds.width <= result.dockStart);
  assert.ok(bounds.y >= result.toolbarBottom);
  await evaluate(shell, () => document.getElementById('larger-text').click());
  assert.equal(await evaluate(shell, () =>
    parseFloat(getComputedStyle(document.getElementById('question')).fontSize)), normalSize);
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
      state.url === url && ['ready', 'error'].includes(state.status), 30000);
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
  const failed = await waitForState(shell, (state) =>
    state.status === 'error' && state.retryUrl === unavailable, 30000);
  assert.deepEqual(await evaluate(shell, () => ({
    message: document.getElementById('status-text').textContent,
    retryVisible: !document.getElementById('retry').hidden,
  })), { message: failed.error, retryVisible: true });
  await evaluate(shell, () => {
    window.reloadObserved = false;
    document.getElementById('retry').click();
  });
  await waitForState(shell, (state) => state.status === 'error' && state.retryUrl === unavailable &&
    shell.executeJavaScript('window.reloadObserved'), 30000);
  console.log(`通过：无效域名显示失败与重试入口（${failed.error}）`);
  await open('file:///tmp/week1.txt', true);
  await waitForState(shell, (state) => state.validationError.includes('只支持 http 或 https'));
  assert.equal(await evaluate(shell, () => document.getElementById('address').getAttribute('aria-invalid')), 'true');
}

async function checkNavigation() {
  let recovered = false;
  let disconnected = true;
  const server = http.createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    if (request.url === '/disconnect' && disconnected) {
      request.socket.destroy();
      return;
    }
    if (request.url === '/slow') {
      response.write('<title>慢速网页</title>');
      const timer = setTimeout(() => response.end(), 20000);
      response.once('close', () => clearTimeout(timer));
      return;
    }

    if (request.url === '/redirect') {
      response.writeHead(302, { Location: '/final' }).end();
      return;
    }
    if (request.url === '/final') {
      response.end('<title>跳转后的网页</title>');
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
    // Keep requestAnimationFrame available on a covered test desktop.
    shell.setBackgroundThrottling(false);
    await waitForState(shell, (state) => state.status === 'idle');
    const disabledButtons = () => evaluate(shell, () =>
      ['back', 'forward', 'reload'].map((id) => document.getElementById(id).disabled));
    assert.deepEqual(await disabledButtons(), [true, true, true]);
    const open = (pathname) => shell.executeJavaScript(`window.desktop.open(${JSON.stringify(base + pathname)})`);

    const slow = open('/slow');
    await waitForState(shell, (state) => state.status === 'loading' && state.url === base + '/slow');
    assert.deepEqual(await disabledButtons(), [true, true, true]);
    assert.match(await evaluate(shell, () => document.getElementById('status-text').textContent), /正在打开网页/);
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
    assert.equal(siteView.getVisible(), true);
    recovered = true;
    await shell.executeJavaScript("document.getElementById('retry').click()");
    await waitForState(shell, (state) => state.status === 'ready' && state.url === base + '/retry');
    console.log('通过：切换未加载完的网页、HTTP 503 错误及按钮重试。');
    await checkAssistant(window, siteView, base, () => { disconnected = false; });
    if (process.argv.includes('--public')) await checkPublicNavigation(shell);
    console.log(`环境：${process.platform} ${process.arch}，Electron ${process.versions.electron}，Chromium ${process.versions.chrome}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

setTimeout(() => {
  console.error('导航回归测试超时。');
  app.exit(1);
}, process.argv.includes('--public') ? 180000 : 45000).unref();

app.whenReady().then(checkNavigation).then(
  () => app.exit(0),
  (error) => {
    console.error(error);
    app.exit(1);
  },
);
