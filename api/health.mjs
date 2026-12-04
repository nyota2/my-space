import { model } from './_lib.mjs';

// Quick check that the server is up and the CAIMEX key is configured.
export default function health(req, res) {
  res.setHeader('cache-control', 'no-store');
  return res.status(200).json({ ok: true, ai: Boolean(process.env.CAIMEX_API_KEY), model: model() });
}
