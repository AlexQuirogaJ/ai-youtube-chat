import remarkMath from 'remark-math';

const dollarSign = '$'.charCodeAt(0);

export function remarkAnswerMath() {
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

  return (tree, file) => {
    const source = String(file);
    let repaired = source;
    // A Markdown heading ends at the line boundary, even when a formula is still open.
    for (const node of [...tree.children].reverse()) {
      if (node.type !== 'heading' || !node.children.at(-1)?.value?.endsWith('$')) continue;
      const { start, end } = node.position;
      if (!/(?<![\\$])\$$/.test(source.slice(start.offset, end.offset))) continue;

      const following = source.slice(end.offset).match(/^\r?\n[ \t]*([^$\r\n]+?\$\)?)[ \t]*(?=\r?\n|$)/);
      if (!following) continue;
      const afterFormula = end.offset + following[0].length;
      const closingParenthesis = !following[1].endsWith(')') && source.slice(start.offset, end.offset).endsWith('($')
        ? source.slice(afterFormula).match(/^\r?\n[ \t]*\)[ \t]*(?=\r?\n|$)/)
        : null;
      const resume = afterFormula + (closingParenthesis?.[0].length ?? 0);
      repaired = repaired.slice(0, end.offset) + following[1] + (closingParenthesis ? ')' : '') + repaired.slice(resume);
    }
    if (repaired !== source) return this.parse(repaired);
  };
}
