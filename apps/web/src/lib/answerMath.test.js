import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import { remarkAnswerMath } from './answerMath.js';
import { rehypeVideoCitations } from './videoCitations.js';

function renderAnswer(source) {
  return renderToStaticMarkup(createElement(Markdown, {
    remarkPlugins: [remarkAnswerMath],
    rehypePlugins: [[rehypeVideoCitations, [{ id: 1, start: 5 }, { id: 2, start: 10 }]], rehypeKatex],
    components: { 'video-citation': () => createElement('span', { className: 'citation' }) },
  }, source));
}

test('renders one-dollar formulas in prose and headings alongside display math and citations', () => {
  const html = renderAnswer('### Chi-cuadrado ($\\chi^2$)\n\nUsa $\\sigma$, $S_n$ y $n - 1$. Para $x[1]$ [1, 2].\n\n$$\nT = \\frac{1}{2}\n$$');
  assert.match(html, /<h3>Chi-cuadrado \(<span class="katex">/);
  assert.equal((html.match(/class="katex"/g) ?? []).length, 6);
  assert.equal((html.match(/class="katex-display"/g) ?? []).length, 1);
  assert.equal((html.match(/class="citation"/g) ?? []).length, 1);
  assert.match(html, /encoding="application\/x-tex">x\[1\]<\/annotation>/);
});

test('repairs a math expression split after the opening dollar in a heading', () => {
  const html = renderAnswer('### Chi-cuadrado ($\n\\chi^2$\n)\n\nTexto.');
  assert.match(html, /<h3>Chi-cuadrado \([\s\S]*encoding="application\/x-tex">\\chi\^2<\/annotation>[\s\S]*\)<\/h3>\s*<p>Texto\.<\/p>/);
});

test('preserves dollar amounts beside real formulas', () => {
  const html = renderAnswer('Cuesta $5 o $10. A partir de $20 usamos $n$ y $2x$.');
  assert.match(html, /Cuesta \$5 o \$10\. A partir de \$20 usamos <span class="katex">/);
  assert.equal((html.match(/class="katex"/g) ?? []).length, 2);
});
