import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import { formatDuration } from './video.js';
import { rehypeVideoCitations } from './videoCitations.js';

test('maps inline segment IDs to their verified timestamps and subtitle text in Markdown', () => {
  const html = renderToStaticMarkup(createElement(Markdown, {
    skipHtml: true,
    disallowedElements: ['a', 'img'],
    unwrapDisallowed: true,
    rehypePlugins: [[rehypeVideoCitations, [
      { id: 34, start: 0, text: 'La primera línea.' },
      { id: 46, start: 3675.5, text: 'Otra línea con "comillas".' },
    ]]],
    components: {
      'video-citation': ({ node }) => createElement('span', { className: node.data.continued ? 'citations continued' : 'citations' },
        node.data.segments.map(({ id, start, text }) =>
          createElement('a', { key: id, href: `#${start}`, 'data-subtitle': text }, formatDuration(start))),
        node.data.punctuation),
    },
  }, '- **Diagnóstico [34, 46, 49]** y prevención [46].\n- Resumen [34, 46].\n- Ejemplo [46] [34] [46].\n- Texto [34], pero sigue.\n- Texto [34, 46], pero sigue.\n- Texto [34, 46]; **y sigue**.\n- `[34]` y [34](https://example.com).'));

  const firstLink = '<a href="#0" data-subtitle="La primera línea.">00:00</a>';
  const secondLink = '<a href="#3675.5" data-subtitle="Otra línea con &quot;comillas&quot;.">1:01:15</a>';
  const citations = (...links) => `<span class="citations">${links.join('')}</span>`;
  assert.ok(html.includes(`<strong>Diagnóstico [${citations(firstLink)}, ${citations(secondLink)}, 49]</strong>`));
  assert.ok(html.includes(`prevención ${citations(secondLink, '.')}`));
  assert.ok(html.includes(`Resumen ${citations(firstLink, secondLink, '.')}`));
  assert.ok(html.includes(`Ejemplo ${citations(secondLink, firstLink, '.')}`));
  assert.ok(html.includes(`<span class="citations continued">${firstLink},</span> pero sigue.`));
  assert.ok(html.includes(`<span class="citations continued">${firstLink}${secondLink},</span> pero sigue.`));
  assert.ok(html.includes(`<span class="citations continued">${firstLink}${secondLink};</span> <strong>y sigue</strong>.`));
  assert.match(html, /<code>\[34\]<\/code> y 34\./);
  assert.doesNotMatch(html, /example\.com/);
});

test('hides stored timestamps on older mixed answers while preserving code and unrelated numbers', () => {
  const html = renderToStaticMarkup(createElement(Markdown, {
    rehypePlugins: [[rehypeVideoCitations, [{ id: 34, start: 7 }], true]],
  }, 'Dato del historial [34]. Otro [2026]. Código `[34]`.'));

  assert.equal(html, '<p>Dato del historial. Otro [2026]. Código <code>[34]</code>.</p>');
});
