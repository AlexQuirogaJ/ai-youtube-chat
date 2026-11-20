import { ChevronDown } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function DescriptionLink({ href, children }) {
  if (!href) return children;
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

export default function VideoDescription({ description }) {
  return <details className="video-description">
    <summary>Descripción <ChevronDown size={14} aria-hidden="true" /></summary>
    <div className="video-description-content">
      <Markdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={['img']}
        urlTransform={url => /^(?:https?:\/\/|mailto:)/i.test(url) ? url : undefined}
        components={{ a: DescriptionLink }}>
        {description}
      </Markdown>
    </div>
  </details>;
}
