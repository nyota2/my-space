// Local development server: serves the app and runs the /api functions
// the same way Vercel does. No packages needed: `npm run dev`.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

for (const name of ['.env.local', '.env']) {
  try {
    const text = await fs.readFile(path.join(root, name), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* file is optional */ }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
const PRIVATE = /^[\\/](api|scripts|node_modules|data|supabase|android|www)[\\/]|^[\\/](server\.mjs|package\.json|package-lock\.json|capacitor\.config\.json)$|[\\/]\.|\.md$/i;

function addHelpers(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (obj) => {
    if (!res.headersSent) res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(obj));
    return res;
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  addHelpers(res);

  if (url.pathname.startsWith('/api/')) {
    const name = url.pathname.slice(5).replace(/[^a-z0-9-]/gi, '');
    const file = path.join(root, 'api', `${name}.mjs`);
    try { await fs.access(file); } catch { return res.status(404).json({ error: 'not_found' }); }

    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 1_000_000) return res.status(413).json({ error: 'too_large' });
    }
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = raw; }

    try {
      const mod = await import(pathToFileURL(file).href);
      return await mod.default(req, res);
    } catch (err) {
      console.error('[api]', name, err.message);
      if (!res.headersSent) res.status(500).json({ error: 'server_error' });
      return;
    }
  }

  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root) || PRIVATE.test(file.slice(root.length))) {
    res.writeHead(404); return res.end('Not found');
  }
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-store',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`My Space is running at http://localhost:${port}`);
  if (!process.env.CAIMEX_API_KEY) console.log('Note: CAIMEX_API_KEY is not set. Add it to .env.local to turn on the AI.');
});
