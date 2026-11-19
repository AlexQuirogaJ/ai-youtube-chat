import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTime, parseTime, youtubeId } from './video.js';

test('accepts timestamps and rejects invalid seconds or incomplete input', () => {
  assert.equal(parseTime('05:00'), 300);
  assert.equal(parseTime('120:59'), 7259);
  for (const invalid of ['05:60', '5', '-1:20', '1:2', 'texto', '']) assert.equal(parseTime(invalid), null);
  assert.equal(formatTime(1476), '24:36');
  assert.equal(formatTime(0), '00:00');
});

test('extracts video IDs only from supported YouTube URLs', () => {
  const id = 'dQw4w9WgXcQ';
  for (const url of [`https://www.youtube.com/watch?v=${id}&t=10`, `https://youtu.be/${id}?si=example`, `https://m.youtube.com/watch?v=${id}`, `https://youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`]) assert.equal(youtubeId(url), id);
  for (const url of [`https://youtube.com.evil.test/watch?v=${id}`, `https://example.org/${id}`, `ftp://youtube.com/watch?v=${id}`, 'https://youtube.com/watch?v=short', 'not a URL']) assert.equal(youtubeId(url), null);
});
