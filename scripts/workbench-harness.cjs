const { BrowserWindow } = require('electron');
const { until, evaluate, capture } = require('./desktop-harness.cjs');

async function workbench(ui) {
  await ui(() => document.getElementById('developer').click());
  const window = await until(() => BrowserWindow.getAllWindows().find((w) =>
    w.webContents.getURL().includes('/developer/tasks')), '打开工作台');
  const view = window.webContents;
  if (process.platform === 'win32') window.setMinimizable(false);
  view.setBackgroundThrottling(false);
  window.setContentSize(1280, 824);
  const dev = (fn, ...args) => evaluate(view, fn, ...args);
  const ready = () => until(() => dev(() => document.querySelector('#steps .target')?.value), '载入步骤');
  await ready();
  const change = (selector, value) => dev((selector, value) => {
    const element = document.querySelector(selector);
    element.focus();
    element.value = value;
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  }, selector, value);
  const click = (selector) => dev((selector) => {
    const button = document.querySelector(selector);
    if (button.disabled || !button.checkVisibility()) throw new Error('按钮不可用 ' + selector);
    button.click();
  }, selector);
  const text = (selector) => dev((selector) => document.querySelector(selector)?.textContent, selector);
  const save = async () => {
    await click('#save');
    await until(() => dev(() => document.getElementById('message').textContent.includes('已保存') &&
      !document.getElementById('version').disabled), '保存任务');
    return dev(() => new URL(location.href).searchParams.get('task'));
  };
  const reload = async () => {
    const loaded = new Promise((resolve) => view.once('did-finish-load', resolve));
    view.reload();
    await loaded;
  };
  return { window, dev, change, click, text, save, reload, ready, capture: (name) => capture(window, name) };
}

module.exports = { workbench };
