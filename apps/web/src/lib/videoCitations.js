import { formatDuration } from './video.js';

const citationGroup = /\[\d+(?:\s*,\s*\d+)*\]/g;
const literalElements = new Set(['a', 'code', 'pre']);

export function rehypeVideoCitations(citations, hide = false) {
  const starts = new Map(citations.map(({ id, start }) => [String(id), start]));

  function linkCitations(node) {
    if (literalElements.has(node.tagName)) return;
    node.children = node.children.flatMap(child => {
      if (child.type === 'element') linkCitations(child);
      if (child.type !== 'text') return [child];

      if (hide) {
        child.value = child.value.replace(/[ \t]*\[\d+(?:\s*,\s*\d+)*\]/g, group =>
          [...group.matchAll(/\d+/g)].every(([id]) => starts.has(id)) ? '' : group);
        return [child];
      }

      const replacement = [];
      let offset = 0;
      for (const group of child.value.matchAll(citationGroup)) {
        for (const identifier of group[0].matchAll(/\d+/g)) {
          const seconds = starts.get(identifier[0]);
          if (!Number.isFinite(seconds) || seconds < 0) continue;

          const index = group.index + identifier.index;
          replacement.push({ type: 'text', value: child.value.slice(offset, index) }, {
            type: 'element',
            tagName: 'video-citation',
            properties: { 'data-seconds': seconds },
            children: [{ type: 'text', value: formatDuration(seconds) }],
          });
          offset = index + identifier[0].length;
        }
      }
      if (!replacement.length) return [child];
      replacement.push({ type: 'text', value: child.value.slice(offset) });
      return replacement;
    });
  }

  return tree => { if (starts.size) linkCitations(tree); };
}
