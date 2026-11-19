import { Plus, Tag, MoreVertical, FileText, Trash2, PanelLeftClose } from 'lucide-react';
import { useState } from 'react';
import { formatTime } from '../lib/video.js';

export default function Sidebar({ chats, activeId, open, onClose, onSelect, onNew, onAction }) {
  const [filter, setFilter] = useState('Todos');
  const [menu, setMenu] = useState(null);
  const tags = [...new Set(chats.map(chat => chat.tag).filter(Boolean))];
  const filtered = chats.filter(chat => filter === 'Todos' || chat.tag === filter);
  return <>
    {open && <button className="drawer-backdrop" aria-label="Cerrar historial" onClick={onClose} />}
    <aside className={`sidebar ${open ? 'is-open' : ''}`} aria-label="Historial de vídeos" inert={!open}>
      <div className="sidebar-new"><button className="primary new-button" onClick={onNew}><Plus size={18} />Nuevo vídeo / chat</button><button className="icon-button sidebar-close" aria-label="Ocultar historial" onClick={onClose}><PanelLeftClose size={18} /></button></div>
      <div className="tag-filters"><div className="eyebrow">Filtrar por etiqueta <Tag size={13} /></div><div className="chips">
        {['Todos', ...tags].map(tag => <button key={tag} className={`chip ${filter === tag ? 'selected' : ''}`} aria-pressed={filter === tag} onClick={() => setFilter(tag)}>{tag} ({tag === 'Todos' ? chats.length : chats.filter(chat => chat.tag === tag).length})</button>)}
      </div></div>
      <div className="history-heading eyebrow">Vídeos guardados <span>Por título</span></div>
      <div className="history-list">
        {filtered.length === 0 && <p className="empty-small">No hay vídeos con esta etiqueta.</p>}
        {filtered.map(chat => <article key={chat.id} className={`history-card ${activeId === chat.id ? 'active' : ''}`}>
          <div className="history-top"><button className="history-select" onClick={() => { onSelect(chat.id); setMenu(null); }} aria-current={activeId === chat.id ? 'true' : undefined}><h3>{chat.title}</h3><p>{chat.channel} <span>· {chat.demo ? formatTime(chat.duration) : '—'}</span></p></button>
            <div className="history-menu"><button className="icon-button" aria-label={`Opciones: ${chat.title}`} aria-expanded={menu === chat.id} onClick={() => setMenu(menu === chat.id ? null : chat.id)}><MoreVertical size={18} /></button>
              {menu === chat.id && <><button className="menu-dismiss" tabIndex={-1} aria-label="Cerrar opciones" onClick={() => setMenu(null)} /><div className="dropdown video-menu">
                <button onClick={() => { onAction('transcript', chat); setMenu(null); }}><FileText size={15} />Obtener transcripción</button>
                <button onClick={() => { onAction('tag', chat); setMenu(null); }}><Tag size={15} />Cambiar etiqueta</button>
                <button className="danger" onClick={() => { onAction('delete', chat); setMenu(null); }}><Trash2 size={15} />Eliminar conversación</button>
              </div></>}
            </div>
          </div>
          <div className="history-bottom"><span className="tag"><Tag size={11} />{chat.tag || 'Sin etiqueta'}</span><span>{chat.demo ? `${formatTime(chat.start)}–${formatTime(chat.end)}` : 'Sin subtítulos'}</span></div>
        </article>)}
      </div>
      <div className="sidebar-footer"><span className="status-dot" />Vista previa · datos locales</div>
    </aside>
  </>;
}
