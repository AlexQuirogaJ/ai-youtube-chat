import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, Clock, Download, ExternalLink, FileText, Link, Minus, Play, Plus, RotateCcw, SlidersHorizontal, Tag } from 'lucide-react';
import YouTubePlayer from './YouTubePlayer.jsx';
import VideoDescription from './VideoDescription.jsx';
import VideoPublication from './VideoPublication.jsx';
import WordCount from './WordCount.jsx';
import { errorMessage } from '../lib/api.js';
import { formatDuration, parseTime, subtitleLanguageCode, subtitleTrackLabel } from '../lib/video.js';

const stepUnits = {
  seconds: { label: 'Segundos', name: 'segundo', symbol: 's', seconds: 1 },
  minutes: { label: 'Minutos', name: 'minuto', symbol: 'min', seconds: 60 },
  hours: { label: 'Horas', name: 'hora', symbol: 'h', seconds: 3600 },
};

function TimeAdjustButton({ label, amount, direction, onAdjust, disabled }) {
  const increase = direction > 0;
  const Icon = increase ? Plus : Minus;
  return <button className="time-adjust" type="button" disabled={disabled}
    aria-label={`${increase ? 'Aumentar' : 'Reducir'} ${label} ${amount}`} onClick={() => onAdjust(direction)}>
    <Icon size={16} aria-hidden="true" />
  </button>;
}

function TimeField({ className, label, value, min, max, step, stepLabel, onChange, disabled }) {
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

  function adjust(direction) {
    const next = Math.max(min, Math.min(max, value + direction * step));
    if (next !== value) onChange(next);
    setEdit(null);
  }

  return <div className={`time-field ${className}`}>
    <label htmlFor={id}>{label}</label>
    <div className="time-spinner">
      <TimeAdjustButton label={label.toLowerCase()} amount={stepLabel} direction={-1}
        onAdjust={adjust} disabled={disabled || value <= min} />
      <input id={id} disabled={disabled} aria-invalid={draft?.error}
        aria-label={`${label} del tramo (minutos:segundos u horas:minutos:segundos)`}
        value={draft?.text ?? formatDuration(value)}
        onChange={event => setEdit({ original: value, text: event.target.value })} onBlur={commit}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            adjust(event.key === 'ArrowUp' ? 1 : -1);
          }
        }} />
      <TimeAdjustButton label={label.toLowerCase()} amount={stepLabel} direction={1}
        onAdjust={adjust} disabled={disabled || value >= max} />
    </div>
    {draft?.error && <small role="alert">Revisa el tiempo (mm:ss o h:mm:ss).</small>}
  </div>;
}

