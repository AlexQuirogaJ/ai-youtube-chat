import { useRef } from 'react';

const MAX_SHARE = 60;
const KEYBOARD_STEP = 2;

export default function ChatDivider({ share, minShare, onResize }) {
  const drag = useRef(null);

  function resize(nextShare) {
    onResize(Math.min(MAX_SHARE, Math.max(minShare, Math.round(nextShare * 10) / 10)));
  }

  function startDrag(event) {
    if (!event.isPrimary || event.button !== 0) return;
    const divider = event.currentTarget;
    const width = divider.parentElement.clientWidth - divider.offsetWidth;
    if (width <= 0) return;
    event.preventDefault();
    divider.focus({ preventScroll: true });
    divider.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startShare: share, width };
  }

  function move(event) {
    if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { startX, startShare, width } = drag.current;
    resize(startShare + 100 * (startX - event.clientX) / width);
  }

  function handleKey(event) {
    const widths = {
      ArrowLeft: share + KEYBOARD_STEP,
      ArrowRight: share - KEYBOARD_STEP,
      Home: minShare,
      End: MAX_SHARE,
    };
    if (!Object.hasOwn(widths, event.key)) return;
    event.preventDefault();
    resize(widths[event.key]);
  }

  return <div
    className="chat-divider"
    role="separator"
    tabIndex={0}
    aria-label="Ancho del panel de conversación"
    aria-orientation="vertical"
    aria-controls="chat-panel"
    aria-valuemin={minShare}
    aria-valuemax={MAX_SHARE}
    aria-valuenow={share}
    aria-valuetext={`${share} %`}
    onPointerDown={startDrag}
    onPointerMove={move}
    onLostPointerCapture={() => { drag.current = null; }}
    onKeyDown={handleKey}
  />;
}
