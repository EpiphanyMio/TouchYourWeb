const { app, BrowserWindow, nativeImage } = require('electron');
const { mkdtempSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const assert = require('node:assert/strict');

async function until(check, description, timeout = 10000) {
  const end = Date.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await delay(60);
  } while (Date.now() < end);
  throw new Error('等待超时：' + description);
}

function evaluate(contents, fn, ...args) {
  return contents.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
}

async function capture(window, name) {
  if (!process.argv.includes('--evidence')) return;
  await delay(400);
  // Capture only this app's two web surfaces, at their actual positions.
  // The OS window thumbnail can omit WebContentsView when the desktop is covered.
  async function bitmap(contents, width, height) {
    contents.setBackgroundThrottling(false);
    contents.invalidate();
    await delay(250);
    const shot = await contents.capturePage();
    assert.ok(!shot.isEmpty(), '未能截取本次测试窗口');
    return nativeImage.createFromBuffer(shot.toPNG()).resize({ width, height }).toBitmap();
  }
  const [width, height] = window.getContentSize();
  const surface = await bitmap(window.webContents, width, height);
  const view = window.contentView.children.find((v) =>
    v.webContents && v.webContents !== window.webContents && v.getVisible());
  if (view) {
    const box = view.getBounds();
    const layer = await bitmap(view.webContents, box.width, box.height);
    for (let row = 0; row < box.height; row++) {
      const start = row * box.width * 4;
      layer.copy(surface, ((box.y + row) * width + box.x) * 4, start, start + box.width * 4);
    }
  }
  const image = nativeImage.createFromBitmap(surface, { width, height });
  writeFileSync(path.join(__dirname, '../docs/screenshots', name + '.png'), image.toPNG());
}

function runDesktop(check) {
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.setPath('userData', mkdtempSync(path.join(tmpdir(), 'tyw-check-')));
  require('../src/main.cjs');
  setTimeout(() => { console.error('桌面测试总时限已到'); app.exit(1); }, 180000).unref();
  app.whenReady().then(async () => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setContentSize(1240, 805);
    const shell = window.webContents;
    shell.setBackgroundThrottling(false);
    const ui = (fn, ...args) => evaluate(shell, fn, ...args);
    await until(() => ui(() => Boolean(window.desktop && document.getElementById('address'))), '启动助手');
    const site = () => window.contentView.children.find((v) => v.webContents && v.webContents !== shell).webContents;
    const page = (fn, ...args) => evaluate(site(), fn, ...args);
    async function open(url) {
      const response = await ui((url) => window.desktop.open(url), url);
      assert.ok(response.ok, url + ' ' + response.error);
      await until(() => ui(() => document.getElementById('status-text').dataset.status === 'ready'), '打开 ' + url);
    }
    await check({ window, ui, site, page, open, capture: (name) => capture(window, name) });
    console.log('通过：' + process.platform + ' ' + process.arch + ' / Electron ' +
      process.versions.electron + ' / Chromium ' + process.versions.chrome);
  }).then(() => app.exit(0), (error) => { console.error(error); app.exit(1); });
}
module.exports = { runDesktop, until, evaluate, capture };
