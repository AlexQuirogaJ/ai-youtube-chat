import { Plus, Tag, MoreVertical, FileText, Trash2, PanelLeftClose, PanelLeftOpen, Youtube } from 'lucide-react';
import { useState } from 'react';
import { formatDuration } from '../lib/video.js';
import VideoPublication from './VideoPublication.jsx';

export default function Sidebar({ chats, activeId, open, busy, toggleRef, onToggle, onClose, onSelect, onNew, onAction }) {
  const [tagFilter, setTagFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [menu, setMenu] = useState(null);
  const tagCounts = new Map();
  const channelCounts = new Map();
  for (const chat of chats) {
    for (const tag of chat.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    if (chat.channelName) {
      channelCounts.set(chat.channelName, (channelCounts.get(chat.channelName) ?? 0) + 1);
    }
  }
  const tags = [...tagCounts.keys()].sort((a, b) => a.localeCompare(b, 'es'));
  const channels = [...channelCounts.keys()].sort((a, b) => a.localeCompare(b, 'es'));
  const activeTag = tagCounts.has(tagFilter) ? tagFilter : '';
  const activeChannel = channelCounts.has(channelFilter) ? channelFilter : '';
  const filtered = chats.filter(chat =>
    (!activeTag || chat.tags.includes(activeTag)) && (!activeChannel || chat.channelName === activeChannel));
  const toggleLabel = open ? 'Ocultar historial' : 'Abrir historial';
  return <>
    {open && <button className="drawer-backdrop" aria-label="Cerrar historial" onClick={onClose} />}
    <aside className={`sidebar ${open ? 'is-open' : ''}`} aria-label="Historial de vídeos">
      <div id="video-history" className="sidebar-content" hidden={!open}>
        <div className="sidebar-new">
          <button type="button" className="primary new-button" disabled={busy} onClick={onNew}><Plus size={18} />Nuevo vídeo / chat</button>
        </div>
        <div className="history-filters">
          <div>
            <label htmlFor="history-tag" className="eyebrow">Filtrar por etiqueta <Tag size={13} aria-hidden="true" /></label>
            <select id="history-tag" value={activeTag} onChange={event => { setTagFilter(event.target.value); setMenu(null); }}>
              <option value="">Todos ({chats.length})</option>
              {tags.map(tag => <option key={tag} value={tag}>{tag} ({tagCounts.get(tag)})</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="history-channel" className="eyebrow">Filtrar por canal <Youtube size={13} aria-hidden="true" /></label>
            <select id="history-channel" value={activeChannel} onChange={event => { setChannelFilter(event.target.value); setMenu(null); }}>
              <option value="">Todos ({chats.length})</option>
              {channels.map(channel => <option key={channel} value={channel}>{channel} ({channelCounts.get(channel)})</option>)}
            </select>
          </div>
        </div>
        <div className="history-heading eyebrow">Vídeos guardados</div>
        <div className="history-list">
          {filtered.length === 0 && <p className="empty-small">{chats.length
            ? 'Ningún vídeo coincide con los filtros.' : 'Todavía no hay vídeos guardados.'}</p>}
          {filtered.map(chat => <article key={chat.id} className={`history-card ${activeId === chat.id ? 'active' : ''}`}>
            <div className="history-top">
              <button className="history-select" disabled={busy} onClick={() => { onSelect(chat.id); setMenu(null); }} aria-current={activeId === chat.id ? 'true' : undefined}>
                <h3 title={chat.title}>{chat.title}</h3>
                {(chat.channelName || chat.publishedOn) && <p className="history-metadata">
                  {chat.channelName && <span className="history-channel">{chat.channelName}</span>}
                  <VideoPublication publishedOn={chat.publishedOn} />
                </p>}
              </button>
              <div className="history-menu"><button className="icon-button" disabled={busy} aria-label={`Opciones: ${chat.title}`} aria-expanded={menu === chat.id} onClick={() => setMenu(menu === chat.id ? null : chat.id)}><MoreVertical size={18} /></button>
                {menu === chat.id && <><button className="menu-dismiss" tabIndex={-1} aria-label="Cerrar opciones" onClick={() => setMenu(null)} /><div className="dropdown video-menu">
                  <button onClick={() => { onAction('transcript', chat); setMenu(null); }}><FileText size={15} />Obtener transcripción</button>
                  <button onClick={() => { onAction('tag', chat); setMenu(null); }}><Tag size={15} />Editar etiquetas</button>
                  <button className="danger" onClick={() => { onAction('delete', chat); setMenu(null); }}><Trash2 size={15} />Eliminar conversación</button>
                </div></>}
              </div>
            </div>
            <div className="history-tags">
              <span className="tag"><Tag size={11} aria-hidden="true" />{chat.tags.join(', ') || 'Sin etiqueta'}</span>
              <span className="history-duration">{formatDuration(chat.duration)}</span>
            </div>
          </article>)}
        </div>
      </div>
      <div className="sidebar-footer">
        <button ref={toggleRef} className="icon-button history-toggle" type="button" onClick={onToggle}
          aria-label={toggleLabel} title={toggleLabel} aria-expanded={open} aria-controls="video-history">
          {open ? <PanelLeftClose size={20} /> : <PanelLeftOpen size={20} />}
        </button>
      </div>
    </aside>
  </>;
}
