import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, BadgeCheck, BookmarkPlus, Clapperboard, ChevronDown, ExternalLink, FileDown, FolderPen, Globe, ListFilter, MoreVertical, SlidersHorizontal, Sparkles, Trash2, X } from 'lucide-react';
import Markdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import 'katex/dist/katex.min.css';
import { remarkAnswerMath } from '../lib/answerMath.js';
import { errorMessage } from '../lib/api.js';
import { formatDuration } from '../lib/video.js';
import { rehypeVideoCitations } from '../lib/videoCitations.js';
import VideoCitation from './VideoCitation.jsx';
import WordCount from './WordCount.jsx';

const localTime = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });
const answerMarkdown = {
  skipHtml: true,
  disallowedElements: ['a', 'img'],
  unwrapDisallowed: true,
  remarkPlugins: [remarkGfm, remarkAnswerMath],
  rehypePlugins: [rehypeKatex],
};
const CitationContext = createContext(null);
const answerComponents = { table: AnswerTable, 'video-citation': AnswerCitation };
const chatMenu = Symbol('chat actions');
const sourceMenu = Symbol('source options');

function AnswerTable({ children }) {
  return <div className="answer-table-scroll" role="region" aria-label="Tabla de la respuesta" tabIndex={0}>
    <table>{children}</table>
  </div>;
}

function AnswerCitation({ node }) {
  const { videoId, onSeek } = useContext(CitationContext);
  const { segments, punctuation, continued } = node.data;
  return <VideoCitation segments={segments} punctuation={punctuation} continued={continued} videoId={videoId} onSeek={onSeek} />;
}

function resizeQuestion(textarea) {
  if (!textarea.offsetWidth) return;
  const scrollTop = textarea.scrollTop;
  const borderHeight = textarea.offsetHeight - textarea.clientHeight;
  textarea.style.height = 'auto';
  textarea.style.height = `${textarea.scrollHeight + borderHeight}px`;
  textarea.scrollTop = scrollTop;
}

function RagSearch({ search, onSeek }) {
  const { query, segments } = search;
  return <div className="rag-search">
    <strong>Consulta del filtro inteligente</strong>
    <p>{query}</p>
    <details>
      <summary>Fragmentos seleccionados ({segments.length})</summary>
      {segments.length > 0 ? <ul>
        {segments.map(({ id, start, end, text }) => <li key={id}>
          <button type="button" className="secondary" onClick={() => onSeek(start)}>
            {formatDuration(start)}–{formatDuration(end)}
          </button>
          <span>{text}</span>
        </li>)}
      </ul> : <p className="muted">Sin fragmentos seleccionados.</p>}
    </details>
  </div>;
}

function Answer({ turn, videoId, onSeek }) {
  if (turn.status !== 'completed') {
    return <div className="pending-message"><span className="ai-avatar">IA</span>
      <p>{turn.status === 'pending' ? 'Generando respuesta…' : errorMessage({ code: turn.error })}</p>
    </div>;
  }
  const { start, end } = turn.range;
  const webSources = turn.web_sources ?? [];
  const legacyMixedAnswer = turn.web_answer == null && webSources.length > 0;
  return <div className="assistant-message">
    <div className="assistant-heading"><span className="ai-avatar">IA</span><strong>YT Chat</strong>
      <span className="response-range"><BadgeCheck size={13} /><span className="desktop-label">Tramo </span>{formatDuration(start)}–{formatDuration(end)}</span></div>
    <div className="answer-card">
      {turn.insufficient_evidence && <p className="answer-evidence-notice">
        {turn.citations?.length ? 'Evidencia parcial en este tramo' : 'Evidencia insuficiente en este tramo'}
      </p>}
      {!turn.answer && !turn.insufficient_evidence && <p className="muted">No se pudo verificar la respuesta del vídeo.</p>}
      {turn.answer && <div className="answer-text">
        <CitationContext value={{ videoId, onSeek }}>
          <Markdown {...answerMarkdown}
            rehypePlugins={[[rehypeVideoCitations, turn.citations, legacyMixedAnswer], ...answerMarkdown.rehypePlugins]}
            components={answerComponents}>{turn.answer}</Markdown>
        </CitationContext>
      </div>}
      {turn.web_answer && <div className="web-supplement answer-text">
        <strong>Conocimiento externo</strong>
        <Markdown {...answerMarkdown} components={answerComponents}>{turn.web_answer}</Markdown>
      </div>}
      {turn.web_answer === '' && <p className="muted">No hay fuentes web disponibles para esta respuesta.</p>}
      {webSources.length > 0 && <div className="web-sources">
        <strong>Fuentes web</strong>
        <ul>
          {webSources.map(({ url, title }) => <li key={url}>
            <a href={url} target="_blank" rel="noopener noreferrer">{title} <ExternalLink size={13} aria-hidden="true" /></a>
          </li>)}
        </ul>
      </div>}
    </div>
  </div>;
}

