import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { formatChatMarkdown } from './chatMarkdown.js';

function exportTurn(fields) {
  return formatChatMarkdown({ title: 'Distribuciones', videoId: 'u793OrRvZBk' }, [{
    status: 'completed', question: 'Explica el contraste.', range: { start: 0, end: 636 }, ...fields,
  }]);
}

function render(markdown) {
  return renderToStaticMarkup(createElement(Markdown, {
    remarkPlugins: [remarkGfm, remarkMath], rehypePlugins: [rehypeKatex],
  }, markdown));
}

test('exports split inline formulas intact for a standard Markdown renderer', () => {
  const display = String.raw`$$
\begin{aligned}
X &= Y \\
  &= Z
\end{aligned}
$$`;
  const code = ['```md', '### Ejemplo ($', 'x$', ')', '```'].join('\n');
  const markdown = exportTurn({
    answer: ['### 3. Test basado en la distribución Chi-cuadrado ($', '\\chi^2$', ')',
      'Texto con $x +', 'y$.', '', display, '', code].join('\n'),
    web_answer: 'Usa $n -\n1$.',
  });

  assert.ok(markdown.includes('### 3. Test basado en la distribución Chi-cuadrado ($\\chi^2$)\nTexto con $x + y$.'));
  assert.ok(markdown.includes('Usa $n - 1$.'));
  assert.ok(markdown.includes(display));
  assert.ok(markdown.includes(code));
  assert.match(render(markdown), /<h3>3\. Test basado en la distribución Chi-cuadrado \(<span class="katex">/);
});

test('renders subtitle citations and web sources in tables with working links', () => {
  const markdown = exportTurn({
    answer: 'Una distribución [42].',
    citations: [{ id: 42, start: 65.5, text: 'Completo', excerpt: 'Normal | t\nStudent' }],
    web_sources: [{ title: 'Fuente | [verificada]', url: 'https://example.com/?q=a|b' }],
  });
  const html = render(markdown).replace(/\n/g, '');

  assert.equal((html.match(/<table>/g) ?? []).length, 2);
  assert.match(html, /<tr><td>42<\/td><td><a href="https:\/\/www\.youtube\.com\/watch\?v=u793OrRvZBk&amp;t=65s">01:05<\/a><\/td><td>Normal \| t Student<\/td><\/tr>/);
  assert.match(html, /<tr><td>Fuente \| \[verificada\]<\/td><td><a href="https:\/\/example\.com\/\?q=a%7Cb">Abrir fuente<\/a><\/td><\/tr>/);
});
