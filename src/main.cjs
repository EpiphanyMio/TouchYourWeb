const path = require('node:path');
const { app, BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const { normalizeHttpUrl, isHttpUrl } = require('./navigation.cjs');
const { createReader } = require('./page-reader.cjs');
const { startDemo } = require('./demo/server.cjs');
const { DatabaseSync } = require('node:sqlite');
const { createSearch } = require('./find-entry.cjs');
const { createWorkbench } = require('./developer/window.cjs');

const layout = { margin: 16, toolbar: 100, sidebar: 360, gap: 16 };
let window;
let siteView;
let siteAttached = false;
let openRequest;
let state;
let reader;
let database;
let developer;
let search;
let demoServer;
let pageKey = 0;

function getDemo() {
  if (!demoServer) {
    demoServer = startDemo().catch((error) => {
      demoServer = undefined;
      throw error;
    });
  }
  return demoServer;
}

function publishState(change = {}) {
  state = { ...state, ...change };
  if (siteView && !siteView.webContents.isDestroyed()) {
    const site = siteView.webContents;
    state.canGoBack = site.navigationHistory.canGoBack();
    state.canGoForward = site.navigationHistory.canGoForward();
    state.canReload = isHttpUrl(site.getURL());
  }
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) {
    window.webContents.send('navigation:state', state);
  }
  return state;
}

function resizeSiteView() {
  if (!window || !siteView || !siteAttached) return;
  const [width, height] = window.getContentSize();
  const x = layout.margin;
  const y = layout.toolbar + layout.margin;
  siteView.setBounds({
    x,
    y,
    width: Math.max(1, width - layout.sidebar - layout.gap - layout.margin * 2),
    height: Math.max(1, height - y - layout.margin),
  });
}

function attachSiteView() {
  if (siteAttached) return;
  window.contentView.addChildView(siteView);
  siteAttached = true;
  resizeSiteView();
}

function assertInternalSender(event) {
  if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
    throw new Error('不允许从外部网页调用应用导航。');
  }
}

// Let the user get back to the toolbar even after tabbing into a website.
function handleAddressShortcut(event, input) {
  const modifier = process.platform === 'darwin' ? input.meta : input.control;
  if (!modifier || input.alt || input.shift || input.isComposing ||
      input.type !== 'keyDown' || input.key.toLowerCase() !== 'l') return;
  event.preventDefault();
  window.webContents.focus();
  window.webContents.send('navigation:focus-address');
}

async function navigate(input) {
  let url;
  try {
    url = normalizeHttpUrl(input);
  } catch (error) {
    publishState({ validationError: error.message });
    return { ok: false, error: error.message };
  }

  attachSiteView();
  finishOpen({ ok: false, error: '已改为打开另一个网页。' });
  return new Promise((resolve) => {
    const request = { url, resolve, started: false, fromToolbar: window.webContents.isFocused() };
    openRequest = request;
    siteView.webContents.loadURL(url).catch((error) => {
      // Chromium may report an older provisional load through this promise.
      // Once navigation has started, the main-frame events own its result.
      if (openRequest === request && !request.started) {
        failNavigation(url, describeLoadFailure(error.code || 'ERR_FAILED'));
      }
    });
  });
}

function finishOpen(result) {
  const request = openRequest;
  openRequest = undefined;
  request?.resolve(result);
}

function describeLoadFailure(code) {
  const reasons = {
    ERR_NAME_NOT_RESOLVED: '找不到该网站的服务器，请检查网址或网络连接。',
    ERR_INTERNET_DISCONNECTED: '当前没有网络连接，请连接网络后重试。',
    ERR_CONNECTION_REFUSED: '网站拒绝连接，请确认网站服务是否可用。',
    ERR_CONNECTION_RESET: '网站连接中断，请稍后重试。',
    ERR_CONNECTION_CLOSED: '网站提前关闭了连接，请稍后重试。',
    ERR_CONNECTION_TIMED_OUT: '连接网站超时，请稍后重试。',
    ERR_TIMED_OUT: '打开网页超时，请稍后重试。',
    ERR_ABORTED: '网页加载已中断，可以重试。',
  };
  const reason = reasons[code] || (code.startsWith('ERR_CERT_')
    ? '无法验证网站证书，请核对网址。'
    : '网页加载失败，请检查网络或稍后重试。');
  return `${reason}（${code}）`;
}

