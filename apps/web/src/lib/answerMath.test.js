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

test('renders equations on their own line in display mode after cited list items', () => {
  const html = renderAnswer([
    '- La variable $Z$ sigue esta relación [1, 2]:',
    '',
    '$$\\frac{Z}{\\sqrt{X^2/n}}$$',
    '',
    '- La segunda relación es [1]:',
    '  $Z^2 \\sim \\chi^2_1$',
  ].join('\n'));

  assert.equal((html.match(/class="katex-display"/g) ?? []).length, 2);
  assert.equal((html.match(/class="citation"/g) ?? []).length, 2);
  assert.match(html, /La variable <span class="katex">/);
  assert.match(html, /<mfrac>/);
});

test('restores LaTeX text commands decoded as tabs in saved answers', () => {
  const source = JSON.parse(String.raw`"Distribución ($\text{Chi-Squared}$ o $\text{Ki-Square}$) [1].\n\n$$\nT = \\frac{1}{2} + \text{valor observado}\n$$"`);
  const html = renderAnswer(source);

  assert.match(html, /<mtext>Chi-Squared<\/mtext>/);
  assert.match(html, /<mtext>Ki-Square<\/mtext>/);
  assert.match(html, /<mtext>valor[\s\u00a0]observado<\/mtext>/);
  assert.match(html, /<mfrac>/);
  assert.match(html, /class="citation"/);
});

test('preserves the damaged text command when joining a split heading', () => {
  const html = renderAnswer('### Distribución ($\n\text{Chi-Squared}$)\n\nTexto.');

  assert.match(html, /<h3>Distribución \([\s\S]*<mtext>Chi-Squared<\/mtext>[\s\S]*\)<\/h3>/);
});

test('restores a legacy text label when the tab is missing', () => {
  const html = renderAnswer('### Distribución Chi-cuadrada ($ext{Chi-Squared}$)\n\nUsa $ext{valor esperado}$ [1].');

  assert.match(html, /<h3>Distribución Chi-cuadrada \([\s\S]*<mtext>Chi-Squared<\/mtext>[\s\S]*\)<\/h3>/);
  assert.match(html, /<mtext>valor[\s\u00a0]esperado<\/mtext>/);
  assert.match(html, /class="citation"/);
});

test('renders a multiline LaTeX derivation with equation rows and a separate citation', () => {
  const html = renderAnswer(String.raw`El vídeo da las premisas [1].

$$
\begin{aligned}
T[2] &= \frac{Z}{\sqrt{X^2/n}} \\
     &\sim t_n
\end{aligned}
$$`);

  assert.match(html, /class="katex-display"/);
  assert.equal((html.match(/<mtr>/g) ?? []).length, 2);
  assert.match(html, /<mfrac>/);
  assert.equal((html.match(/class="citation"/g) ?? []).length, 1);
});

test('preserves valid math and literal text outside the math delimiters', () => {
  const html = renderAnswer('`\text{literal}` y $ext{x}$ con $\\text{texto}$.');

  assert.match(html, /<code>\text\{literal\}<\/code>/);
  assert.match(html, /encoding="application\/x-tex">ext\{x\}<\/annotation>/);
  assert.match(html, /<mtext>texto<\/mtext>/);
});
