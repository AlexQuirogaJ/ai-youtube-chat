import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Download, ExternalLink, FileText, Info, Link, Play, RotateCcw, SlidersHorizontal, Tag } from 'lucide-react';
import YouTubePlayer from './YouTubePlayer.jsx';
import { errorMessage } from '../lib/api.js';
import { formatTime, parseTime, subtitleLanguageCode, subtitleTrackLabel } from '../lib/video.js';

function TimeField({ label, value, min, max, step, onChange, disabled }) {
  const id = useId();
  const [edit, setEdit] = useState(null);
  const draft = edit?.original === value ? edit : null;
  if (edit && !draft) setEdit(null);

  function commit() {
    if (!draft) return;
    const seconds = parseTime(draft.text.trim());
    const valid = seconds !== null && onChange(seconds);
    setEdit(valid ? null : { ...draft, error: true });
  }

  function adjust(seconds) {
    const next = Math.max(min, Math.min(max, value + seconds));
    if (next !== value) onChange(next);
    setEdit(null);
  }

  return <div className="time-field">
    <label htmlFor={id}>{label}</label>
    <div className="time-spinner">
      <input id={id} disabled={disabled} aria-invalid={draft?.error} aria-label={`${label} del tramo (minutos:segundos)`}
        value={draft?.text ?? formatTime(value)}
        onChange={event => setEdit({ original: value, text: event.target.value })} onBlur={commit}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            adjust(event.key === 'ArrowUp' ? step : -step);
          }
        }} />
      <div className="time-spinner-buttons">
        <button type="button" aria-label={`Aumentar ${label.toLowerCase()} ${step} segundos`}
          disabled={disabled || value >= max} onClick={() => adjust(step)}><ChevronUp size={14} aria-hidden="true" /></button>
        <button type="button" aria-label={`Reducir ${label.toLowerCase()} ${step} segundos`}
          disabled={disabled || value <= min} onClick={() => adjust(-step)}><ChevronDown size={14} aria-hidden="true" /></button>
      </div>
    </div>
    {draft?.error && <small role="alert">Revisa el tiempo (mm:ss).</small>}
  </div>;
}

function RangePanel({ chat, draft, error, onRange, onRetry, disabled, playbackTime }) {
  const stepId = useId();
  const [step, setStep] = useState(10);
  const [stepInput, setStepInput] = useState(null);
  const { duration } = chat;
  const { start, end } = draft ?? chat;
  function updateTime(side, value) {
    if (value < 0 || value > duration || (side === 'start' ? value >= end : value <= start)) return false;
    onRange(side === 'start' ? value : start, side === 'end' ? value : end);
    return true;
  }
  const length = Math.min(1, duration);
  const maxStart = Math.max(0, end - length);
  const minEnd = Math.min(duration, start + length);
  const playbackPosition = playbackTime === null ? null : Math.min(1, playbackTime / duration);

  return <div className="range-card">
    <div className="range-heading">
      <h2><InfoTooltip placement="start" content="Cada pregunta usa los subtítulos del tramo seleccionado. Los cambios se guardan automáticamente.">
        <SlidersHorizontal size={19} aria-hidden="true" />Tramo para las próximas preguntas
      </InfoTooltip></h2>
      <button className="text-button" type="button" disabled={disabled} onClick={() => onRange(0, duration)}><RotateCcw size={14} />Todo el vídeo</button>
    </div>
    <div className="dual-range" style={{ '--start': `${start / duration * 100}%`, '--end': `${end / duration * 100}%` }}>
      <div className="range-track" aria-hidden="true">
        {playbackPosition !== null && <span className="range-playhead" style={{ '--playback-position': playbackPosition }} />}
      </div>
      <input type="range" aria-label="Inicio del tramo" min="0" max={duration} step="any" value={start} disabled={disabled}
        onChange={event => updateTime('start', Math.max(0, Math.min(Math.round(Number(event.target.value)), maxStart)))} />
      <input type="range" aria-label="Fin del tramo" min="0" max={duration} step="any" value={end} disabled={disabled}
        onChange={event => updateTime('end', Math.min(duration, Math.max(Math.round(Number(event.target.value)), minEnd)))} />
    </div>
    <div className="range-fields">
      <div className="time-field range-step">
        <label htmlFor={stepId}>Paso (s)</label>
        <input id={stepId} type="number" min="1" step="1" value={stepInput ?? step} disabled={disabled}
          onChange={event => {
            const { value, valueAsNumber } = event.currentTarget;
            setStepInput(value);
            if (Number.isSafeInteger(valueAsNumber) && valueAsNumber >= 1) setStep(valueAsNumber);
          }} onBlur={() => setStepInput(null)} />
      </div>
      <TimeField label="Inicio" value={start} min={0} max={maxStart} step={step}
        disabled={disabled} onChange={value => updateTime('start', value)} />
      <div className="range-value current-time" title="Posición actual del vídeo"><span>Actual</span><strong className="badge">
        {playbackTime === null ? '—' : formatTime(playbackTime)}
      </strong></div>
      <TimeField label="Fin" value={end} min={minEnd} max={duration} step={step}
        disabled={disabled} onChange={value => updateTime('end', value)} />
      <div className="range-value"><span>Duración</span><strong className="badge">{formatTime(end - start)}</strong></div>
    </div>
    {error && <div className="range-error">
      <p className="field-error" role="alert">{error}</p>
      <button className="text-button" type="button" disabled={disabled} onClick={onRetry}>Reintentar</button>
    </div>}
  </div>;
}

