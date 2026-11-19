import { Plus, Tag, MoreVertical, FileText, Trash2, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useState } from 'react';
import { formatTime } from '../lib/video.js';

export default function Sidebar({ chats, activeId, open, busy, toggleRef, onToggle, onClose, onSelect, onNew, onAction }) {
  const [filter, setFilter] = useState(null);
  const [menu, setMenu] = useState(null);
  const tagCounts = new Map();
  for (const chat of chats) {
    for (const tag of chat.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }
  const tags = [...tagCounts.keys()].sort((a, b) => a.localeCompare(b, 'es'));
  const activeFilter = tagCounts.has(filter) ? filter : '';
  const filtered = activeFilter ? chats.filter(chat => chat.tags.includes(activeFilter)) : chats;
  const toggleLabel = open ? 'Ocultar historial' : 'Abrir historial';
  return <>
    {open && <button className="drawer-backdrop" aria-label="Cerrar historial" onClick={onClose} />}
    <aside className={`sidebar ${open ? 'is-open' : ''}`} aria-label="Historial de vídeos">
      <div id="video-history" className="sidebar-content" hidden={!open}>
        <div className="sidebar-new">
          <button type="button" className="primary new-button" disabled={busy} onClick={onNew}><Plus size={18} />Nuevo vídeo / chat</button>
        </div>
        <div className="tag-filters">
          <label htmlFor="history-tag" className="eyebrow">Filtrar por etiqueta <Tag size={13} aria-hidden="true" /></label>
          <select id="history-tag" value={activeFilter} onChange={event => { setFilter(event.target.value); setMenu(null); }}>
            <option value="">Todos ({chats.length})</option>
            {tags.map(tag => <option key={tag} value={tag}>{tag} ({tagCounts.get(tag)})</option>)}
          </select>
        </div>
        <div className="history-heading eyebrow">Vídeos guardados</div>
        <div className="history-list">
          {filtered.length === 0 && <p className="empty-small">Todavía no hay vídeos guardados.</p>}
          {filtered.map(chat => <article key={chat.id} className={`history-card ${activeId === chat.id ? 'active' : ''}`}>
            <div className="history-top"><button className="history-select" disabled={busy} onClick={() => { onSelect(chat.id); setMenu(null); }} aria-current={activeId === chat.id ? 'true' : undefined}><h3>{chat.title}</h3><p>{formatTime(chat.duration)}</p></button>
              <div className="history-menu"><button className="icon-button" disabled={busy} aria-label={`Opciones: ${chat.title}`} aria-expanded={menu === chat.id} onClick={() => setMenu(menu === chat.id ? null : chat.id)}><MoreVertical size={18} /></button>
                {menu === chat.id && <><button className="menu-dismiss" tabIndex={-1} aria-label="Cerrar opciones" onClick={() => setMenu(null)} /><div className="dropdown video-menu">
                  <button onClick={() => { onAction('transcript', chat); setMenu(null); }}><FileText size={15} />Obtener transcripción</button>
                  <button onClick={() => { onAction('tag', chat); setMenu(null); }}><Tag size={15} />Editar etiquetas</button>
                  <button className="danger" onClick={() => { onAction('delete', chat); setMenu(null); }}><Trash2 size={15} />Eliminar conversación</button>
                </div></>}
              </div>
            </div>
            <div className="history-bottom"><span className="tag"><Tag size={11} />{chat.tags.join(', ') || 'Sin etiqueta'}</span><span>{formatTime(chat.start)}–{formatTime(chat.end)}</span></div>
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
