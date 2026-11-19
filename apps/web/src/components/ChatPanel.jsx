import { useEffect, useRef, useState } from 'react';
import { Trash2, PanelRightClose, BookmarkPlus, FolderPen, ChevronDown, ArrowUp, ExternalLink, Play, CheckCircle2, BadgeCheck, ListFilter, X } from 'lucide-react';
import { evidence } from '../data/demo.js';
import { formatTime } from '../lib/video.js';

function ExampleAnswer({ onSeek }) {
  return <div className="answer-card"><p>En el tramo seleccionado recomienda tres libros:</p><ul>
    <li><strong>La ciudad de las dos lunas:</strong> lo destaca por su ambientación y por cómo presenta una sociedad que vive en dos mundos.</li>
    <li><strong>El archivo de las estrellas:</strong> lo recomienda por el misterio que conecta los viajes espaciales y los recuerdos de sus protagonistas.</li>
    <li><strong>Después del último sol:</strong> lo propone para quienes buscan una historia breve y centrada en los personajes.</li>
  </ul><p className="answer-summary">En conjunto, las recomendaciones del canal combinan exploración de mundos, misterio y una lectura más íntima. Este resumen recoge únicamente el bloque de ciencia ficción seleccionado.</p>
    <div className="evidence"><div className="evidence-heading"><span>❞ Evidencias verificadas en los subtítulos</span><small>Haz clic en la marca para saltar</small></div>
      {evidence.map(item => <button className="evidence-card" key={item.time} onClick={() => onSeek(item.time)} aria-label={`Saltar a ${formatTime(item.time)}: ${item.quote}`}><span className="timestamp"><Play size={11} />{formatTime(item.time)}</span><q>{item.quote}</q><ExternalLink className="evidence-external" size={15} /></button>)}
    </div><div className="answer-footer"><span><CheckCircle2 size={13} />Solo incluye títulos y motivos afirmados en los subtítulos del tramo.</span><small>Sin fuentes externas</small></div>
  </div>;
}

export default function ChatPanel({ chat, onClear, onHide, onSeek, onSavePrompt, prompts, onManagePrompts, onSend }) {
  const [draft, setDraft] = useState('');
  const [selected, setSelected] = useState(null);
  const [preview, setPreview] = useState(false);
  const bottom = useRef(null);
  const previousCount = useRef(chat?.messages.length || 0);
  useEffect(() => {
    if ((chat?.messages.length || 0) > previousCount.current) bottom.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    previousCount.current = chat?.messages.length || 0;
  }, [chat?.messages.length]);
  const range = chat?.demo ? `${formatTime(chat.start)} – ${formatTime(chat.end)}` : chat ? 'Sin subtítulos' : 'Sin vídeo';
  const chosen = prompts.find(prompt => prompt.id === selected);
  function savePrompt(text) { onSavePrompt(text, id => setSelected(id)); }
  function submit(event) {
    event.preventDefault();
    if (!chat?.demo || (!draft.trim() && !chosen)) return;
    onSend(draft.trim(), chosen);
    setDraft('');
  }
  return <section className="chat-panel" aria-label="Conversación">
    <div className="chat-heading"><div><h2>{chat?.id === 'scifi' ? 'Recomendaciones de ciencia ficción' : chat?.title || 'Tu próxima conversación'}</h2><p>Rango activo: <span className="badge">◷ {range}</span></p></div><div className="chat-actions"><button className="secondary" onClick={onClear} disabled={!chat?.messages.length}><Trash2 size={15} /><span>Limpiar chat</span></button><button className="secondary" onClick={onHide}><PanelRightClose size={16} /><span>Ocultar panel</span></button></div></div>
    <div className="messages" aria-live="polite">
      {!chat?.messages.length && <div className="chat-empty"><div className="empty-icon"><ListFilter size={26} /></div><h3>{chat ? 'Elige un tramo y empieza a preguntar' : 'Todo empieza con un vídeo'}</h3><p>{chat?.demo ? 'Escribe una pregunta o elige uno de tus prompts personales.' : 'Conecta el backend para obtener subtítulos y conversar sobre el vídeo.'}</p></div>}
      {chat?.messages.map(message => <div className="turn" key={message.id}><div className="user-message"><div className="message-meta">Tú · {message.time}</div><div className="question-bubble">{message.prompt && <details className="message-prompt"><summary>{message.prompt.title}</summary><p>{message.prompt.instructions}</p></details>}{message.text || <span className="muted">Usar instrucciones del prompt</span>}</div><button className="text-button save-message" onClick={() => savePrompt([message.prompt?.instructions, message.text].filter(Boolean).join('\n\n'))}><BookmarkPlus size={14} />Añadir a mis prompts</button></div>
        {message.example ? <div className="assistant-message"><div className="assistant-heading"><span className="ai-avatar">IA</span><strong>YT Chat</strong><span>·</span><span className="response-range"><BadgeCheck size={13} /><span className="desktop-label">Respondido con el tramo </span>{formatTime(message.start)}–{formatTime(message.end)}</span><time>{message.time}</time></div><ExampleAnswer onSeek={onSeek} /></div> : <div className="pending-message"><span className="ai-avatar">IA</span><p>Pregunta guardada localmente con el tramo {formatTime(message.start)}–{formatTime(message.end)}. La generación de respuestas estará disponible al conectar el backend.</p></div>}
      </div>)}<div ref={bottom} />
    </div>
    <div className="composer"><div className="composer-toolbar"><button className="secondary prompts-button" onClick={() => onManagePrompts(id => setSelected(id))}><FolderPen size={16} />Mis prompts<ChevronDown size={13} /></button><span className="composer-range"><ListFilter size={13} />Tramo: <strong>{range}</strong></span><span className="enter-hint">Enter para enviar</span>{draft.trim() && <button className="text-button compact-save" aria-label="Guardar borrador como prompt" onClick={() => savePrompt(draft)}><BookmarkPlus size={16} /></button>}</div>
      {chosen && <div className="selected-prompt"><div><button className="text-button" onClick={() => setPreview(!preview)} aria-expanded={preview}><BookmarkPlus size={14} />{chosen.title}<ChevronDown size={13} /></button><button className="icon-button" aria-label="Quitar prompt seleccionado" onClick={() => { setSelected(null); setPreview(false); }}><X size={16} /></button></div>{preview && <p>{chosen.instructions}</p>}</div>}
      <form className="question-form" onSubmit={submit}><label className="sr-only" htmlFor="question">Pregunta sobre el tramo seleccionado</label><textarea id="question" rows="1" value={draft} onChange={event => setDraft(event.target.value)} placeholder={chosen ? 'Indicación adicional (opcional)…' : 'Pregunta sobre el tramo seleccionado…'} disabled={!chat?.demo} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(event); } }} /><button className="text-button save-draft" type="button" disabled={!draft.trim()} onClick={() => savePrompt(draft)}><BookmarkPlus size={15} />Guardar prompt</button><button className="primary send-button" type="submit" disabled={!chat?.demo || (!draft.trim() && !chosen)}>Enviar <ArrowUp size={17} /></button></form>
    </div>
  </section>;
}