function InfoTooltip({ children, content, label, placement = 'end' }) {
  const id = useId();
  const container = useRef(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event) {
      if (!container.current.contains(event.target)) setOpen(false);
    }
    function dismissOnEscape(event) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [open]);

  return <span ref={container} className="info-tooltip" data-placement={placement}
    onPointerEnter={event => { if (event.pointerType === 'mouse') setOpen(true); }}
    onPointerLeave={event => {
      if (event.pointerType === 'mouse' && !event.currentTarget.querySelector(':focus-visible')) setOpen(false);
    }}>
    <button className="icon-button" type="button" aria-label={label} aria-describedby={id}
      onFocus={event => { if (event.currentTarget.matches(':focus-visible')) setOpen(true); }}
      onBlur={() => setOpen(false)} onClick={() => setOpen(true)}>
      {children}
    </button>
    <span className="info-tooltip-content" id={id} role="tooltip" hidden={!open}>
      <span>{content}</span>
    </span>
  </span>;
}

function SubtitlePicker({ chat, api, disabled, saving, error, onChange }) {
  const id = useId();
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const { id: chatId, subtitleTracks } = chat;

  useEffect(() => {
    if (subtitleTracks) return;
    const controller = new AbortController();
    const { signal } = controller;
    api(`/chats/${chatId}/subtitles`, { signal }).then(tracks => {
      if (!signal.aborted) setResult({ tracks });
    }).catch(failure => {
      if (!signal.aborted) setResult({ error: errorMessage(failure) });
    });
    return () => controller.abort();
  }, [api, chatId, subtitleTracks, attempt]);

  const active = { language: subtitleLanguageCode(chat.language, chat.subtitleKind), kind: chat.subtitleKind };
  const trackKey = track => `${track.kind}:${track.language}`;
  const current = trackKey(active);
  const available = subtitleTracks ?? result?.tracks ?? [];
  const options = available.some(track => trackKey(track) === current) ? available : [active, ...available];
  const labels = options.map(track => subtitleTrackLabel(track.locale ?? track.language, track.kind));
  const loadError = subtitleTracks ? '' : result?.error;

  return <div className="subtitle-picker">
    <label htmlFor={id}>Subtítulos del chat</label>
    <select id={id} value={current} disabled={disabled || options.length < 2}
      aria-describedby={error || loadError ? `${id}-error` : undefined}
      onChange={event => onChange(options.find(track => trackKey(track) === event.target.value))}>
      {options.map((track, index) => <option key={trackKey(track)} value={trackKey(track)}>
        {labels[index]}{labels.some((label, other) => other !== index && label === labels[index]) && ` · ${track.name || track.language}`}
      </option>)}
    </select>
    {!subtitleTracks && !result && <p className="muted" role="status">Buscando pistas disponibles…</p>}
    {saving && <p className="muted" role="status">Cargando la pista seleccionada…</p>}
    {(error || loadError) && <div className="subtitle-picker-error">
      <p id={`${id}-error`} role="alert">{error || loadError}</p>
      {loadError && <button type="button" className="secondary" disabled={disabled} onClick={() => {
        setResult(null);
        setAttempt(value => value + 1);
      }}>Volver a buscar pistas</button>}
    </div>}
  </div>;
}