function failNavigation(url, error, { hasResponse = false } = {}) {
  // Keep an HTTP error page readable. For a network failure, reveal the
  // local recovery instructions instead of a blank Chromium view.
  if (!hasResponse) {
    siteView.setVisible(false);
    if (window.isFocused()) window.webContents.focus();
  }
  publishState({ status: 'error', url, title: '', error, retryUrl: isHttpUrl(url) ? url : '', siteUnavailable: !hasResponse });
  finishOpen({ ok: false, error });
}

function observeNavigation(site) {
  // A committed document may continue loading. Only mark it ready once its main frame finishes.
  let committed = false;
  site.on('did-start-navigation', ({ url, isMainFrame, isSameDocument }) => {
    if (!isMainFrame || isSameDocument || !isHttpUrl(url)) return;
    search?.reset();
    reader.invalidate();
    if (openRequest?.url === url) openRequest.started = true;
    else if (openRequest?.started) finishOpen({ ok: false, error: '网页已转到另一个地址。' });
    committed = false;
    siteView.setVisible(true);
    publishState({ status: 'loading', url, title: '', error: '', retryUrl: '', validationError: '', notice: '', siteUnavailable: false });
  });
  site.on('will-navigate', (event) => {
    if (isHttpUrl(event.url)) return;
    event.preventDefault();
    publishState({ notice: '已阻止非 HTTP(S) 地址。' });
  });
  site.on('will-redirect', (event) => {
    if (isHttpUrl(event.url)) return;
    event.preventDefault();
    if (event.isMainFrame) failNavigation(state.url, '已阻止跳转到非 HTTP(S) 地址。');
  });
  site.on('did-redirect-navigation', ({ url, isMainFrame }) => {
    if (isMainFrame && state.status === 'loading') publishState({ url });
  });
  site.on('did-navigate', (_event, url, responseCode) => {
    if (!isHttpUrl(url) || state.status !== 'loading') return;
    // Chromium may focus a new renderer after a redirect. Preserve the tab
    // sequence for toolbar opens, but leave in-page link navigation alone.
    if (openRequest?.fromToolbar && window.isFocused() && site.isFocused()) {
      window.webContents.focus();
    }
    if (responseCode >= 400) {
      failNavigation(url, `网站返回错误（HTTP ${responseCode}），请检查地址或稍后重试。`, { hasResponse: true });
      return;
    }
    committed = true;
    publishState({ url });
  });
  site.on('did-finish-load', () => {
    if (committed && state.status === 'loading') {
      publishState({ status: 'ready', url: site.getURL(), title: site.getTitle(), pageKey: ++pageKey });
      finishOpen({ ok: true });
    }
  });
  site.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (!isMainFrame || !isHttpUrl(url)) return;
    if (state.status === 'ready' || (state.status === 'loading' && committed)) {
      search?.reset();
      reader.invalidate();
      publishState({ url, title: site.getTitle(), validationError: '', notice: '', pageKey: ++pageKey });
      if (state.status === 'ready' && openRequest?.url === url) finishOpen({ ok: true });
    }
  });
  site.on('page-title-updated', (_event, title) => {
    if (state.status === 'ready') publishState({ title });
  });
  site.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && state.status === 'loading' && url === state.url) {
      failNavigation(url, describeLoadFailure(description));
    }
  });
  site.on('did-stop-loading', () => {
    if (state.status === 'loading' && !site.isLoadingMainFrame()) {
      failNavigation(state.url, describeLoadFailure('ERR_ABORTED'));
    }
  });
  site.on('render-process-gone', () => {
    if (state.url) failNavigation(state.url, '网页进程已停止，请重试。');
  });
}

