// Copies the app pages into www/ for the Android app.
// API_BASE is the online server the Android app talks to, for example https://my-space.vercel.app
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const out = path.join(root, 'www');
const apiBase = (process.env.API_BASE || '').replace(/\/+$/, '');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const item of ['index.html', 'css', 'js', 'content', 'icons', 'manifest.webmanifest']) {
  fs.cpSync(path.join(root, item), path.join(out, item), { recursive: true });
}
// The responder dashboard is for staff on a computer, not part of the app.
fs.rmSync(path.join(out, 'js', 'responder.js'), { force: true });
fs.rmSync(path.join(out, 'css', 'responder.css'), { force: true });

fs.mkdirSync(path.join(out, 'js', 'vendor'), { recursive: true });
fs.copyFileSync(path.join(root, 'node_modules/@capacitor/core/dist/capacitor.js'), path.join(out, 'js/vendor/capacitor.js'));

const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8').replace(
  '<script type="module" src="js/app.js"></script>',
  `<script src="js/vendor/capacitor.js"></script>\n  <script>window.MY_SPACE_API = ${JSON.stringify(apiBase)};</script>\n  <script type="module" src="js/app.js"></script>`,
);
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log(`www ready (API: ${apiBase || 'not set'})`);
