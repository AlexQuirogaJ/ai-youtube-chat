import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

const dollarSign = '$'.charCodeAt(0);

function isStandaloneMath({ start, end }, source) {
  const lineStart = start.offset - start.column + 1;
  return /^[ \t]*$/.test(source.slice(lineStart, start.offset))
    && /^[ \t]*(?:[\r\n]|$)/.test(source.slice(end.offset));
}

function restoreMathText(value) {
  // An unescaped \text in the model's JSON becomes a tab followed by "ext".
  return value.replace(/\text\{/g, '\\text{')
    // Some stored answers have lost the tab. Only repair a leading, multiword text label.
    .replace(/^([ \t]*)ext(?=\{\p{L}{2,}(?:[ -]+\p{L}{2,})+\})/u, '$1\\text');
}

function prepareMath(node, source) {
  if (node.type === 'inlineMath' || node.type === 'math') {
    const value = restoreMathText(node.value);
    if (value !== node.value) {
      const [rendered] = node.data.hChildren;
      const text = node.type === 'math' ? rendered.children[0] : rendered;
      node.value = value;
      text.value = value;
    }

    // Single-line delimiters parse as inline math even when the equation has its own line.
    if (node.type === 'inlineMath' && isStandaloneMath(node.position, source)) {
      node.data.hProperties.className = ['language-math', 'math-display'];
    }
  }

  node.children?.forEach(child => prepareMath(child, source));
}

function configureMath() {
  remarkMath.call(this);
  const mathText = this.data('micromarkExtensions').at(-1).text[dollarSign];
  const tokenizeMath = mathText.tokenize;

  // Keep amounts such as "$5 a $10" from consuming the opening delimiter of the next expression.
  mathText.tokenize = function (effects, ok, nok) {
    return tokenizeMath.call(this, effects, code => {
      const [, token] = this.events.at(-1);
      const source = this.sliceSerialize(token);
      const amount = /^\$[0-9]/.test(source) && (/\s\$$/.test(source) || (code >= 48 && code <= 57));
      return amount ? nok(code) : ok(code);
    }, nok);
  };
}

function repairSplitHeadings(tree, source) {
  let repaired = source;
  // A Markdown heading ends at the line boundary, even when a formula is still open.
  for (const node of [...tree.children].reverse()) {
    if (node.type !== 'heading' || !node.children.at(-1)?.value?.endsWith('$')) continue;
    const { start, end } = node.position;
    const heading = source.slice(start.offset, end.offset);
    if (!/(?<![\\$])\$$/.test(heading)) continue;

    // Keep the tab of a damaged \text command when removing leading indentation.
    const following = source.slice(end.offset).match(/^\r?\n[ \t]*?((?=\text\{|[^ \t])[^$\r\n]+?\$\)?)[ \t]*(?=\r?\n|$)/);
    if (!following) continue;
    const afterFormula = end.offset + following[0].length;
    const closingParenthesis = !following[1].endsWith(')') && heading.endsWith('($')
      ? source.slice(afterFormula).match(/^\r?\n[ \t]*\)[ \t]*(?=\r?\n|$)/)
      : null;
    const resume = afterFormula + (closingParenthesis?.[0].length ?? 0);
    repaired = repaired.slice(0, end.offset) + following[1] + (closingParenthesis ? ')' : '') + repaired.slice(resume);
  }
  return repaired;
}

const mathParser = unified().use(remarkParse).use(configureMath);

function normalizeInlineMath(node, source) {
  if (node.type === 'inlineMath') {
    const formula = restoreMathText(node.value).replace(/[ \t]*\r?\n[ \t]*/g, ' ').trim();
    if (!formula || formula === node.value || /^\$|\$$/.test(formula)) return source;
    const { start, end } = node.position;
    const delimiter = source.slice(start.offset, end.offset).match(/^\$+/)[0];
    return source.slice(0, start.offset) + delimiter + formula + delimiter + source.slice(end.offset);
  }
  return node.children?.reduceRight((current, child) => normalizeInlineMath(child, current), source) ?? source;
}

export function normalizeAnswerMarkdown(source) {
  const tree = mathParser.parse(source);
  const repaired = repairSplitHeadings(tree, source);
  return normalizeInlineMath(repaired === source ? tree : mathParser.parse(repaired), repaired);
}

export function remarkAnswerMath() {
  configureMath.call(this);
  return (tree, file) => {
    const source = String(file);
    const repaired = repairSplitHeadings(tree, source);
    const result = repaired === source ? tree : this.parse(repaired);
    prepareMath(result, repaired);
    return result;
  };
}
