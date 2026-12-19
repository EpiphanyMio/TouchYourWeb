// This function runs in an isolated JavaScript world. DOM references stay
// there. Only the small, explicitly listed fields cross into the application.
function inspectPage(command, key, index) {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const selector = [
    'a[href]', 'button', 'input', 'textarea', 'select', 'h1,h2,h3,h4,h5,h6',
    '[role="heading"]', '[role="link"]', '[role="button"]', '[role="textbox"]',
  ].join(',');
  function describe(node) {
    if (node.matches('input[type="password" i], input[type="hidden" i], input[type="file" i]') ||
        node.closest('[hidden],[inert],[aria-hidden="true"],[contenteditable="true"]') ||
        !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return;
    const css = getComputedStyle(node);
    if (css.clip === 'rect(0px, 0px, 0px, 0px)' || css.clipPath === 'inset(50%)') return;
    const rect = node.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2 || rect.right <= 0 || rect.bottom + scrollY <= 0) return;
    const role = node.matches('a[href],[role="link"]') ? 'link' :
      node.matches('button,[role="button"],input[type=submit],input[type=reset],input[type=button]') ? 'button' :
      node.matches('h1,h2,h3,h4,h5,h6,[role="heading"]') ? 'heading' : 'textbox';
    const labelledBy = (node.getAttribute('aria-labelledby') || '').split(/\s+/)
      .map((id) => document.getElementById(id)?.innerText).join(' ');
    // Do not read typed values, textarea contents or password fields.
    const name = clean(node.getAttribute('aria-label')) || clean(labelledBy) ||
      clean(node.labels?.[0]?.innerText) ||
      (!node.matches('input,textarea,select,[role="textbox"]') && clean(node.innerText)) ||
      clean(node.getAttribute('placeholder')) || clean(node.querySelector('img[alt]')?.alt) ||
      clean(node.getAttribute('title'));
    if (!name) return;
    const location = node.closest('nav,[role="navigation"]') ? '导航区' :
      node.closest('footer,[role="contentinfo"]') ? '页脚' :
      node.closest('header,[role="banner"]') ? '页眉' :
      node.closest('aside,[role="complementary"]') ? '侧栏' :
      node.closest('form') ? '表单区' :
      rect.top + scrollY < document.documentElement.scrollHeight / 3 ? '页面上部' :
      rect.top + scrollY < document.documentElement.scrollHeight * 2 / 3 ? '页面中部' : '页面下部';
    return { node, role, name, location, href: node.getAttribute('href'),
      disabled: node.matches(':disabled,[aria-disabled="true"]') };
  }

  function scan() {
    const items = [];
    for (const node of document.querySelectorAll(selector)) {
      const item = describe(node);
      if (item) items.push(item);
      if (items.length === 250) break;
    }
    return items;
  }

  const saved = globalThis.__touchYourWeb;
  if (command === 'clear') {
    saved?.mark?.cancel();
    return { ok: true };
  }
  const items = scan();
  if (command === 'read') {
    saved?.mark?.cancel();
    globalThis.__touchYourWeb = { key, items, url: location.href };
    return { ok: true, candidates: items.map(({ role, name, location, disabled }, i) =>
      ({ id: key + '-' + i, role, name, location, disabled })) };
  }
  const unchanged = saved?.key === key && saved.url === location.href &&
    saved.items.length === items.length && items.every((item, i) => {
      const before = saved.items[i];
      return before.node === item.node && before.name === item.name && before.role === item.role &&
        before.href === item.href && before.disabled === item.disabled;
    });
  if (!unchanged || !items[index]) return { ok: false, stale: true };
  const item = items[index];
  if (item.disabled) return { ok: false, error: '这个控件暂时不可用。' };
  saved.mark?.cancel();
  item.node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  // No click, focus, form change, or modification of the site's own styles.
  const outline = { outline: '4px solid #1355c1', outlineOffset: '3px',
    boxShadow: '0 0 0 9px #ffe48d, inset 0 0 0 2px #ffdc65' };
  saved.mark = item.node.animate([outline, outline], { duration: 6500 });
  return { ok: true, name: item.name };
}

const stale = () => ({ ok: false, stale: true, error: '网页已变化，请重新读取页面再选择。' });
const noPage = () => ({ ok: false, error: '请先打开网页，等它加载完成后再试。' });

function createReader(site, getState) {
  let serial = 0;
  let snapshot;

  function invalidate() {
    serial++;
    snapshot = undefined;
  }
  function run(command, key, index = -1) {
    // Only locally defined commands, counters and verified numeric indices
    // are sent to this world. Page text and user input are never code.
    const code = '(' + inspectPage.toString() + ')(' + JSON.stringify(command) + ',' + key + ',' + index + ')';
    return site.executeJavaScriptInIsolatedWorld(1101, [{ code }]);
  }
  async function read() {
    const state = getState();
    if (state.status !== 'ready' || site.isDestroyed()) return noPage();
    const pageVersion = ++serial;
    snapshot = undefined;
    try {
      const data = await run('read', pageVersion);
      if (serial !== pageVersion || site.isDestroyed() || site.getURL() !== state.url) return stale();
      const url = new URL(state.url);
      snapshot = { viewId: site.id, pageVersion, url: url.origin + url.pathname,
        title: state.title, candidates: data.candidates };
      return { ok: true, snapshot };
    } catch {
      return { ok: false, error: '暂时无法读取这个网页。请刷新或直接浏览原网页。' };
    }
  }
  async function highlight(ref) {
    if (!snapshot || ref?.pageVersion !== snapshot.pageVersion || getState().status !== 'ready') return stale();
    const index = snapshot.candidates.findIndex((item) => item.id === ref.id);
    if (index < 0) return stale();
    const current = snapshot.pageVersion;
    try {
      const result = await run('highlight', current, index);
      if (current !== serial) return stale();
      if (result.stale) {
        invalidate();
        return stale();
      }
      return result;
    } catch {
      return stale();
    }
  }
  return { read, highlight, invalidate,
    clear: () => run('clear', serial).catch(() => stale()) };
}
module.exports = { createReader };
