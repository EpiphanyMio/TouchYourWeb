const assert = require('node:assert/strict');
const { app } = require('electron');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { DatabaseSync } = require('node:sqlite');
const { runDesktop, until } = require('./desktop-harness.cjs');

runDesktop(async ({ ui, site, page, open, capture }) => {
  const pause = () => process.argv.includes('--walkthrough') ? delay(2400) : Promise.resolve();
  const ask = async (question) => {
    await ui((value) => {
      const field = document.getElementById('question');
      field.focus();
      field.value = value;
      field.dispatchEvent(new Event('input'));
    }, question);
    await pause();
    await ui(() => document.getElementById('ask').click());
    return until(() => ui(() => {
      const note = document.getElementById('question-result').textContent;
      if (!note || note.startsWith('正在')) return false;
      return { note, names: [...document.querySelectorAll('#matches h3')].map((el) => el.textContent) };
    }), '查找 ' + question);
  };
  const click = async (action) => {
    await ui((action) => document.querySelector('#matches [data-action="' + action + '"]').focus(), action);
    await pause();
    await ui((action) => document.querySelector('#matches [data-action="' + action + '"]').click(), action);
  };
  const isMarked = () => page(() => document.getAnimations().some((a) =>
    a.effect?.getKeyframes().some((key) => key.outline || key.outlineColor)));
  const summaryReady = () => until(() => ui(() => document.querySelector('#summary-list button')?.textContent), '读取页面');
  async function locate(name) {
    const before = site().getURL();
    await click('locate');
    await until(() => ui(() => document.querySelector('#matches .selected h3')?.textContent), '定位 ' + name);
    assert.ok(await isMarked(), '原页出现高亮');
    assert.equal(site().getURL(), before);
    await capture(name);
    await pause();
  }
  const idle = await ask('营业时间');
  assert.match(idle.note, /请先打开网页/);
  await ui(() => window.desktop.openDemo('search'));
  await summaryReady();
  const url = site().getURL();
  await open(url + '?from=demo#top');
  await summaryReady();
  const top = await page(() => scrollY);
  const local = await ask('营业时间在哪里？');
  assert.match(local.names[0], /营业时间/);
  assert.equal(await isMarked(), false);
  assert.equal(await page(() => scrollY), top);
  assert.equal(local.names.length, 1);
  await capture('week-3-before');
  await locate('week-3-located');
  assert.equal(await page(() => document.getElementById('keyword').value), '');
  assert.equal(await page(() => document.getElementById('result').textContent), '');
  await click('dismiss');
  await until(() => ui(() => document.activeElement.id === 'question' && !document.querySelector('#matches article')), '排除并回到提问框');
  assert.equal(await isMarked(), false);
  const many = await ask('预约');
  assert.equal(many.names.length, 2);
  await click('dismiss');
  await until(() => ui(() => document.querySelectorAll('#matches article').length === 1), '排除一个候选');
  await locate('week-3-reselect');
  const none = await ask('不存在的雨伞寄存处');
  assert.equal(none.names.length, 0);
  assert.match(none.note, /没找到/);
  assert.equal(await isMarked(), false);
  await capture('week-3-missing');
  await pause();
  if (process.argv.includes('--walkthrough')) return;

  const db = new DatabaseSync(path.join(app.getPath('userData'), 'touchyourweb.sqlite'), { readOnly: true });
  const rows = db.prepare('SELECT * FROM searches ORDER BY rowid').all();
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.url === url));
  assert.deepEqual(rows.map((r) => r.status), ['dismissed', 'located', 'no-match']);
  assert.equal(rows[1].dismissed, 1);
  await ask('查询服务');
  await page(() => {
    const button = document.querySelector('button[type=submit]');
    button.replaceWith(button.cloneNode(true));
  });
  await click('locate');
  await until(() => ui(() => document.getElementById('question-result').textContent.includes('网页已变化')), '控件更换后拒绝旧编号');
  assert.equal(await isMarked(), false);
  console.log('通过：确认前不滚动、不点击，排除后重选，未命中、同名节点替换与本机记录。');
  if (process.argv.includes('--public')) {
    for (const [target, word, name] of [
      ['https://www.iana.org/domains/reserved', 'Domains', 'iana'],
      ['https://www.python.org/', 'Docs', 'python'],
    ]) {
      await open(target);
      await summaryReady();
      assert.equal(await ui(() => document.querySelectorAll('#matches article').length), 0);
      const found = await ask(word + '在哪里？');
      assert.equal(found.names[0], word);
      assert.ok(found.names.length <= 3);
      assert.equal(await isMarked(), false);
      const area = await ui(() => document.querySelector('#matches p').textContent);
      await locate('week-3-' + name);
      assert.equal((await ask('不存在的雨伞寄存处')).names.length, 0);
      console.log('通过：' + target + ' → ' + word + '，' + area + '，未离开原页，未命中时无候选。');
    }
  }
  await ui(() => {
    const erase = document.getElementById('erase');
    erase.closest('details').open = true;
    erase.click();
  });
  await until(() => ui(() => document.getElementById('erase-result').textContent.includes('已清空')), '清空本机记录');
  assert.equal(db.prepare('SELECT count(*) AS n FROM searches').get().n, 0);
  db.close();
});
