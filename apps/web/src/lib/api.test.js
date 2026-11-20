import assert from 'node:assert/strict';
import test from 'node:test';
import { request, sendTurn } from './api.js';

const chat = '/chats/chat';
const body = { operation_id: 'operation', context_version: 1, question: '¿Qué explica el vídeo?' };

test('distinguishes a missing subtitle route from a missing chat', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ detail: 'Not Found' }, { status: 404 }));
  await assert.rejects(request(`${chat}/subtitles`), { code: 'subtitle_api_unavailable' });
  await assert.rejects(request(`${chat}/subtitles?include_video_metadata=true`), { code: 'subtitle_api_unavailable' });
  await assert.rejects(request(`${chat}/subtitles/refresh`, { method: 'POST' }), { code: 'subtitle_api_unavailable' });

  globalThis.fetch.mock.mockImplementation(async () => Response.json({ detail: { code: 'chat_not_found' } }, { status: 404 }));
  await assert.rejects(request(`${chat}/subtitles`), { code: 'chat_not_found' });
});

test('recovers a turn by operation ID if the POST response is lost', async () => {
  const completed = { id: 'turn', status: 'completed' };
  const calls = [];
  const api = async (path, options) => {
    calls.push([path, options]);
    if (options?.method === 'POST') throw new TypeError('Connection interrupted');
    return completed;
  };

  assert.equal(await sendTurn(api, chat, body), completed);
  assert.deepEqual(calls, [
    [`${chat}/turns`, { method: 'POST', body }],
    [`${chat}/operations/operation`, undefined],
  ]);
});

test('repeats the same payload when a lost POST left no recorded operation', async () => {
  const calls = [];
  const api = async (path, options) => {
    calls.push([path, options]);
    if (calls.length === 1) throw new TypeError('Connection interrupted');
    if (calls.length === 2) throw { status: 404, code: 'operation_not_found' };
    return { id: 'turn', status: 'pending' };
  };

  assert.equal((await sendTurn(api, chat, body)).status, 'pending');
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[2], calls[0]);
});
