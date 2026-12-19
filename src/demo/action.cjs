const { setTimeout: delay } = require('node:timers/promises');

// This function is evaluated in the owned practice page. Keep it self-contained
// so the desktop check and the isolated evaluation browser exercise the same code.
function performAction({ origin, pageVersion, step }) {
  const clean = (text) => (text || '').replace(/\s+/g, ' ').trim();
  const modal = document.querySelector('dialog[open]');
  const nameOf = (node) => clean(node?.getAttribute('aria-label')) ||
    clean(node?.labels?.[0]?.innerText) || clean(node?.innerText);
  function visible(node) {
    return (!modal || modal.contains(node)) && !node.closest('[hidden],[aria-hidden=true],[inert]') &&
      node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().height > 0;
  }
  function allowed(url) {
    return url.origin === origin && url.hostname === '127.0.0.1' && url.protocol === 'http:' &&
      ['/demo/search', '/demo/appointment'].includes(url.pathname) &&
      (url.searchParams.get('version') || 'v1') === pageVersion;
  }
  function result(ok, reason, retry = false) {
    const focus = document.activeElement;
    return { ok, reason, retry, url: location.href,
      focus: focus && focus !== document.body ? nameOf(focus).slice(0, 100) || focus.localName : '页面主体' };
  }
  if (!allowed(new URL(location.href))) return result(false, '当前页面或版本与练习站不符，已停止。');
  const target = clean(step.target);
  if (!target) return result(false, '目标文字为空。');
  if (step.kind === 'expect') {
    const regions = document.querySelectorAll('[role="status"],[role="alert"],output,dialog[open]');
    const found = [...regions].some((node) => visible(node) && clean(node.innerText).includes(target));
    return found ? result(true, '已看到预期文字。') : result(false, '结果区或弹窗没有出现“' + target + '”。', true);
  }
  const inputs = 'input:not([type]),input[type=text],input[type=search],input[type=date],textarea';
  const buttons = 'button,a[href],[role="button"]';
  const selector = { click: buttons, fill: inputs, find: inputs + ',' + buttons }[step.kind];
  if (!selector) return result(false, '不支持这个动作。');
  // Resolve from scratch for every action. Never keep an element from a previous step.
  const matches = [...document.querySelectorAll(selector)].filter((n) => visible(n) && nameOf(n) === target);
  if (!matches.length) return result(false, '没有找到可见的“' + target + '”，请核对名称和页面版本。');
  if (matches.length > 1) return result(false, '找到 ' + matches.length + ' 个同名的“' + target + '”，请先区分目标。');
  const node = matches[0];
  if (node.matches(':disabled,[aria-disabled=true]') || (step.kind === 'fill' && node.readOnly)) {
    return result(false, '“' + target + '”当前不可用。');
  }
  if (step.kind === 'find') return result(true, '找到唯一可用的控件。');
  if (node.matches('a') && (!allowed(new URL(node.href)) || node.target || node.hasAttribute('download'))) {
    return result(false, '仅允许打开当前版本的练习页。');
  }
  node.scrollIntoView({ block: 'center', behavior: 'instant' });
  const box = node.getBoundingClientRect();
  const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  if (!hit || !node.contains(hit)) return result(false, '目标被其他内容遮挡，请先检查网页。');
  node.focus({ preventScroll: true });
  if (step.kind === 'click') {
    node.click();
    return result(true, '已点击控件。');
  }
  if (node.maxLength >= 0 && step.value.length > node.maxLength) return result(false, '填写内容超过输入框长度限制。');
  node.value = step.value;
  node.dispatchEvent(new Event('input', { bubbles: true }));
  node.dispatchEvent(new Event('change', { bubbles: true }));
  const ok = node.value === step.value && node.validity.valid;
  return result(ok, ok ? '填写后已核对输入内容。' : '输入框未接受该内容，请检查格式。');
}

async function runAction(evaluate, context, step, waitMs = 1800) {
  const start = performance.now();
  let result;
  do {
    result = await evaluate(performAction, { ...context, step });
    if (!result.retry || performance.now() - start >= waitMs) break;
    await delay(80);
  } while (true);
  return { kind: step.kind, target: step.target, ok: result.ok, url: result.url,
    focus: result.focus, reason: result.reason, elapsedMs: Math.round(performance.now() - start) };
}

// Do not expose a general executeJavaScript channel to either renderer.
function runInDemoView(view, context, step) {
  return runAction((fn, data) => view.executeJavaScriptInIsolatedWorld(1102,
    [{ code: '(' + fn.toString() + ')(' + JSON.stringify(data) + ')' }]), context, step);
}

module.exports = { runAction, runInDemoView };
