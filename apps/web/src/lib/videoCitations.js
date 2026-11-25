const citationGroup = /\[\d+(?:\s*,\s*\d+)*\](?:[ \t]*\[\d+(?:\s*,\s*\d+)*\])*/g;
const literalElements = new Set(['a', 'code', 'pre']);

function citationNode(segments, punctuation = '', continued = false) {
  return {
    type: 'element',
    tagName: 'video-citation',
    properties: {},
    data: { segments, punctuation, continued },
    children: [],
  };
}

export function rehypeVideoCitations(citations, hide = false) {
  const segments = new Map(citations.map(segment => [String(segment.id), segment]));

  function linkCitations(node) {
    if (literalElements.has(node.tagName)) return;
    node.children = node.children.flatMap((child, childIndex, siblings) => {
      if (child.type === 'element') linkCitations(child);
      if (child.type !== 'text') return [child];

      if (hide) {
        child.value = child.value.replace(/[ \t]*\[\d+(?:\s*,\s*\d+)*\]/g, group =>
          [...group.matchAll(/\d+/g)].every(([id]) => segments.has(id)) ? '' : group);
        return [child];
      }

      const replacement = [];
      let offset = 0;
      for (const group of child.value.matchAll(citationGroup)) {
        const identifiers = [...group[0].matchAll(/\d+/g)];
        const verified = identifiers.flatMap(identifier => {
          const segment = segments.get(identifier[0]);
          return Number.isFinite(segment?.start) && segment.start >= 0 ? [{ identifier, segment }] : [];
        });
        if (verified.length === identifiers.length) {
          const references = [...new Set(verified.map(({ segment }) => segment))];
          const end = group.index + group[0].length;
          const punctuation = references.length > 1 ? child.value.slice(end).match(/^[.,;:!?]+/)?.[0] ?? '' : '';
          const nextOffset = end + punctuation.length;
          const rest = child.value.slice(nextOffset).replace(/^[ \t]+/, '');
          const next = siblings[childIndex + 1];
          const continued = Boolean(punctuation) && (rest
            ? !/^[\r\n]/.test(rest)
            : next?.type === 'element' && next.tagName !== 'br');
          replacement.push({ type: 'text', value: child.value.slice(offset, group.index) },
            citationNode(references, punctuation, continued));
          offset = nextOffset;
          continue;
        }

        for (const { identifier, segment } of verified) {
          const index = group.index + identifier.index;
          replacement.push({ type: 'text', value: child.value.slice(offset, index) }, citationNode([segment]));
          offset = index + identifier[0].length;
        }
      }
      if (!replacement.length) return [child];
      replacement.push({ type: 'text', value: child.value.slice(offset) });
      return replacement;
    });
  }

  return tree => { if (segments.size) linkCitations(tree); };
}
