import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Play } from 'lucide-react';
import { formatDuration } from '../lib/video.js';

const viewportMargin = 12;

function citationHref(videoId, seconds) {
  return `https://www.youtube.com/watch?v=${videoId}&t=${Math.floor(seconds)}s`;
}

function CitationTime({ seconds }) {
  return <span className="citation-preview-time">
    <span className="citation-preview-icon"><Play size={9} fill="currentColor" aria-hidden="true" /></span>
    {formatDuration(seconds)}
  </span>;
}

function CitationList({ segments, videoId, onSeek, id, className }) {
  return <span id={id} className={`citation-list ${className}`} role="list" aria-label="Subtítulos citados">
    {segments.map(segment => <span role="listitem" key={segment.id}>
      <a className="citation-list-link" href={citationHref(videoId, segment.start)}
        onClick={event => onSeek(event, segment.start)}>
        <CitationTime seconds={segment.start} />
        {segment.text && <q>{segment.text}</q>}
      </a>
    </span>)}
  </span>;
}

export default function VideoCitation({ segments, punctuation, continued, videoId, onSeek }) {
  const contentId = useId();
  const trigger = useRef(null);
  const preview = useRef(null);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [{ start: seconds, text: subtitle }] = segments;
  const grouped = segments.length > 1;
  const punctuationAfterList = expanded && continued;
  const canPreview = !expanded && (grouped || Boolean(subtitle));
  const time = formatDuration(seconds);
  const href = citationHref(videoId, seconds);

  useLayoutEffect(() => {
    if (!open) return;
    const link = trigger.current;
    const reference = link.closest('.citation-reference');
    const card = preview.current;
    const messages = link.closest('.messages');

    function positionPreview() {
      const anchor = link.getBoundingClientRect();
      const scrollArea = messages.getBoundingClientRect();
      if (anchor.bottom <= scrollArea.top || anchor.top >= scrollArea.bottom) {
        setOpen(false);
        return;
      }
      const { clientWidth, clientHeight } = document.documentElement;
      const width = card.offsetWidth;
      const height = card.offsetHeight;
      const center = anchor.left + anchor.width / 2;
      const left = Math.max(viewportMargin, Math.min(center - width / 2, clientWidth - width - viewportMargin));
      const above = anchor.bottom + height > clientHeight - viewportMargin && anchor.top > clientHeight - anchor.bottom;
      const top = above ? anchor.top - height : anchor.bottom;
      card.dataset.placement = above ? 'above' : 'below';
      card.style.left = `${left}px`;
      card.style.top = `${Math.max(viewportMargin, Math.min(top, clientHeight - height - viewportMargin))}px`;
      card.style.setProperty('--citation-arrow-left', `${center - left}px`);
    }

    function dismissOutside(event) {
      if (!reference.contains(event.target)) setOpen(false);
    }

    function dismissOnEscape(event) {
      if (event.key !== 'Escape') return;
      if (card.contains(document.activeElement)) link.focus();
      setOpen(false);
    }

    positionPreview();
    const observer = new ResizeObserver(positionPreview);
    observer.observe(messages);
    observer.observe(card);
    messages.addEventListener('scroll', positionPreview);
    window.addEventListener('resize', positionPreview);
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      observer.disconnect();
      messages.removeEventListener('scroll', positionPreview);
      window.removeEventListener('resize', positionPreview);
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [open]);

  function seek(event, targetSeconds) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (open && event.currentTarget !== trigger.current && event.currentTarget.matches(':focus-visible')) {
      trigger.current.focus();
    }
    setOpen(false);
    onSeek(targetSeconds);
  }

  function toggleExpanded(event) {
    if (event.currentTarget !== trigger.current) trigger.current.focus();
    setOpen(false);
    setExpanded(value => !value);
  }

  function previewOnFocus(event) {
    if (canPreview && event.currentTarget.matches(':focus-visible')) setOpen(true);
  }

  return <span className="citation-reference"
    onPointerEnter={event => { if (canPreview && event.pointerType === 'mouse') setOpen(true); }}
    onPointerLeave={event => {
      if (event.pointerType === 'mouse' && !event.currentTarget.querySelector(':focus-visible')) setOpen(false);
    }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    {grouped ? <span className="citation-group-label">
      <button ref={trigger} className="citation-group-trigger" type="button" aria-expanded={expanded}
        aria-controls={expanded ? contentId : undefined} aria-label={`${segments.length} citas de subtítulos desde ${time}`}
        onFocus={previewOnFocus} onClick={toggleExpanded}>
        <Play size={12} fill="currentColor" aria-hidden="true" />
        <span>{time}</span>
        <span className="citation-group-count" aria-hidden="true">· +{segments.length - 1}</span>
        <ChevronDown className="citation-group-chevron" size={13} aria-hidden="true" />
      </button>
      {!punctuationAfterList && punctuation}
    </span> : <a ref={trigger} className="video-citation" href={href} aria-label={`Saltar a ${time} en el vídeo`}
      aria-describedby={open ? contentId : undefined}
      onFocus={previewOnFocus} onClick={event => seek(event, seconds)}>{time}</a>}
    {expanded && <CitationList id={contentId} className="citation-list-expanded" segments={segments}
      videoId={videoId} onSeek={seek} />}
    {punctuationAfterList && punctuation}
    {open && <span ref={preview} className="citation-preview">
      <span className="citation-preview-card">
        {grouped ? <>
          <span className="citation-preview-heading">
            <span>Subtítulos</span><span className="citation-preview-count">{segments.length} citas</span>
          </span>
          <CitationList className="citation-list-preview" segments={segments} videoId={videoId} onSeek={seek} />
          <button type="button" className="citation-preview-action citation-preview-expand" onClick={toggleExpanded}>
            Expandir citas <ChevronDown size={14} aria-hidden="true" />
          </button>
        </> : <>
          <span className="citation-preview-heading">
            <CitationTime seconds={seconds} />
            <span>Subtítulos</span>
          </span>
          <q id={contentId} className="citation-preview-excerpt">{subtitle}</q>
          <a className="citation-preview-action" href={href} onClick={event => seek(event, seconds)}>Ir al momento del vídeo</a>
        </>}
      </span>
    </span>}
  </span>;
}
