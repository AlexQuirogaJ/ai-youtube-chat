import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, BadgeCheck, BookmarkPlus, ChevronDown, ExternalLink, FolderPen, ListFilter, Play, ToggleLeft, ToggleRight, Trash2, X } from 'lucide-react';
import Markdown from 'react-markdown';
import { errorMessage } from '../lib/api.js';
import { formatTime, subtitleTrackLabel } from '../lib/video.js';
import { rehypeVideoCitations } from '../lib/videoCitations.js';

const localTime = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });

function resizeQuestion(textarea) {
  if (!textarea.offsetWidth) return;
  const scrollTop = textarea.scrollTop;
  const borderHeight = textarea.offsetHeight - textarea.clientHeight;
  textarea.style.height = 'auto';
  textarea.style.height = `${textarea.scrollHeight + borderHeight}px`;
  textarea.scrollTop = scrollTop;
}

function Answer({ turn, videoId, onSeek }) {
  if (turn.status !== 'completed') {
    return <div className="pending-message"><span className="ai-avatar">IA</span>
      <p>{turn.status === 'pending' ? 'Generando respuesta…' : errorMessage({ code: turn.error })}</p>
    </div>;
  }
  const { start, end } = turn.range;
  return <div className="assistant-message">
    <div className="assistant-heading"><span className="ai-avatar">IA</span><strong>YT Chat</strong>
      <span className="response-range"><BadgeCheck size={13} /><span className="desktop-label">Tramo </span>{formatTime(start)}–{formatTime(end)}</span></div>
    <div className="answer-card">
      {turn.citations.length > 0 && <details className="evidence">
        <summary className="evidence-heading">
          Evidencias en los subtítulos ({turn.citations.length})
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        {turn.language && <p className="muted evidence-track">{subtitleTrackLabel(turn.language, turn.subtitle_kind)}</p>}
        {turn.citations.map(segment => <button className="evidence-card" type="button" key={segment.id} onClick={() => onSeek(segment.start)}>
          <span className="timestamp"><Play size={11} />{formatTime(segment.start)}</span><q>{segment.text}</q><ExternalLink className="evidence-external" size={15} />
        </button>)}
      </details>}
      {turn.insufficient_evidence && <p className="muted">Evidencia insuficiente en este tramo</p>}
      <div className="answer-text">
        <Markdown skipHtml disallowedElements={['a', 'img']} unwrapDisallowed
          rehypePlugins={[[rehypeVideoCitations, turn.citations]]}
          components={{ 'video-citation': ({ 'data-seconds': seconds, children }) => (
            <a className="video-citation" href={`https://www.youtube.com/watch?v=${videoId}&t=${Math.floor(seconds)}s`}
              aria-label={`Saltar a ${formatTime(seconds)} en el vídeo`} onClick={event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                onSeek(seconds);
              }}>{children}</a>
          ) }}>{turn.answer}</Markdown>
      </div>
    </div>
  </div>;
}