function createWindow() {
  state = {
    status: 'idle',
    siteUnavailable: false,
    url: '',
    title: '',
    canGoBack: false,
    canGoForward: false,
    canReload: false,
    error: '',
    retryUrl: '',
    validationError: '',
    notice: '',
  };
  window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'TouchYourWeb 网页助手',
    backgroundColor: '#f5f2ed',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  siteView = new WebContentsView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  siteView.setBackgroundColor('#ffffff');
  reader = createReader(siteView.webContents, () => state);
  try {
    database ??= new DatabaseSync(path.join(app.getPath('userData'), 'touchyourweb.sqlite'));
    search = createSearch(reader, database);
  } catch {
    // Keep manual navigation and the page summary usable on a read-only disk.
    search = undefined;
  }
  siteView.webContents.setWindowOpenHandler(() => {
    publishState({ notice: '此网站尝试打开新窗口；当前原型未开放该操作。' });
    return { action: 'deny' };
  });
  observeNavigation(siteView.webContents);
  siteView.webContents.on('before-input-event', handleAddressShortcut);

  window.on('resize', resizeSiteView);
  window.on('closed', () => {
    search?.reset();
    reader.invalidate();
    if (siteView && !siteView.webContents.isDestroyed()) siteView.webContents.close();
    siteView = null;
    window = null;
    siteAttached = false;
    finishOpen({ ok: false, error: '窗口已关闭。' });
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const startupUrl = process.argv.find((argument) => argument.startsWith('--open-url='));
  window.loadFile(path.join(__dirname, 'renderer', 'index.html')).then(() => {
    if (startupUrl) navigate(startupUrl.slice('--open-url='.length));
  });
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.defaultSession.on('will-download', (event, _item, source) => {
    event.preventDefault();
    if (siteView && source === siteView.webContents) publishState({ notice: '当前版本不支持下载文件。' });
  });

  ipcMain.handle('page:read', (event) => {
    assertInternalSender(event);
    search?.reset();
    return reader.read();
  });
  for (const method of ['find', 'respond', 'erase']) {
    ipcMain.handle('search:' + method, (event, data) => {
      assertInternalSender(event);
      if (!search) return { ok: false, error: '无法使用本机记录，请检查存储权限。仍可查看页面概要。' };
      return search[method](data);
    });
  }
  ipcMain.handle('page:highlight', (event, ref) => {
    assertInternalSender(event);
    return reader.highlight(ref);
  });
  ipcMain.handle('demo:open', async (event, page) => {
    assertInternalSender(event);
    if (!['search', 'appointment'].includes(page)) return { ok: false, error: '没有这个练习页面。' };
    try {
      const demo = await getDemo();
      return navigate(demo.origin + '/demo/' + page);
    } catch {
      return { ok: false, error: '练习站暂时无法启动，请重新打开应用。' };
    }
  });
  ipcMain.handle('developer:open', async (event) => {
    assertInternalSender(event);
    try {
      developer ??= createWorkbench(database, getDemo).catch((error) => {
        developer = undefined;
        throw error;
      });
      await (await developer).open(window);
      return { ok: true };
    } catch {
      return { ok: false, error: '暂时无法打开工作台，请检查本机存储和网络权限。' };
    }
  });

  ipcMain.handle('navigation:get-state', (event) => {
    assertInternalSender(event);
    return state;
  });
  ipcMain.handle('navigation:open', (event, input) => {
    assertInternalSender(event);
    return navigate(input);
  });
  ipcMain.handle('navigation:retry', (event) => {
    assertInternalSender(event);
    if (!state.retryUrl) return { ok: false, error: '没有可以重试的网页。' };
    return navigate(state.retryUrl);
  });
  ipcMain.handle('navigation:back', (event) => {
    assertInternalSender(event);
    if (siteAttached && siteView.webContents.navigationHistory.canGoBack()) {
      siteView.webContents.navigationHistory.goBack();
    }
    return publishState();
  });
  ipcMain.handle('navigation:forward', (event) => {
    assertInternalSender(event);
    if (siteAttached && siteView.webContents.navigationHistory.canGoForward()) {
      siteView.webContents.navigationHistory.goForward();
    }
    return publishState();
  });
  ipcMain.handle('navigation:reload', (event) => {
    assertInternalSender(event);
    if (siteAttached && state.canReload) siteView.webContents.reload();
    return publishState();
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

let shuttingDown = false;
app.on('before-quit', async (event) => {
  if (shuttingDown) return;
  event.preventDefault();
  shuttingDown = true;
  search?.reset();
  await developer?.then((service) => service.close()).catch(() => {});
  await demoServer?.then((demo) => demo.close()).catch(() => {});
  if (database?.isOpen) database.close();
  app.quit();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