export default function ChatPanel({ chat, selectedRange, wordCount, turns, turnsError, loading, busy, sending, pending,
  rangeStatus, onRetry, onClear, onExport, onDeleteTurn, chatToggle, mobileNavigation, onSeek, prompts, onOpenPrompts, onSend }) {
  const [draft, setDraft] = useState('');
  const [selected, setSelected] = useState(null);
  const [preview, setPreview] = useState(false);
  const previewId = useId();
  const sourceOptionsId = useId();
  const [allowExternalKnowledge, setAllowExternalKnowledge] = useState(false);
  const [useRag, setUseRag] = useState(false);
  const [oversizedContextVersion, setOversizedContextVersion] = useState(null);
  const [openMenu, setOpenMenu] = useState(null);
  const [submittedTurn, setSubmittedTurn] = useState(null);
  const question = useRef(null);
  const messages = useRef(null);
  const latestTurn = useRef(null);
  const operation = useRef(null);
  const menuActions = useRef(null);
  const visibleTurns = sending && submittedTurn && !turns.some(turn => turn.operation_id === submittedTurn.operation_id)
    ? [...turns, submittedTurn]
    : turns;
  const lastTurn = visibleTurns.at(-1);
  const lastTurnKey = lastTurn?.operation_id ?? lastTurn?.id;
  useEffect(() => {
    if (!openMenu) return;
    function closeOnOutsidePress(event) {
      if (!menuActions.current?.contains(event.target)) setOpenMenu(null);
    }
    document.addEventListener('pointerdown', closeOnOutsidePress);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePress);
  }, [openMenu]);
  useLayoutEffect(() => { resizeQuestion(question.current); }, [draft]);
  useLayoutEffect(() => {
    const panel = messages.current;
    const turn = latestTurn.current;
    if (!turn || !panel.clientHeight) return;
    const paddingTop = parseFloat(getComputedStyle(panel).paddingTop);
    panel.scrollTop += turn.getBoundingClientRect().top - panel.getBoundingClientRect().top - paddingTop;
  }, [lastTurnKey]);
  useLayoutEffect(() => {
    const textarea = question.current;
    let questionWidth;
    const observer = new ResizeObserver(entries => {
      for (const { target, contentRect } of entries) {
        if (target === textarea && contentRect.width !== questionWidth) {
          questionWidth = contentRect.width;
          resizeQuestion(textarea);
        }
      }
    });
    observer.observe(textarea, { box: 'border-box' });
    return () => observer.disconnect();
  }, []);
  const range = selectedRange ? `${formatDuration(selectedRange.start)} – ${formatDuration(selectedRange.end)}` : 'Sin vídeo';
  const chosen = prompts.find(prompt => prompt.id === selected);
  const maxLength = chosen ? 2000 : 8000;
  const blocked = !chat || loading || Boolean(turnsError) || busy || pending || Boolean(rangeStatus);
  const canSend = !blocked && Boolean(draft.trim() || chosen) && draft.trim().length <= maxLength;
  const empty = !loading && !turnsError && !visibleTurns.length;
  const chatActionsDisabled = !chat || !turns.length || busy || pending;
  const sourceOptionsDisabled = !chat || busy || pending;
  const sourceOptionsOpen = openMenu === sourceMenu;
  const suggestRag = !useRag && !rangeStatus && oversizedContextVersion === chat?.contextVersion;
  const rangeNotice = rangeStatus && <p className="range-status muted" role="status">{rangeStatus}</p>;

  function selectPrompt(id) {
    setSelected(id);
    setPreview(false);
  }

  function closeMenu() {
    menuActions.current?.querySelector('button')?.focus();
    setOpenMenu(null);
  }

  function dismissMenuOnEscape(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeMenu();
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (!canSend) return;
    setOpenMenu(null);
    setOversizedContextVersion(null);
    const text = draft.trim();
    const signature = JSON.stringify([chat.contextVersion, chosen?.id, text, allowExternalKnowledge, useRag]);
    if (operation.current?.signature !== signature) {
      operation.current = { signature, id: crypto.randomUUID() };
    }
    const operationId = operation.current.id;
    setSubmittedTurn({
      id: operationId,
      operation_id: operationId,
      question: text,
      prompt: chosen,
      status: 'pending',
      created_at: new Date().toISOString(),
    });
    const sent = await onSend(text, chosen, operationId, allowExternalKnowledge, useRag);
    setSubmittedTurn(null);
    if (sent === 'context_too_large') {
      setOversizedContextVersion(chat.contextVersion);
      return;
    }
    if (sent) {
      operation.current = null;
      if (sent !== 'retry') setDraft('');
    }
  }

  return <div id="chat-panel" className="chat-panel">
    {chatToggle && <div className="chat-toggle-overlay">{chatToggle}</div>}
    <section ref={messages} id="chat-messages" className="messages" aria-label="Conversación" aria-live="polite">
      {!empty && rangeNotice}
      {loading && <div className="chat-empty"><p>Cargando conversación…</p></div>}
      {turnsError && <div className="chat-empty"><p role="alert">{turnsError}</p><button className="secondary" onClick={onRetry}>Reintentar</button></div>}
      {empty && <div className="chat-empty"><div className="empty-icon"><ListFilter size={26} /></div>
        <h3>{chat ? 'Elige un tramo y empieza a preguntar' : 'Todo empieza con un vídeo'}</h3>
        {rangeNotice}
      </div>}
      {visibleTurns.map(turn => <div className="turn" key={turn.operation_id ?? turn.id} ref={turn === lastTurn ? latestTurn : null}>
        <div className="user-message">
          <div className="message-meta">
            <span>Tú · <time dateTime={turn.created_at}>{localTime.format(new Date(turn.created_at))}</time></span>
            <div className="turn-actions" ref={openMenu === turn.id ? menuActions : null}
              onKeyDown={openMenu === turn.id ? dismissMenuOnEscape : undefined}>
              <button className="icon-button" type="button" disabled={busy} aria-label="Opciones del mensaje"
                title="Opciones del mensaje" aria-expanded={openMenu === turn.id}
                onClick={() => setOpenMenu(current => current === turn.id ? null : turn.id)}>
                <MoreVertical size={17} aria-hidden="true" />
              </button>
              {openMenu === turn.id && <div className="dropdown turn-dropdown">
                <button type="button" onClick={() => {
                  closeMenu();
                  onOpenPrompts(selectPrompt, [turn.prompt?.instructions, turn.question].filter(Boolean).join('\n\n'));
                }}><BookmarkPlus size={15} aria-hidden="true" />Añadir a mis prompts</button>
                <button type="button" className="danger" disabled={busy || pending} onClick={() => {
                  closeMenu();
                  onDeleteTurn(turn.id);
                }}><Trash2 size={15} aria-hidden="true" />Eliminar pregunta y respuesta</button>
              </div>}
            </div>
          </div>
          <div className="question-bubble">{turn.prompt && <details className="message-prompt"><summary>{turn.prompt.title}</summary><p>{turn.prompt.instructions}</p></details>}
            {turn.question || <span className="muted">Usar instrucciones del prompt</span>}</div>
          {turn.rag_search && <RagSearch search={turn.rag_search} onSeek={onSeek} />}
        </div>
        <Answer turn={turn} videoId={chat?.videoId} onSeek={onSeek} />
      </div>)}
    </section>
    <div className="composer">
      <div className="composer-controls">
        {mobileNavigation}
        <div className="composer-actions">
          <button className="secondary prompts-button" type="button" aria-label="Mis prompts" title="Mis prompts"
            disabled={busy} onClick={() => onOpenPrompts(selectPrompt)}>
            <FolderPen size={18} aria-hidden="true" />
            <span className="desktop-label">Mis prompts</span>
            <span className="composer-compact-label">Prompts</span>
            <ChevronDown className="desktop-label" size={13} aria-hidden="true" />
          </button>
          <div className="source-options" ref={sourceOptionsOpen ? menuActions : null}
            onKeyDown={sourceOptionsOpen ? dismissMenuOnEscape : undefined}>
            <button className="secondary source-options-button" type="button" aria-label="Opciones de fuentes"
              aria-expanded={sourceOptionsOpen} aria-controls={sourceOptionsId} title="Opciones de fuentes"
              data-active={allowExternalKnowledge || useRag} disabled={sourceOptionsDisabled}
              onClick={() => setOpenMenu(current => current === sourceMenu ? null : sourceMenu)}>
              <SlidersHorizontal size={18} aria-hidden="true" />
            </button>
            <div className="source-options-panel" id={sourceOptionsId} role="group" aria-label="Fuentes de la respuesta">
              <button className="secondary switch-button" type="button" role="switch" aria-checked={allowExternalKnowledge}
                aria-label="Búsqueda web" title="Buscar en internet con cada pregunta"
                disabled={sourceOptionsDisabled} onClick={() => setAllowExternalKnowledge(value => !value)}>
                <Globe size={16} aria-hidden="true" />
                <span>Búsqueda web</span>
                <span className="source-option-indicator" aria-hidden="true" />
              </button>
              <button className="secondary switch-button" type="button" role="switch" aria-checked={useRag}
                aria-label="Filtro inteligente" title="Seleccionar los subtítulos más relevantes del tramo para cada pregunta"
                disabled={sourceOptionsDisabled} onClick={() => setUseRag(value => !value)}>
                <Sparkles size={16} aria-hidden="true" />
                <span>Filtro inteligente</span>
                <span className="source-option-indicator" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="chat-actions" ref={openMenu === chatMenu ? menuActions : null}
            onKeyDown={openMenu === chatMenu ? dismissMenuOnEscape : undefined}>
            <button className="secondary chat-options-button" type="button" aria-label="Opciones del chat"
              title="Opciones del chat" aria-expanded={openMenu === chatMenu} disabled={chatActionsDisabled}
              onClick={() => setOpenMenu(current => current === chatMenu ? null : chatMenu)}>
              <MoreVertical size={18} aria-hidden="true" />
            </button>
            {openMenu === chatMenu && <div className="dropdown chat-dropdown">
              <button type="button" disabled={chatActionsDisabled} onClick={() => {
                closeMenu();
                onExport();
              }}><FileDown size={15} aria-hidden="true" />Exportar a Markdown</button>
              <button type="button" className="danger" disabled={chatActionsDisabled} onClick={() => {
                closeMenu();
                onClear();
              }}><Trash2 size={15} aria-hidden="true" />Limpiar chat</button>
            </div>}
          </div>
        </div>
        <div className="composer-context">
          <div className="composer-range">
            <span className="composer-range-label">
              <Clapperboard size={14} aria-hidden="true" />
              <span className="composer-range-caption">Tramo</span>
            </span>
            <span className="composer-range-details">
              <strong>{range}</strong>
              {selectedRange && <span className="composer-word-count" title="Número de palabras en los subtítulos completos del tramo">
                Palabras <WordCount {...wordCount} />
              </span>}
            </span>
          </div>
          {draft.trim() && <button className="text-button" type="button" disabled={busy} aria-label="Guardar borrador como prompt"
            title="Guardar borrador como prompt" onClick={() => onOpenPrompts(selectPrompt, draft)}><BookmarkPlus size={16} aria-hidden="true" /></button>}
        </div>
      </div>
      {chosen && <div className="selected-prompt">
        <div className="selected-prompt-chip">
          <button className="text-button selected-prompt-toggle" type="button" title={chosen.title}
            aria-expanded={preview} aria-controls={previewId} onClick={() => setPreview(open => !open)}>
            <BookmarkPlus size={14} aria-hidden="true" /><span>{chosen.title}</span><ChevronDown size={13} aria-hidden="true" />
          </button>
          <button className="icon-button selected-prompt-remove" type="button" disabled={busy}
            aria-label="Quitar prompt seleccionado" title="Quitar prompt seleccionado" onClick={() => selectPrompt(null)}><X size={15} aria-hidden="true" /></button>
        </div>
        <p id={previewId} hidden={!preview}>{chosen.instructions}</p>
      </div>}
      {suggestRag && <p className="field-error context-limit-warning" role="alert">
        El contexto de la pregunta supera el límite. El filtro inteligente usa solo los subtítulos más relevantes del tramo.{' '}
        <button className="text-button" type="button" disabled={sourceOptionsDisabled} onClick={() => {
          setUseRag(true);
          setOversizedContextVersion(null);
          question.current?.focus();
        }}>Activar filtro inteligente</button>
      </p>}
      {draft.trim().length > maxLength && <p className="field-error" role="alert">Reduce el texto a {maxLength} caracteres.</p>}
      <form className="question-form" onSubmit={submit}>
        <label className="sr-only" htmlFor="question">Pregunta sobre el tramo seleccionado</label>
        <textarea ref={question} id="question" rows="1" value={draft} maxLength={maxLength} onChange={event => setDraft(event.target.value)}
          placeholder={chosen ? 'Indicación adicional (opcional)…' : 'Pregunta sobre el tramo seleccionado…'} disabled={!chat || busy}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(event); } }} />
        <button className="primary send-button" type="submit" aria-label="Enviar" title="Enviar" disabled={!canSend}><ArrowUp size={17} aria-hidden="true" /></button>
      </form>
    </div>
  </div>;
}
