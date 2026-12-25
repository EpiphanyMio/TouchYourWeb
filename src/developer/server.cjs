const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createTasks, RequestError } = require('./tasks.cjs');
const { createRuns } = require('./runs.cjs');
const { createEvaluations } = require('./evaluation.cjs');

const assets = new Map([
  ['/developer/tasks', ['tasks.html', 'text/html']],
  ['/developer/style.css', ['style.css', 'text/css']],
  ['/developer/tasks.js', ['tasks.js', 'text/javascript']],
  ['/developer/runs', ['runs.html', 'text/html']],
  ['/developer/runs.js', ['runs.js', 'text/javascript']],
  ['/developer/runs.css', ['runs.css', 'text/css']],
]);

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new RequestError('请使用 JSON 格式。', 415);
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 16384) throw new RequestError('请求内容太长。', 413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError('无法读取请求内容。');
  }
}

async function startDeveloper(db, getDemo) {
  const tasks = createTasks(db);
  const runs = createRuns(db);
  const evaluations = createEvaluations({ tasks, runs, getDemo });
  const token = randomUUID();
  let origin;
  async function handle(req, res) {
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    // Only the dedicated Electron session supplies the per-process credential.
    if ('http://' + req.headers.host !== origin || req.headers.authorization !== 'Bearer ' + token ||
        (req.headers.origin && req.headers.origin !== origin) ||
        (req.method === 'POST' && req.headers.origin !== origin)) {
      return json(403, { error: '请从网页助手打开开发者工作台。' });
    }
    try {
      const url = new URL(req.url, origin);
      if (url.origin !== origin) throw new RequestError('无效的工作台地址。');
      const route = url.pathname;
      if (req.method === 'GET') {
        const asset = /^\/developer\/runs\/[a-f0-9-]+$/.test(route) ? '/developer/runs' : route;
        if (assets.has(asset)) {
          const [file, type] = assets.get(asset);
          const body = await readFile(path.join(__dirname, file));
          return res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(body);
        }
        if (route === '/tasks') return json(200, tasks.list(url.searchParams.get('pageVersion')));
        if (/^\/tasks\/[a-f0-9-]+$/.test(route)) return json(200, tasks.get(route.split('/')[2]));
        if (route === '/runs') return json(200, runs.list(url.searchParams));
        if (/^\/runs\/[a-f0-9-]+$/.test(route)) return json(200, runs.get(route.split('/')[2]));
        const image = /^\/runs\/([a-f0-9-]+)\/steps\/(\d{1,2})\/screenshot$/.exec(route);
        if (image) {
          const screenshot = runs.screenshot(image[1], Number(image[2]));
          return res.writeHead(200, { 'Content-Type': 'image/png' }).end(screenshot);
        }
      }
      if (req.method === 'POST' && route === '/runs/evaluations') {
        return json(202, evaluations.start(await readBody(req)));
      }
      if (req.method === 'POST' && route === '/tasks') {
        const body = await readBody(req);
        const task = tasks.save(body);
        return json(body.id ? 200 : 201, task);
      }
      return json(404, { error: '没有这个页面或接口。' });
    } catch (error) {
      if (error instanceof RequestError) return json(error.status, { error: error.message });
      return json(500, { error: '工作台无法处理请求。请检查本机存储后重试。' });
    }
  }
  const server = createServer({ requestTimeout: 15000 }, handle);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  origin = 'http://127.0.0.1:' + server.address().port;
  return {
    origin, token,
    async close() {
      server.close();
      server.closeAllConnections();
      await evaluations.close();
    },
  };
}

module.exports = { startDeveloper };
