// Core utilities for ai-infra-kit: retry with backoff + jitter, a token
// bucket rate limiter, a token estimator, and a tiny prompt renderer.
// Zero dependencies.

const sleepDefault = (ms) => new Promise((r) => setTimeout(r, ms));

// Retry an async function with exponential backoff and jitter.
// delay(n) = min(maxDelayMs, baseDelayMs * 2^n), then jittered:
//   jitter 'full' -> uniform in [0, delay]; a number j in [0,1] ->
//   delay * (1 - j + 2*j*random). Pass `sleep`/`random` in tests.
export async function retry(fn, opts = {}) {
  const {
    retries = 3,
    baseDelayMs = 200,
    maxDelayMs = 5000,
    jitter = 'full',
    shouldRetry = () => true,
    onRetry = null,
    sleep = sleepDefault,
    random = Math.random,
  } = opts;

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (attempt === retries || !shouldRetry(err, attempt)) throw err;
      const capped = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      let delay;
      if (jitter === 'full') delay = capped * random();
      else if (typeof jitter === 'number' && jitter > 0) delay = capped * (1 - jitter + 2 * jitter * random());
      else delay = capped;
      if (onRetry) onRetry(err, attempt, delay);
      await sleep(delay);
    }
  }
  throw lastError;
}

// Token bucket rate limiter.
export class RateLimiter {
  constructor({ capacity, refillPerSec }) {
    if (!(capacity > 0) || !(refillPerSec > 0)) {
      throw new Error('RateLimiter needs positive capacity and refillPerSec');
    }
    this.capacity = capacity;
    this.refillPerSec = refillPerSec;
    this.tokens = capacity;
    this.last = Date.now();
  }

  #refill() {
    const now = Date.now();
    const elapsed = (now - this.last) / 1000;
    if (elapsed > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSec);
      this.last = now;
    }
  }

  tryAcquire(n = 1) {
    this.#refill();
    if (this.tokens >= n) {
      this.tokens -= n;
      return true;
    }
    return false;
  }

  // Milliseconds until n tokens are available (0 when available now).
  timeUntilAvailable(n = 1) {
    this.#refill();
    if (this.tokens >= n) return 0;
    return Math.ceil(((n - this.tokens) / this.refillPerSec) * 1000);
  }

  async acquire(n = 1, { pollMs = 25 } = {}) {
    for (;;) {
      if (this.tryAcquire(n)) return;
      await sleepDefault(Math.max(pollMs, Math.min(this.timeUntilAvailable(n), 250)));
    }
  }
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f]/;

// Heuristic token estimate (no tokenizer dependency): CJK characters are
// roughly one token each in common BPE tokenizers; other text averages
// about 4 characters per token. Good for budgeting, not for billing.
export function estimateTokens(text) {
  const s = String(text ?? '');
  if (!s) return 0;
  let cjk = 0;
  for (const ch of s) if (CJK_RE.test(ch)) cjk++;
  const other = s.length - cjk;
  return Math.ceil(cjk * 1.0 + other / 4);
}

// Minimal {{variable}} prompt renderer, matching prompt-forge syntax.
// Throws listing every missing variable.
export function renderTemplate(template, vars = {}) {
  const missing = new Set();
  const out = String(template).replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (raw, name) => {
    if (name in vars) return String(vars[name]);
    missing.add(name);
    return raw;
  });
  if (missing.size) throw new Error(`Missing variable(s): ${[...missing].join(', ')}`);
  return out;
}
