const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');

const assets = new Map([
  ['/demo/search', 'search.html'], ['/demo/appointment', 'appointment.html'],
  ['/demo/site.css', 'site.css'], ['/demo/site.js', 'site.js'],
]);

async function startDemo() {
  const server = http.createServer((req, res) => {
    const host = '127.0.0.1:' + server.address().port;
    const file = assets.get(req.url.split('?')[0]);
    if (req.method !== 'GET' || req.headers.host !== host || !file) return res.writeHead(404).end();
    const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
    res.writeHead(200, {
      'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
    });
    fs.createReadStream(path.join(__dirname, file)).on('error', () => res.destroy()).pipe(res);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close() { server.close(); server.closeAllConnections(); },
  };
}

module.exports = { startDemo };
