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
    if (state && predicate(state)) return state;
    await delay(50);
  } while (Date.now() < deadline);
  throw new Error(`等待导航状态超时。最后状态为 ${JSON.stringify(state)}`);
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
    const shell = BrowserWindow.getAllWindows()[0].webContents;
    await waitForState(shell, (state) => state.status === 'idle');
    const open = (pathname) => shell.executeJavaScript(`window.desktop.open(${JSON.stringify(base + pathname)})`);

    const slow = open('/slow');
    await waitForState(shell, (state) => state.status === 'loading' && state.url === base + '/slow');
    // Wait for the old document to commit while its response remains open.
    const site = BrowserWindow.getAllWindows()[0].contentView.children
      .find((view) => view.webContents && view.webContents !== shell).webContents;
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
