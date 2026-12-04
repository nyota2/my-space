// A real, working calculator. Typing the secret code and pressing "=" opens My Space.
const MAX_DIGITS = 12;

export class Calculator {
  constructor(root, onSecret) {
    this.root = root;
    this.display = root.querySelector('#calcDisplay');
    this.onSecret = onSecret;
    this.busy = false;
    this.reset();
    root.addEventListener('click', (e) => {
      const key = e.target.closest('[data-k]')?.dataset.k;
      if (key) this.press(key);
    });
    document.addEventListener('keydown', (e) => {
      if (root.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
      const map = { '/': '÷', '*': '×', '-': '−', '+': '+', Enter: '=', '=': '=', Escape: 'C', Delete: 'C', '%': '%', '.': '.' };
      const key = /^[0-9]$/.test(e.key) ? e.key : map[e.key];
      if (key) { e.preventDefault(); this.press(key); }
    });
  }

  reset() {
    this.current = '0';
    this.stored = null;
    this.op = null;
    this.fresh = true;
    this.render();
  }

  render() {
    let text = this.current;
    if (text.replace(/[-.]/g, '').length > MAX_DIGITS) text = Number(text).toPrecision(8);
    this.display.textContent = text;
  }

  async press(key) {
    if (this.busy) return;
    if (/^[0-9]$/.test(key)) {
      if (this.fresh || this.current === '0' || this.current === 'Error') { this.current = key; this.fresh = false; }
      else if (this.current.replace(/[-.]/g, '').length < MAX_DIGITS) this.current += key;
    } else if (key === '.') {
      if (this.fresh || this.current === 'Error') { this.current = '0.'; this.fresh = false; }
      else if (!this.current.includes('.')) this.current += '.';
    } else if (key === 'C') {
      this.reset();
      return;
    } else if (key === '±') {
      if (this.current !== '0' && this.current !== 'Error') {
        this.current = this.current.startsWith('-') ? this.current.slice(1) : `-${this.current}`;
      }
    } else if (key === '%') {
      this.current = format(Number(this.current) / 100);
      this.fresh = true;
    } else if ('+−×÷'.includes(key)) {
      if (this.op && !this.fresh) this.current = format(apply(this.stored, Number(this.current), this.op));
      this.stored = Number(this.current);
      this.op = key;
      this.fresh = true;
    } else if (key === '=') {
      if (!this.op && /^\d{4,8}$/.test(this.current)) {
        this.busy = true;
        let opened = false;
        try { opened = await this.onSecret(this.current); } catch { opened = false; } finally { this.busy = false; }
        if (opened) { this.reset(); return; }
      }
      if (this.op) {
        this.current = format(apply(this.stored, Number(this.current), this.op));
        this.op = null;
        this.stored = null;
      }
      this.fresh = true;
    }
    this.render();
  }
}

function apply(a, b, op) {
  switch (op) {
    case '+': return a + b;
    case '−': return a - b;
    case '×': return a * b;
    case '÷': return b === 0 ? NaN : a / b;
    default: return b;
  }
}

function format(n) {
  if (!Number.isFinite(n)) return 'Error';
  return String(Number(n.toPrecision(12)));
}
