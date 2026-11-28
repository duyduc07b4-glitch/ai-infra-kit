# ai-infra-kit

**The five utilities every AI app rewrites from scratch — done once, tested, dependency-free.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)

Build anything on top of an LLM API and you will write the same five pieces of plumbing before your actual product exists: retry logic for the inevitable 429s and 500s, a rate limiter so you stay inside your quota, a token estimator so prompts fit the context window, a way to fill variables into prompt templates, and a parser for the Server-Sent Events stream the API answers with. Each is small; together they are a weekend of edge cases — per project, forever.

`ai-infra-kit` is those five pieces, written carefully once:

## What's inside

| Utility | What it does |
|---|---|
| `retry(fn, opts)` | Exponential backoff with full or proportional jitter, a delay cap, `shouldRetry` for fatal errors, and `onRetry` hooks. `sleep` and `random` are injectable, so your tests run instantly and deterministically. |
| `RateLimiter` | Token bucket with burst capacity: `tryAcquire()` for fail-fast, `acquire()` to wait, `timeUntilAvailable()` for honest "retry in N ms" messages. |
| `estimateTokens(text)` | Heuristic token count with no tokenizer dependency. CJK text is counted at roughly one token per character — the case the naive "chars ÷ 4" rule gets badly wrong. For budgeting, not billing. |
| `renderTemplate(tpl, vars)` | `{{variable}}` prompt rendering that throws with the names of *all* missing variables, instead of shipping a prompt with a hole in it. |
| `parseSSE(text)` / `sseEvents(chunks)` | Spec-shaped SSE parsing: multi-line `data:`, event names, ids, comments. The generator form consumes arbitrarily split chunks — exactly what a streamed LLM response looks like. |

## Quick start

```js
import { retry, RateLimiter, estimateTokens, renderTemplate, sseEvents } from 'ai-infra-kit';

const limiter = new RateLimiter({ capacity: 10, refillPerSec: 2 });

const reply = await retry(async () => {
  await limiter.acquire();
  return callModel(renderTemplate('Summarise {{text}}', { text: doc }));
}, { retries: 4, baseDelayMs: 300 });

console.log('prompt tokens ≈', estimateTokens(doc));

for await (const ev of sseEvents(streamChunks)) {
  if (ev.data === '[DONE]') break;
  process.stdout.write(JSON.parse(ev.data).choices[0].delta.content ?? '');
}
```

## Design rules

- **Zero dependencies** — nothing to audit, nothing to break on upgrade.
- **Testable by construction** — time and randomness are parameters, not globals you have to mock.
- **Honest heuristics** — the token estimator says what it is: a budgeting aid with documented behaviour for Latin and CJK text, not a tokenizer replacement.

## License

MIT © Nguyen Duy Duc
