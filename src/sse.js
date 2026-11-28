// Server-Sent Events parsing for ai-infra-kit: whole-text parsing plus an
// incremental generator for streamed chunks (e.g. an LLM API response).
// Events are plain objects: { event, data, id } — data lines are joined
// with '\n' per the SSE spec; comment lines (starting ':') are ignored.

function parseBlock(block) {
  let event = 'message';
  let id;
  const dataLines = [];
  for (const line of block.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') dataLines.push(value);
    else if (field === 'event') event = value;
    else if (field === 'id') id = value;
  }
  if (dataLines.length === 0 && event === 'message' && id === undefined) return null;
  return { event, data: dataLines.join('\n'), id };
}

export function parseSSE(text) {
  const normalized = String(text).replace(/\r\n?/g, '\n');
  const events = [];
  for (const block of normalized.split(/\n\n+/)) {
    if (!block.trim()) continue;
    const ev = parseBlock(block);
    if (ev) events.push(ev);
  }
  return events;
}

// Feed string chunks (sync or async iterable); events are yielded as soon
// as their terminating blank line arrives, even when a chunk boundary
// falls in the middle of a line.
export async function* sseEvents(chunks) {
  let buffer = '';
  for await (const chunk of chunks) {
    buffer += String(chunk).replace(/\r\n?/g, '\n');
    let idx;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      if (!block.trim()) continue;
      const ev = parseBlock(block);
      if (ev) yield ev;
    }
  }
  if (buffer.trim()) {
    const ev = parseBlock(buffer);
    if (ev) yield ev;
  }
}
