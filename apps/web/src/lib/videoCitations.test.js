import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import { rehypeVideoCitations } from './videoCitations.js';

test('maps inline segment IDs to their verified timestamps in Markdown', () => {
  const html = renderToStaticMarkup(createElement(Markdown, {
    skipHtml: true,
    disallowedElements: ['a', 'img'],
    unwrapDisallowed: true,
    rehypePlugins: [[rehypeVideoCitations, [{ id: 34, start: 0 }, { id: 46, start: 3675.5 }]]],
    components: {
      'video-citation': ({ 'data-seconds': seconds, children }) =>
        createElement('a', { href: `#${seconds}` }, children),
    },
  }, '- **Diagnóstico [34, 46, 49]** y prevención [46].\n- `[34]` y [34](https://example.com).'));

  assert.match(html, /<strong>Diagnóstico \[<a href="#0">00:00<\/a>, <a href="#3675\.5">1:01:15<\/a>, 49\]<\/strong>/);
  assert.match(html, /prevención \[<a href="#3675\.5">1:01:15<\/a>\]/);
  assert.match(html, /<code>\[34\]<\/code> y 34\./);
  assert.doesNotMatch(html, /example\.com/);
});

test('hides stored timestamps on older mixed answers while preserving code and unrelated numbers', () => {
  const html = renderToStaticMarkup(createElement(Markdown, {
    rehypePlugins: [[rehypeVideoCitations, [{ id: 34, start: 7 }], true]],
  }, 'Dato del historial [34]. Otro [2026]. Código `[34]`.'));

  assert.equal(html, '<p>Dato del historial. Otro [2026]. Código <code>[34]</code>.</p>');
});
