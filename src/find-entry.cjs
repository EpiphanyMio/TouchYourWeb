const { randomUUID } = require('node:crypto');

function normalize(value) {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function keywords(question) {
  return normalize(question).replace(/[?。!]+$/u, '').trim()
    .replace(/^(?:请问|请|帮我|我想|我要|找一下|查找|找到|找|看一下|看看|where (?:is|are) |find )+/u, '')
    .replace(/(?:在哪[里儿]?|在哪里可以找到|怎么找|怎么打开|在什么位置|这个入口|的入口)(?:呢|啊)?$/u, '')
    .replace(/^[“「『"]|[”」』"]$/gu, '').trim();
}

// Rank literal matches only. A page with no matching controls is a valid outcome.
function matchEntries(candidates, question) {
  const needle = keywords(question);
  if (!needle || !/[\p{L}\p{N}]/u.test(needle)) return [];
  const found = [];
  for (const candidate of candidates) {
    if (!['link', 'button', 'heading'].includes(candidate.role) || candidate.disabled) continue;
    const name = normalize(candidate.name);
    if (!name.includes(needle)) continue;
    const rank = name === needle ? 0 : name.startsWith(needle) ? 1 : 2;
    found.push({ candidate, rank, reason: rank === 0 ? '文字完全相同' : '包含“' + needle + '”' });
  }
  return found.sort((a, b) => a.rank - b.rank).slice(0, 3)
    .map(({ candidate, reason }) => ({ ...candidate, reason }));
}

function createSearch(reader, db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS searches (' +
    'id TEXT PRIMARY KEY, createdAt TEXT NOT NULL, url TEXT NOT NULL, question TEXT NOT NULL, ' +
    'matchCount INTEGER NOT NULL, status TEXT NOT NULL, selected TEXT, dismissed INTEGER NOT NULL DEFAULT 0)'
  );
  const insert = db.prepare('INSERT INTO searches (id,createdAt,url,question,matchCount,status) VALUES(?,?,?,?,?,?)');
  const update = db.prepare('UPDATE searches SET status=?, selected=?, dismissed=? WHERE id=?');
  const expired = () => ({ ok: false, stale: true, error: '网页或问题已更新，请重新查找。' });
  let active;
  let generation = 0;
  function reset() {
    generation++;
    active = undefined;
  }

  async function find(question) {
    reset();
    if (typeof question !== 'string' || !question.trim() || question.length > 100) {
      return { ok: false, error: '请输入 1 到 100 个字的入口名称或问题。' };
    }
    if (/(?:\d[ -]*){7,}|@|https?:\/\/|密码[是为：:]/iu.test(question)) {
      return { ok: false, error: '为保护隐私，请只写想找的入口，去掉联系方式、网址或密码。' };
    }
    const current = generation;
    const page = await reader.read();
    if (current !== generation) return expired();
    if (!page.ok) return page;
    const { snapshot } = page;
    const matches = matchEntries(snapshot.candidates, question);
    const searchId = randomUUID();
    try {
      insert.run(searchId, new Date().toISOString(), snapshot.url, question.trim(),
        matches.length, matches.length ? 'found' : 'no-match');
      db.exec('DELETE FROM searches WHERE rowid NOT IN (SELECT rowid FROM searches ORDER BY rowid DESC LIMIT 50)');
    } catch {
      return { ok: false, snapshot, error: '本机查找记录保存失败。请检查磁盘空间后再试。' };
    }
    active = { searchId, pageVersion: snapshot.pageVersion, matches, dismissed: new Set() };
    return { ok: true, searchId, snapshot, matches };
  }

  async function respond(ref) {
    const task = active;
    if (!task || task.searchId !== ref?.searchId || task.dismissed.has(ref.id) ||
        !['locate', 'dismiss'].includes(ref.action)) return expired();
    const item = task.matches.find((candidate) => candidate.id === ref.id);
    if (!item || task.busy) return expired();
    task.busy = true;
    try {
      const locating = ref.action === 'locate';
      const result = locating ? await reader.highlight({ pageVersion: task.pageVersion, id: item.id })
        : await reader.clear();
      if (task !== active) return expired();
      if (!result.ok) {
        if (result.stale) reset();
        return result;
      }
      if (!locating) task.dismissed.add(item.id);
      try {
        update.run(locating ? 'located' : 'dismissed', locating ? item.id : null, task.dismissed.size, task.searchId);
      } catch {
        return { ...result, warning: '本次选择未能写入本机记录。' };
      }
      return result;
    } finally {
      task.busy = false;
    }
  }

  function erase() {
    reset();
    try {
      db.exec('DELETE FROM searches');
      return { ok: true };
    } catch {
      return { ok: false, error: '未能清空记录，请稍后重试。' };
    }
  }
  return { find, respond, reset, erase };
}
module.exports = { createSearch, matchEntries };
