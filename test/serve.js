// Runs the site and its server part on this computer: npm run dev
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

export const start = (port) => new Promise((done) => {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const api = url.pathname.match(/^\/api\/([a-z]+)$/);
      if (api) {
        const mod = await import(`../api/${api[1]}.js`).catch(() => null);
        if (!mod?.[req.method]) { res.writeHead(404).end(); return; }
        const chunks = []; for await (const c of req) chunks.push(c);
        const headers = new Headers(Object.entries(req.headers).filter(([, v]) => typeof v === 'string'));
        const r = await mod[req.method](new Request(url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
        res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
        return;
      }
      let path = normalize(decodeURIComponent(url.pathname));
      if (path === '/') path = '/index.html'; else if (!extname(path)) path += '.html';
      const file = await readFile(join(root, path)).catch(() => null);
      res.writeHead(file ? 200 : 404, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }).end(file || 'Not found');
    } catch (e) { console.error(e); res.writeHead(500).end(); }
  });
  server.listen(port, () => done(server));
});
if (process.argv[1] === fileURLToPath(import.meta.url)) { process.env.VERCEL_ENV ||= 'development'; process.env.STANDIN ||= '1'; await start(+process.env.PORT || 3000); console.log('http://localhost:3000'); }
