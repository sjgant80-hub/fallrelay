#!/usr/bin/env node
// fallrelay direct client — bash → bridge → browser WebLLM → response.
// usage: node client.mjs '<prompt>' [maxTokens] [temperature]
//   or:  echo '<prompt>' | node client.mjs
// env:   FALLRELAY_PORT (default 17345), FALLRELAY_TIMEOUT_MS (default 120000)

import WebSocket from 'ws';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const PORT = +(process.env.FALLRELAY_PORT || 17345);
const TIMEOUT = +(process.env.FALLRELAY_TIMEOUT_MS || 120000);

let prompt = process.argv[2];
const max_tokens = +(process.argv[3] || 512);
const temperature = parseFloat(process.argv[4] ?? '0.7');

if (!prompt) {
  // read from stdin
  try { prompt = readFileSync(0, 'utf8').trim(); } catch {}
}
if (!prompt) {
  console.error('usage: node client.mjs "<prompt>" [maxTokens] [temperature]');
  process.exit(1);
}

const ws = new WebSocket(`ws://localhost:${PORT}/relay`);
const id = randomUUID();
let done = false;

const timer = setTimeout(() => {
  if (!done) {
    console.error(`timeout after ${TIMEOUT}ms`);
    try { ws.close(); } catch {}
    process.exit(2);
  }
}, TIMEOUT);

ws.on('open', () => {
  ws.send(JSON.stringify({ kind: 'hello', tool: 'fallrelay-client', model: null, version: '1.0.0' }));
  ws.send(JSON.stringify({ kind: 'request', id, prompt, max_tokens, temperature }));
});

ws.on('message', (data) => {
  let msg;
  try { msg = JSON.parse(data.toString()); } catch { return; }
  if (msg.kind !== 'response' || msg.id !== id) return;
  done = true;
  clearTimeout(timer);
  if (!msg.ok) {
    console.error('bridge error:', msg.error);
    process.exit(3);
  }
  process.stdout.write(msg.text);
  if (process.env.FALLRELAY_META) {
    process.stderr.write(`\n---\n${msg.latency_ms}ms · ${msg.usage?.completion_tokens || '?'} tokens · ${msg.model || '?'}\n`);
  }
  try { ws.close(); } catch {}
  process.exit(0);
});

ws.on('error', (e) => {
  done = true;
  clearTimeout(timer);
  console.error('ws error:', e.message);
  console.error(`is the bridge running on :${PORT}? is a browser tab connected with a model loaded?`);
  process.exit(4);
});

ws.on('close', () => {
  if (!done) {
    clearTimeout(timer);
    console.error('bridge closed before response');
    process.exit(5);
  }
});
