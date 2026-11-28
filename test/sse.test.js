import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSSE, sseEvents } from '../src/sse.js';

test('parseSSE reads a basic data event', () => {
  const events = parseSSE('data: hello\n\n');
  assert.deepEqual(events, [{ event: 'message', data: 'hello', id: undefined }]);
});

test('parseSSE joins multi-line data and reads event/id fields', () => {
  const text = 'event: token\nid: 42\ndata: line one\ndata: line two\n\n';
  const [ev] = parseSSE(text);
  assert.equal(ev.event, 'token');
  assert.equal(ev.id, '42');
  assert.equal(ev.data, 'line one\nline two');
});

test('parseSSE ignores comments and keep-alive lines', () => {
  const text = ': keep-alive\n\ndata: real\n\n: ping\n\n';
  const events = parseSSE(text);
  assert.equal(events.length, 1);
  assert.equal(events[0].data, 'real');
});

test('parseSSE handles CRLF and multiple events', () => {
  const events = parseSSE('data: one\r\n\r\ndata: two\r\n\r\n');
  assert.deepEqual(events.map((e) => e.data), ['one', 'two']);
});

test('parseSSE parses a realistic LLM-style stream ending in [DONE]', () => {
  const text =
    'data: {"choices":[{"delta":{"content":"Xin"}}]}\n\n' +
    'data: {"choices":[{"delta":{"content":" chào"}}]}\n\n' +
    'data: [DONE]\n\n';
  const events = parseSSE(text);
  assert.equal(events.length, 3);
  assert.equal(JSON.parse(events[0].data).choices[0].delta.content, 'Xin');
  assert.equal(events[2].data, '[DONE]');
});

async function collect(iterable) {
  const out = [];
  for await (const ev of sseEvents(iterable)) out.push(ev);
  return out;
}

test('sseEvents yields events from arbitrarily split chunks', async () => {
  const chunks = ['data: hel', 'lo\n\nda', 'ta: wor', 'ld\n\n'];
  const events = await collect(chunks);
  assert.deepEqual(events.map((e) => e.data), ['hello', 'world']);
});

test('sseEvents flushes a trailing event without a final blank line', async () => {
  const events = await collect(['data: tail']);
  assert.equal(events.length, 1);
  assert.equal(events[0].data, 'tail');
});

test('sseEvents accepts an async iterable (like a fetch stream decoder)', async () => {
  async function* gen() {
    yield 'event: start\ndata: 1\n\n';
    yield 'data: 2\n\n';
  }
  const events = await collect(gen());
  assert.deepEqual(events.map((e) => e.event), ['start', 'message']);
});
