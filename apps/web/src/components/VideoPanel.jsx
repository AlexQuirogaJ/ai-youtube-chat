import { useState } from 'react';
import { Link, Download, Play, ExternalLink, SlidersHorizontal, RotateCcw, Info, Captions, CheckCircle2 } from 'lucide-react';
import { formatTime, parseTime } from '../lib/video.js';

function TimeField({ label, value, onChange }) {
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState(false);
  function commit() {
    if (draft === null) return;
    const seconds = parseTime(draft);
    const valid = seconds !== null && onChange(seconds);
    setError(!valid);
    if (valid) setDraft(null);
  }
  return <label className="time-field"><span>{label}</span><input aria-invalid={error} aria-label={`${label} del tramo (minutos:segundos)`} value={draft ?? formatTime(value)} onChange={event => { setDraft(event.target.value); setError(false); }} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} />{error && <small role="alert">Revisa el tiempo (mm:ss).</small>}</label>;
}

export default function VideoPanel({ chat, url, setUrl, onLoad, urlError, onRange, seek, onSeek }) {
  const [playing, setPlaying] = useState(Boolean(chat?.videoId));
  const [playError, setPlayError] = useState(false);
  const start = chat?.start || 0;
  const end = chat?.end || 0;
  const duration = chat?.duration || 1;
  const playerTime = seek ?? (chat?.demo ? 378 : 0);
  function update(side, value) {
    if (value < 0 || value > duration || (side === 'start' ? value >= end : value <= start)) return false;
    onRange(side === 'start' ? value : start, side === 'end' ? value : end);
    return true;
  }
  return <section className="video-panel" aria-label="Vídeo y selección de tramo">
    <form className="url-form" onSubmit={onLoad}><div className="url-label"><label htmlFor="video-url">URL de YouTube</label><span>Abre un chat nuevo</span></div><div className="url-row"><div className="url-input"><Link size={17} /><input id="video-url" type="url" required value={url} placeholder="https://www.youtube.com/watch?v=…" onChange={event => setUrl(event.target.value)} aria-describedby={urlError ? 'url-error' : undefined} /></div><button className="secondary" type="submit"><Download size={17} /><span className="desktop-label">Cargar vídeo</span><span className="mobile-label">Cargar</span></button></div>
      {urlError ? <p id="url-error" className="field-error" role="alert">{urlError}</p> : <div className="url-help"><span>Ejemplo: https://www.youtube.com/watch?v=mis-recomendaciones</span><em>Cada vídeo abre una conversación separada</em></div>}
    </form>
    {!chat ? <div className="video-empty"><div className="empty-icon"><Play size={30} /></div><h1>Un vídeo, una conversación</h1><p>Pega una URL de YouTube para preparar tu próximo chat.</p><small>La obtención de subtítulos estará disponible al conectar el backend.</small></div> : <div className="video-content">
      <div className="player">
        {playing && chat.videoId ? <iframe title={chat.title} src={`https://www.youtube-nocookie.com/embed/${chat.videoId}?autoplay=1&start=${Math.floor(playerTime)}`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen /> : <>
          <div className="player-top"><div className="player-badges"><span className="quality">1080p</span><span className="badge"><Captions size={13} />{chat.demo ? 'Subtítulos listos' : 'Sin subtítulos'}</span></div><a className="youtube-link" href={chat.videoId ? `https://www.youtube.com/watch?v=${chat.videoId}&t=${playerTime}s` : 'https://www.youtube.com/'} target="_blank" rel="noreferrer"><span className="desktop-label">Abrir en </span>YouTube <ExternalLink size={13} /></a></div>
          <div className="player-center"><button className="play-button" aria-label="Reproducir vídeo" onClick={() => { if (chat.videoId) setPlaying(true); else setPlayError(true); }}><Play size={30} /></button><span className="player-description">Canal literario: Presentación y análisis de obras de ciencia ficción</span>{playError && <span className="player-notice" role="status">Vídeo de ejemplo. Carga una URL real para reproducir.</span>}</div>
          <div className="player-bottom"><input className="playback" aria-label="Posición de reproducción" type="range" min="0" max={duration} value={Math.min(playerTime, duration)} onChange={event => onSeek(Number(event.target.value))} style={{ '--progress': `${Math.min(playerTime / duration, 1) * 100}%`, '--start': `${start / duration * 100}%`, '--end': `${end / duration * 100}%` }} /><div><span>{formatTime(Math.min(playerTime, duration))} / {formatTime(duration)}</span><span>1080p <span className="desktop-label">· Audio original</span></span></div></div>
        </>}
      </div>
      <div className="video-meta"><div><h1>{chat.title}</h1><p>{chat.channel} <span>·</span> <span className="desktop-label">Duración: </span><strong>{chat.demo ? formatTime(duration) : 'Pendiente'}</strong></p></div>{chat.demo && <span className="source-ready"><span className="status-dot" />Subtítulos preparados</span>}</div>
      {!chat.demo && <p className="source-warning"><Info size={16} />Reproductor disponible. La extracción de subtítulos necesita el backend; las preguntas están deshabilitadas.</p>}
      {chat.demo && <div className="range-card"><div className="range-heading"><h2><SlidersHorizontal size={19} />Tramo para las próximas preguntas</h2><button className="text-button" onClick={() => onRange(0, duration)}><RotateCcw size={14} />Todo el vídeo</button></div><p className="range-description">Las preguntas se responderán <strong>exclusivamente</strong> a partir de los subtítulos dentro de este intervalo.<br />Mover este tramo no altera la reproducción del vídeo.</p>
        <div className="dual-range" style={{ '--start': `${start / duration * 100}%`, '--end': `${end / duration * 100}%` }}><div className="range-track" /><input type="range" aria-label="Inicio del tramo" min="0" max={duration} value={start} onChange={event => update('start', Math.min(Number(event.target.value), end - 1))} /><input type="range" aria-label="Fin del tramo" min="0" max={duration} value={end} onChange={event => update('end', Math.max(Number(event.target.value), start + 1))} /></div>
        <div className="range-fields"><TimeField label="Inicio" value={start} onChange={value => update('start', value)} /><TimeField label="Fin" value={end} onChange={value => update('end', value)} /><div className="range-duration"><span><span className="desktop-label">Duración tramo</span><span className="mobile-label">Duración</span></span><strong className="badge">{formatTime(end - start)}</strong></div></div><p className="range-footnote"><Info size={14} />{chat.demo ? <>Bloque actual: Sección de <strong>ciencia ficción</strong> del canal.</> : 'El rango se aplicará cuando haya subtítulos disponibles.'}</p>
      </div>}
      <div className="demo-note"><CheckCircle2 size={13} />{chat.demo ? 'Contenido de ejemplo para explorar la interfaz.' : 'Vídeo añadido solo en este navegador.'}</div>
    </div>}
  </section>;
}
