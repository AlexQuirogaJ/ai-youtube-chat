import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, formatTime, formatTranscript, parseTime, subtitleWordCounts, wordsInRange, youtubeId } from './video.js';

test('accepts timestamps and rejects invalid seconds or incomplete input', () => {
  assert.equal(parseTime('05:00'), 300);
  assert.equal(parseTime('120:59'), 7259);
  assert.equal(parseTime('1:51:02'), parseTime('111:02'));
  assert.equal(parseTime('10:10:09'), 36_609);
  for (const invalid of ['05:60', '1:60:00', '1:02:60', '1:2:03', '5', '-1:20', '1:2', 'texto', '']) {
    assert.equal(parseTime(invalid), null);
  }
  assert.equal(formatTime(1476), '24:36');
  assert.equal(formatTime(0), '00:00');
});

test('extracts video IDs only from supported YouTube URLs', () => {
  const id = 'dQw4w9WgXcQ';
  for (const url of [`https://www.youtube.com/watch?v=${id}&t=10`, `https://youtu.be/${id}?si=example`, `https://m.youtube.com/watch?v=${id}`, `https://youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`]) assert.equal(youtubeId(url), id);
  for (const url of [`https://youtube.com.evil.test/watch?v=${id}`, `https://example.org/${id}`, `ftp://youtube.com/watch?v=${id}`, 'https://youtube.com/watch?v=short', 'not a URL']) assert.equal(youtubeId(url), null);
});

test('shows hours in durations only when they reach an hour', () => {
  assert.equal(formatDuration(3599.9), '59:59');
  assert.equal(formatDuration(3600), '1:00:00');
  assert.equal(formatDuration(5607), '1:33:27');
  assert.equal(formatDuration(36_609), '10:10:09');
});

test('formats transcript as numbered SubRip cues with precise timestamps', () => {
  const segments = [
    { start: 0.125, end: 3.06, text: '  Hola,\r\n\n¿qué\ttal?  ' },
    { start: 3.06, end: 3.5, text: '\n  ' },
    { start: 3599.999, end: 3600.007, text: 'Sí.  Seguimos.' },
  ];
  assert.equal(
    formatTranscript(segments, true),
    '1\n00:00:00,125 --> 00:00:03,060\nHola, ¿qué tal?\n\n2\n00:59:59,999 --> 01:00:00,007\nSí. Seguimos.\n\n',
  );
});

test('joins clean transcript text without subtitle timing or cue breaks', () => {
  const segments = [
    { start: 0, end: 3, text: '  Hola,\r\n\n¿qué\ttal? ' },
    { start: 3, end: 4, text: ' \n ' },
    { start: 4, end: 5, text: 'Sí.  Seguimos.  ' },
  ];
  assert.equal(formatTranscript(segments, false), 'Hola, ¿qué tal? Sí. Seguimos.');
});

test('starts a paragraph after a period followed by at least three seconds without text', () => {
  const segments = [
    { start: 0, end: 2, text: 'Primera frase.' },
    { start: 4.99, end: 7, text: 'Segunda frase.' },
    { start: 8, end: 9, text: '  ' },
    { start: 10, end: 11, text: 'La siguiente frase' },
    { start: 15, end: 16, text: 'continúa aquí.' },
  ];
  assert.equal(formatTranscript(segments, false), 'Primera frase. Segunda frase.\n\nLa siguiente frase continúa aquí.');
});

test('counts word-like tokens in complete subtitle cues within the range', () => {
  const subtitles = subtitleWordCounts([
    { start: 0, end: 3, text: 'Fuera por el inicio.' },
    { start: 2, end: 4, text: '¡Hola, mundo! …' },
    { start: 4, end: 6, text: 'Hay 2 más.' },
    { start: 5, end: 8, text: 'Fuera por el fin.' },
  ], 'es');
  assert.equal(wordsInRange(subtitles, 2, 6), 5);
  assert.equal(wordsInRange(subtitles, 2.1, 5.9), 0);
  assert.equal(wordsInRange(subtitles, 0, 8), 13);
});

test('segments Japanese words without relying on spaces', () => {
  const subtitles = subtitleWordCounts([{ start: 0, end: 2, text: 'こんにちは、世界！' }], 'ja');
  assert.equal(wordsInRange(subtitles, 0, 2), 2);
});