function RangePanel({ chat, draft, error, onRange, onRetry, disabled, playbackTime, onPlaybackSeek, wordCount }) {
  const stepId = useId();
  const rangeTrack = useRef(null);
  const [step, setStep] = useState(10);
  const [stepUnit, setStepUnit] = useState('seconds');
  const [stepInput, setStepInput] = useState(null);
  const [playbackDrag, setPlaybackDrag] = useState(null);
  const { duration } = chat;
  const { start, end } = draft ?? chat;
  const unit = stepUnits[stepUnit];
  const stepSeconds = Math.min(duration, step * unit.seconds);
  const stepLabel = `${step} ${unit.name}${step === 1 ? '' : 's'}`;
  const currentTime = playbackTime === null ? null : Math.min(playbackDrag?.time ?? playbackTime, duration);
  if (playbackTime === null && playbackDrag) setPlaybackDrag(null);

  function adjustStep(direction) {
    setStep(value => value + direction);
    setStepInput(null);
  }

  function updateTime(side, value) {
    if (value < 0 || value > duration || (side === 'start' ? value >= end : value <= start)) return false;
    onRange(side === 'start' ? value : start, side === 'end' ? value : end);
    return true;
  }

  function adjustPlayback(direction) {
    if (playbackTime === null) return;
    const next = Math.max(0, Math.min(duration, playbackTime + direction * stepSeconds));
    if (next !== playbackTime) onPlaybackSeek(next);
  }

  function startPlaybackDrag(event) {
    if (!event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setPlaybackDrag({ startX: event.clientX, startTime: currentTime, time: currentTime });
  }

  function movePlaybackDrag(event) {
    if (!playbackDrag || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { width } = rangeTrack.current.getBoundingClientRect();
    const { startX, startTime } = playbackDrag;
    const time = Math.max(0, Math.min(duration, startTime + ((event.clientX - startX) / width) * duration));
    if (event.type === 'pointerup') {
      setPlaybackDrag(null);
      if (time !== startTime) onPlaybackSeek(time);
    } else {
      setPlaybackDrag({ ...playbackDrag, time });
    }
  }

  function handlePlaybackKey(event) {
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown': adjustPlayback(-1); break;
      case 'ArrowRight':
      case 'ArrowUp': adjustPlayback(1); break;
      case 'Home': onPlaybackSeek(0); break;
      case 'End': onPlaybackSeek(duration); break;
      default: return;
    }
    event.preventDefault();
  }

  const length = Math.min(1, duration);
  const maxStart = Math.max(0, end - length);
  const minEnd = Math.min(duration, start + length);
  return <div className="range-card">
    <div className="range-heading">
      <h2><InfoTooltip placement="start" content="Cada pregunta usa los subtítulos del tramo seleccionado. Los cambios se guardan automáticamente.">
        <SlidersHorizontal size={17} aria-hidden="true" />Tramo para preguntas
      </InfoTooltip></h2>
      <div className="range-step">
        <label htmlFor={stepId}>Paso</label>
        <div className="time-spinner range-step-control">
          <TimeAdjustButton label="paso" amount={`1 ${unit.name}`} direction={-1}
            onAdjust={adjustStep} disabled={disabled || step <= 1} />
          <div className="range-step-amount">
            <input id={stepId} type="number" min="1" max={Number.MAX_SAFE_INTEGER} step="1" value={stepInput ?? step}
              disabled={disabled} aria-label={`Paso en ${unit.name}s`} onChange={event => {
                const { value, valueAsNumber } = event.currentTarget;
                setStepInput(value);
                if (Number.isSafeInteger(valueAsNumber) && valueAsNumber >= 1) setStep(valueAsNumber);
              }} onBlur={() => setStepInput(null)} />
            <span aria-hidden="true">{unit.symbol}</span>
          </div>
          <TimeAdjustButton label="paso" amount={`1 ${unit.name}`} direction={1}
            onAdjust={adjustStep} disabled={disabled || step >= Number.MAX_SAFE_INTEGER} />
          <div className="range-step-unit">
            <ChevronDown size={14} aria-hidden="true" />
            <select aria-label="Unidad del paso" value={stepUnit} disabled={disabled} onChange={event => setStepUnit(event.target.value)}>
              {Object.entries(stepUnits).map(([value, option]) => <option key={value} value={value}>{option.label}</option>)}
            </select>
          </div>
        </div>
      </div>
    </div>
    <div className="dual-range" style={{ '--start': `${start / duration * 100}%`, '--end': `${end / duration * 100}%` }}>
      <div className="range-track" ref={rangeTrack}>
        {currentTime !== null && <span className="range-playhead" style={{ left: `${currentTime / duration * 100}%` }}
          role="slider" tabIndex={0} aria-label="Posición actual del vídeo" aria-valuemin={0} aria-valuemax={duration}
          aria-valuenow={currentTime} aria-valuetext={formatDuration(currentTime)}
          onPointerDown={startPlaybackDrag} onPointerMove={movePlaybackDrag} onPointerUp={movePlaybackDrag}
          onLostPointerCapture={() => setPlaybackDrag(null)} onKeyDown={handlePlaybackKey} />}
      </div>
      <input type="range" aria-label="Inicio del tramo" min="0" max={duration} step="any" value={start} disabled={disabled}
        onChange={event => updateTime('start', Math.max(0, Math.min(Math.round(Number(event.target.value)), maxStart)))} />
      <input type="range" aria-label="Fin del tramo" min="0" max={duration} step="any" value={end} disabled={disabled}
        onChange={event => updateTime('end', Math.min(duration, Math.max(Math.round(Number(event.target.value)), minEnd)))} />
    </div>
    <div className="range-fields">
      <TimeField className="range-start" label="Inicio" value={start} min={0} max={maxStart} step={stepSeconds} stepLabel={stepLabel}
        disabled={disabled} onChange={value => updateTime('start', value)} />
      <div className="time-field current-time" title="Posición actual del vídeo">
        <span>Actual</span>
        <div className="time-spinner">
          <TimeAdjustButton label="la posición del vídeo" amount={stepLabel} direction={-1}
            onAdjust={adjustPlayback} disabled={playbackTime === null || playbackTime <= 0} />
          <strong className="current-time-value">{currentTime === null ? '—' : formatDuration(currentTime)}</strong>
          <TimeAdjustButton label="la posición del vídeo" amount={stepLabel} direction={1}
            onAdjust={adjustPlayback} disabled={playbackTime === null || playbackTime >= duration} />
        </div>
      </div>
      <TimeField className="range-end" label="Fin" value={end} min={minEnd} max={duration} step={stepSeconds} stepLabel={stepLabel}
        disabled={disabled} onChange={value => updateTime('end', value)} />
    </div>
    <div className="range-summary">
      <div className="range-value" title="Número de palabras en los subtítulos completos del tramo">
        <FileText size={15} aria-hidden="true" />
        <span><WordCount {...wordCount} /> {wordCount.count === 1 ? 'palabra' : 'palabras'}</span>
      </div>
      <div className="range-value" title="Duración del tramo">
        <Clock size={15} aria-hidden="true" />
        <span className="sr-only">Duración del tramo</span><strong>{formatDuration(end - start)}</strong>
      </div>
      <button className="text-button" type="button" disabled={disabled} onClick={() => onRange(0, duration)}>
        <RotateCcw size={15} aria-hidden="true" />Todo el vídeo
      </button>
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

function SubtitlePicker({ chat, api, disabled, saving, error, onChange, onVideoMetadata }) {
  const id = useId();
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const { id: chatId, videoId, subtitleTracks } = chat;

  useEffect(() => {
    if (subtitleTracks) return;
    const controller = new AbortController();
    const { signal } = controller;
    api(`/chats/${chatId}/subtitles?include_video_metadata=true`, { signal }).then(data => {
      if (signal.aborted) return;
      setResult({ tracks: Array.isArray(data) ? data : data.tracks });
      if (!Array.isArray(data)) onVideoMetadata(videoId, data);
    }).catch(failure => {
      if (!signal.aborted) setResult({ error: errorMessage(failure) });
    });
    return () => controller.abort();
  }, [api, chatId, videoId, subtitleTracks, onVideoMetadata, attempt]);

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
  onRange, onRangeRetry, rangeDisabled, subtitlesDisabled, subtitlesSaving, subtitleError, onSubtitles, onVideoMetadata,
  onTranscript, seek, api, wordCount }) {
  const player = useRef(null);
  const [playback, setPlayback] = useState(null);
  const trackTime = useCallback((request, seconds) => {
    setPlayback(previous => previous?.request === request && previous.seconds === seconds ? previous : { request, seconds });
  }, []);
  const playbackTime = playback && playback.request === seek ? playback.seconds : null;
  return <section id="video-panel" className="video-panel" aria-label="Vídeo y selección de tramo">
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
          <div className="video-metadata-row">
            {chat.channelName && <p className="video-channel">{chat.channelName}</p>}
            <div className="video-details">
              {chat.publishedOn && <p className="video-detail" title="Fecha de publicación">
                <CalendarDays size={15} aria-hidden="true" />
                <VideoPublication publishedOn={chat.publishedOn} />
              </p>}
              <p className="video-detail">
                <Clock size={15} aria-hidden="true" />
                <span>Duración</span>{' '}<strong>{formatDuration(chat.duration)}</strong>
              </p>
            </div>
          </div>
          <div className="video-tags" role="group" aria-label="Etiquetas del vídeo">
            {(chat.tags.length ? chat.tags : ['Sin etiqueta']).map(tag => <span className="tag" key={tag}>
              <Tag size={12} aria-hidden="true" />{tag}
            </span>)}
          </div>
        </div>
        <div className="video-player">
          <YouTubePlayer ref={player} videoId={chat.videoId} title={chat.title} seek={seek} onTime={trackTime} />
        </div>
        <RangePanel chat={chat} draft={rangeDraft} error={rangeError} onRange={onRange} onRetry={onRangeRetry}
          disabled={rangeDisabled} playbackTime={playbackTime} onPlaybackSeek={seconds => player.current.seekTo(seconds)}
          wordCount={wordCount} />
        <SubtitlePicker chat={chat} api={api} disabled={subtitlesDisabled} saving={subtitlesSaving}
          error={subtitleError} onChange={onSubtitles} onVideoMetadata={onVideoMetadata} />
        <div className="video-footer video-links">
          <a className="secondary" href={`https://www.youtube.com/watch?v=${chat.videoId}&t=${Math.floor(seek?.seconds ?? 0)}s`}
            target="_blank" rel="noopener">YouTube <ExternalLink size={13} /></a>
          <button className="secondary" type="button" onClick={onTranscript} disabled={busy}>
            <FileText size={15} aria-hidden="true" />Obtener transcripción
          </button>
        </div>
        {chat.videoDescription && <VideoDescription description={chat.videoDescription} />}
      </div>}
  </section>;
}
