// Node 24 local adapter for the built Worker. All rooms and sessions are ephemeral.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const port = Number(process.env.PORT ?? 8788);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid PORT');
const { default: worker } = await import('../dist/_worker.js').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  console.error('Build Tidebound first with python scripts/build.py');
  process.exit(1);
});

const db = new DatabaseSync(':memory:');
const env = {
  TIDEBOUND_PASSWORD: process.env.TIDEBOUND_PASSWORD || randomBytes(12).toString('base64url'),
  SESSION_SIGNING_KEY: randomBytes(32).toString('hex'),
  GAME_DB: {
    prepare(sql) {
      const statement = db.prepare(sql);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        first() { return statement.get(...args) ?? null; },
        run() { return { meta: statement.run(...args) }; },
      };
    },
  },
  ASSETS: {
    // Only the Worker's authenticated audio route can call this adapter.
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (!/^\/catan\/audio\/[a-z0-9_]+\.mp3$/.test(path)) return new Response(null, { status: 404 });
      const file = await readFile(new URL('../dist' + path, import.meta.url)).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (!file) return new Response(null, { status: 404 });
      const headers = new Headers({ 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes' });
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('Range'));
      let data = file;
      if (range) {
        const start = Number(range[1]);
        const end = Math.min(file.length - 1, Number(range[2] || file.length - 1));
        if (start > end) return new Response(null, { status: 416 });
        headers.set('Content-Range', `bytes ${start}-${end}/${file.length}`);
        data = file.subarray(start, end + 1);
      }
      headers.set('Content-Length', String(data.length));
      return new Response(request.method === 'HEAD' ? null : data, { status: range ? 206 : 200, headers });
    },
  },
};

// Keep the Worker's Secure cookies intact. Use localhost and reject foreign Host headers.
const server = createServer(async (req, res) => {
  try {
    const host = new URL('http://localhost:' + server.address().port).host;
    if (req.headers.host !== host || !req.url.startsWith('/')) return res.writeHead(403).end();
    const options = { method: req.method, headers: req.headers };
    if (req.method === 'POST') {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > (req.url === '/catan/api' ? 98304 : 32768)) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      options.body = Buffer.concat(chunks);
    }
    const request = new Request('http://' + host + req.url, options);
    const response = await worker.fetch(request, env);
    const body = req.method === 'HEAD' ? null : Buffer.from(await response.arrayBuffer());
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(body);
  } catch {
    res.writeHead(500).end('Local game request failed.');
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Open http://localhost:${server.address().port}/catan`);
  if (!process.env.TIDEBOUND_PASSWORD) console.log('Temporary password:', env.TIDEBOUND_PASSWORD);
  console.log('Press Ctrl+C to stop and discard all local rooms.');
});