export default function ChatPanel({ chat, turns, turnsError, loading, busy, sending, pending, rangeStatus, onRetry, onClear, hidden, chatToggle, onSeek, prompts, onOpenPrompts, onSend }) {
  const [draft, setDraft] = useState('');
  const [selected, setSelected] = useState(null);
  const [preview, setPreview] = useState(false);
  const [allowExternalKnowledge, setAllowExternalKnowledge] = useState(false);
  const panel = useRef(null);
  const composer = useRef(null);
  const question = useRef(null);
  const bottom = useRef(null);
  const operation = useRef(null);
  const lastTurn = turns.at(-1);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }); }, [lastTurn?.id, lastTurn?.status, sending]);
  useLayoutEffect(() => { resizeQuestion(question.current); }, [draft]);
  useLayoutEffect(() => {
    const textarea = question.current;
    const panelElement = panel.current;
    const composerElement = composer.current;
    let questionWidth;
    const observer = new ResizeObserver(entries => {
      for (const { target, contentRect } of entries) {
        if (target === textarea && contentRect.width !== questionWidth) {
          questionWidth = contentRect.width;
          resizeQuestion(textarea);
        }
      }
      panelElement.style.setProperty('--composer-height', `${composerElement.offsetHeight}px`);
    });
    observer.observe(textarea, { box: 'border-box' });
    observer.observe(composerElement, { box: 'border-box' });
    return () => observer.disconnect();
  }, []);
  const range = chat ? `${formatTime(chat.start)} – ${formatTime(chat.end)}` : 'Sin vídeo';
  const chosen = prompts.find(prompt => prompt.id === selected);
  const maxLength = chosen ? 2000 : 8000;
  const blocked = !chat || loading || Boolean(turnsError) || busy || pending || Boolean(rangeStatus);
  const canSend = !blocked && Boolean(draft.trim() || chosen) && draft.trim().length <= maxLength;
  const empty = !loading && !turnsError && !turns.length;
  const rangeNotice = rangeStatus && <p className="range-status muted" role="status">{rangeStatus}</p>;

  async function submit(event) {
    event.preventDefault();
    if (!canSend) return;
    const signature = JSON.stringify([chat.contextVersion, chosen?.id, draft.trim(), allowExternalKnowledge]);
    if (operation.current?.signature !== signature) {
      operation.current = { signature, id: crypto.randomUUID() };
    }
    if (await onSend(draft.trim(), chosen, operation.current.id, allowExternalKnowledge)) {
      operation.current = null;
      setDraft('');
    }
  }

  return <section ref={panel} id="chat-panel" className="chat-panel" aria-label="Conversación" hidden={hidden}>
    {chatToggle && <div className="chat-toggle-overlay">{chatToggle}</div>}
    <div className="messages" aria-live="polite">
      {!empty && rangeNotice}
      {loading && <div className="chat-empty"><p>Cargando conversación…</p></div>}
      {turnsError && <div className="chat-empty"><p role="alert">{turnsError}</p><button className="secondary" onClick={onRetry}>Reintentar</button></div>}
      {empty && <div className="chat-empty"><div className="empty-icon"><ListFilter size={26} /></div>
        <h3>{chat ? 'Elige un tramo y empieza a preguntar' : 'Todo empieza con un vídeo'}</h3>
        {rangeNotice}
      </div>}
      {turns.map(turn => <div className="turn" key={turn.id}>
        <div className="user-message">
          <div className="message-meta">
            <span>Tú · <time dateTime={turn.created_at}>{localTime.format(new Date(turn.created_at))}</time></span>
            <button className="icon-button save-message" type="button" disabled={busy}
              aria-label="Añadir a mis prompts" title="Añadir a mis prompts"
              onClick={() => onOpenPrompts(setSelected, [turn.prompt?.instructions, turn.question].filter(Boolean).join('\n\n'))}>
              <BookmarkPlus size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="question-bubble">{turn.prompt && <details className="message-prompt"><summary>{turn.prompt.title}</summary><p>{turn.prompt.instructions}</p></details>}
            {turn.question || <span className="muted">Usar instrucciones del prompt</span>}</div>
        </div>
        <Answer turn={turn} videoId={chat?.videoId} onSeek={onSeek} />
      </div>)}
      {sending && <div className="pending-message" role="status"><span className="ai-avatar">IA</span><p>Generando respuesta…</p></div>}
      <div ref={bottom} />
    </div>
    <div ref={composer} className="composer">
      <div className="composer-toolbar">
        <button className="secondary prompts-button" disabled={busy} onClick={() => onOpenPrompts(setSelected)}><FolderPen size={16} />Mis prompts<ChevronDown size={13} /></button>
        <button className="secondary switch-button" type="button" role="switch" aria-checked={allowExternalKnowledge}
          title="Permitir que el modelo complemente los subtítulos con su conocimiento general"
          disabled={!chat || busy || pending} onClick={() => setAllowExternalKnowledge(value => !value)}>
          {allowExternalKnowledge ? <ToggleRight size={17} aria-hidden="true" /> : <ToggleLeft size={17} aria-hidden="true" />}
          Conocimiento externo
        </button>
        <button className="secondary clear-chat-button" type="button" onClick={onClear} disabled={!turns.length || busy || pending}><Trash2 size={15} />Limpiar chat</button>
        <span className="composer-range"><ListFilter size={13} />Tramo <strong>{range}</strong></span>
        {draft.trim() && <button className="text-button compact-save" disabled={busy} aria-label="Guardar borrador como prompt" onClick={() => onOpenPrompts(setSelected, draft)}><BookmarkPlus size={16} /></button>}
      </div>
      {chosen && <div className="selected-prompt"><div><button className="text-button" onClick={() => setPreview(!preview)} aria-expanded={preview}><BookmarkPlus size={14} />{chosen.title}<ChevronDown size={13} /></button>
        <button className="icon-button" disabled={busy} aria-label="Quitar prompt seleccionado" onClick={() => { setSelected(null); setPreview(false); }}><X size={16} /></button></div>{preview && <p>{chosen.instructions}</p>}</div>}
      {draft.trim().length > maxLength && <p className="field-error" role="alert">Reduce el texto a {maxLength} caracteres.</p>}
      <form className="question-form" onSubmit={submit}>
        <label className="sr-only" htmlFor="question">Pregunta sobre el tramo seleccionado</label>
        <textarea ref={question} id="question" rows="1" value={draft} maxLength={maxLength} onChange={event => setDraft(event.target.value)}
          placeholder={chosen ? 'Indicación adicional (opcional)…' : 'Pregunta sobre el tramo seleccionado…'} disabled={!chat || busy}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(event); } }} />
        <button className="text-button save-draft" type="button" disabled={busy || !draft.trim()} onClick={() => onOpenPrompts(setSelected, draft)}><BookmarkPlus size={15} />Guardar prompt</button>
        <button className="primary send-button" type="submit" disabled={!canSend}>Enviar <ArrowUp size={17} /></button>
      </form>
    </div>
  </section>;
}