export default function VideoPanel({ chat, url, setUrl, onLoad, urlError, loading, busy, rangeDraft, rangeError,
  onRange, onRangeRetry, rangeDisabled, subtitlesDisabled, subtitlesSaving, subtitleError, onSubtitles, onTranscript, seek, api }) {
  const [playback, setPlayback] = useState(null);
  const trackTime = useCallback((request, seconds) => {
    setPlayback(previous => previous?.request === request && previous.seconds === seconds ? previous : { request, seconds });
  }, []);
  const playbackTime = playback && playback.request === seek ? playback.seconds : null;
  return <section className="video-panel" aria-label="Vídeo y selección de tramo">
    {!chat && <form className="url-form" onSubmit={onLoad}>
      <div className="url-label">
        <label htmlFor="video-url">URL de YouTube</label>
        <span>Abre un chat nuevo</span>
      </div>
      <div className="url-row"><div className="url-input"><Link size={17} /><input id="video-url" type="url" required maxLength={2048} value={url} disabled={busy}
        placeholder="https://www.youtube.com/watch?v=…" onChange={event => setUrl(event.target.value)} aria-describedby={urlError ? 'url-error' : undefined} /></div>
        <button className="secondary" type="submit" disabled={busy}><Download size={17} />{loading ? 'Cargando…' : 'Cargar vídeo'}</button>
      </div>
      {urlError && <p id="url-error" className="field-error" role="alert">{urlError}</p>}
      {loading && <p className="url-help" role="status">Obteniendo los subtítulos de YouTube…</p>}
    </form>}
    {!chat ? <div className="video-empty"><div className="empty-icon"><Play size={30} /></div><h1>Un vídeo, una conversación</h1><p>Pega una URL de YouTube para empezar.</p></div>
      : <div className="video-content">
        <div className="video-meta">
          <h1>{chat.title}</h1>
          <div className="video-duration">
            <p>Duración <strong>{formatTime(chat.duration)}</strong></p>
            <InfoTooltip placement="start" label="Información de los subtítulos" content={subtitleTrackLabel(chat.language, chat.subtitleKind)}>
              <Info size={17} aria-hidden="true" />
            </InfoTooltip>
            <div className="video-tags" role="group" aria-label="Etiquetas del vídeo">
              {(chat.tags.length ? chat.tags : ['Sin etiqueta']).map(tag => <span className="tag" key={tag}>
                <Tag size={12} aria-hidden="true" />{tag}
              </span>)}
            </div>
          </div>
        </div>
        <div className="video-player">
          <YouTubePlayer videoId={chat.videoId} title={chat.title} seek={seek} onTime={trackTime} />
        </div>
        <RangePanel chat={chat} draft={rangeDraft} error={rangeError} onRange={onRange} onRetry={onRangeRetry}
          disabled={rangeDisabled} playbackTime={playbackTime} />
        <SubtitlePicker chat={chat} api={api} disabled={subtitlesDisabled} saving={subtitlesSaving}
          error={subtitleError} onChange={onSubtitles} />
        <div className="video-footer video-links">
          <a className="secondary" href={`https://www.youtube.com/watch?v=${chat.videoId}&t=${Math.floor(seek?.seconds ?? 0)}s`}
            target="_blank" rel="noopener">YouTube <ExternalLink size={13} /></a>
          <button className="secondary" type="button" onClick={onTranscript} disabled={busy}>
            <FileText size={15} aria-hidden="true" />Obtener transcripción
          </button>
        </div>
      </div>}
  </section>;
}
