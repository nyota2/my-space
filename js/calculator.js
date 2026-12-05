// A real, working calculator that looks and behaves like a phone's own: the whole sum shows as you type
// (5×5) with the answer underneath (25). Typing the secret code and pressing "=" opens My Space.
const OPS = '+−×÷';
const MAX_LEN = 40;

export class Calculator {
  constructor(root, onSecret) {
    this.root = root;
    this.display = root.querySelector('#calcDisplay');
    this.preview = root.querySelector('#calcPreview');
    this.onSecret = onSecret;
    this.busy = false;
    this.reset();
    root.addEventListener('click', (e) => {
      const key = e.target.closest('[data-k]')?.dataset.k;
      if (key) this.press(key);
    });
    document.addEventListener('keydown', (e) => {
      if (root.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
      const map = { '/': '÷', '*': '×', x: '×', '-': '−', '+': '+', Enter: '=', '=': '=', Escape: 'C', Delete: 'C', Backspace: '⌫', '%': '%', '.': '.' };
      const key = /^[0-9]$/.test(e.key) ? e.key : map[e.key];
      if (key) { e.preventDefault(); this.press(key); }
    });
  }

  reset() {
    this.expr = '';
    this.done = false; // true right after "=": the next digit starts a new sum
    this.render();
  }

  render() {
    const text = this.expr || '0';
    this.display.textContent = text;
    // Shrink the text as the sum gets longer, like a phone calculator does.
    const n = text.length;
    this.display.style.fontSize = n > 16 ? '34px' : n > 11 ? '46px' : n > 8 ? '60px' : '';
    const hasOp = /[+−×÷%]/.test(this.expr.replace(/^-/, ''));
    const value = hasOp && !this.done ? evaluate(this.expr) : null;
    if (this.preview) this.preview.textContent = value == null ? '' : format(value);
  }

  lastNumber() {
    const m = this.expr.match(/(^-)?[0-9.]*%?$/);
    return m ? m[0] : '';
  }

  async press(key) {
    if (this.busy) return;
    const last = this.expr.slice(-1);
    if (/^[0-9]$/.test(key)) {
      if (this.done || this.expr === 'Error') { this.expr = ''; this.done = false; }
      if (last === '%') this.expr += '×';
      const num = this.lastNumber();
      if (num === '0' || num === '-0') this.expr = this.expr.slice(0, -1); // no leading zeros
      if (this.expr.length < MAX_LEN) this.expr += key;
    } else if (key === '.') {
      if (this.done || this.expr === 'Error') { this.expr = ''; this.done = false; }
      const num = this.lastNumber();
      if (!num.includes('.') && last !== '%') this.expr += num.replace('-', '') === '' ? '0.' : '.';
    } else if (OPS.includes(key)) {
      this.done = false;
      if (this.expr === 'Error') this.expr = '';
      if (this.expr === '' || this.expr === '-') { if (key === '−') this.expr = '-'; }
      else if (OPS.includes(last)) this.expr = this.expr.slice(0, -1) + key; // change the operator
      else if (last === '.') this.expr = this.expr.slice(0, -1) + key;
      else this.expr += key;
    } else if (key === '%') {
      const num = this.lastNumber();
      if (num && /[0-9]/.test(num) && last !== '%') { this.expr += '%'; this.done = false; }
    } else if (key === '±') {
      this.done = false;
      const full = this.lastNumber();
      if (full && full !== '-' && this.expr !== 'Error') {
        const at = this.expr.length - full.length;
        const before = this.expr.slice(0, at);
        if (full.startsWith('-')) this.expr = before + full.slice(1);
        else this.expr = `${before}${before === '' || OPS.includes(before.slice(-1)) ? '-' : ''}${full}`;
      }
    } else if (key === '⌫') {
      if (this.done || this.expr === 'Error') this.expr = '';
      else this.expr = this.expr.slice(0, -1);
      this.done = false;
    } else if (key === 'C') {
      this.reset();
      return;
    } else if (key === '=') {
      if (/^\d{4,8}$/.test(this.expr)) {
        this.busy = true;
        let opened = false;
        try { opened = await this.onSecret(this.expr); } catch { opened = false; } finally { this.busy = false; }
        if (opened) { this.reset(); return; }
      }
      if (this.expr && !this.done) {
        const value = evaluate(this.expr);
        this.expr = value == null ? 'Error' : format(value);
        this.done = true;
      }
    }
    this.render();
  }
}

// Works out a sum like "12+3×4−50%" with × and ÷ before + and −. Returns null if it is not finished.
export function evaluate(expr) {
  const s = expr.replace(/[+−×÷.]$/, '');
  if (!s || s === '-') return null;
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const startsNumber = /[0-9.]/.test(s[i]) || (s[i] === '-' && (i === 0 || OPS.includes(s[i - 1])));
    if (startsNumber) {
      let j = i + 1;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      let n = Number(s.slice(i, j));
      if (s[j] === '%') { n /= 100; j++; }
      if (!Number.isFinite(n)) return null;
      tokens.push(n);
      i = j;
    } else if (OPS.includes(s[i])) {
      tokens.push(s[i]);
      i++;
    } else return null;
  }
  // × and ÷ first, then + and −
  const sums = [tokens[0]];
  for (let k = 1; k < tokens.length; k += 2) {
    const op = tokens[k];
    const b = tokens[k + 1];
    if (typeof b !== 'number') return null;
    if (op === '×') sums[sums.length - 1] *= b;
    else if (op === '÷') { if (b === 0) return NaN; sums[sums.length - 1] /= b; }
    else sums.push(op, b);
  }
  let total = sums[0];
  for (let k = 1; k < sums.length; k += 2) total = sums[k] === '+' ? total + sums[k + 1] : total - sums[k + 1];
  return typeof total === 'number' ? total : null;
}

export function format(n) {
  if (!Number.isFinite(n)) return 'Error';
  const r = Number(n.toPrecision(12));
  return Math.abs(r) >= 1e15 || (Math.abs(r) < 1e-9 && r !== 0) ? r.toExponential(6).replace(/\.?0+e/, 'e') : String(r);
}
