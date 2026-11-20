import { RotateCcw } from 'lucide-react';

const numberFormat = new Intl.NumberFormat('es-ES');

export default function WordCount({ count, error, onRetry }) {
  if (error) {
    return <button className="icon-button" type="button" aria-label="Reintentar recuento de palabras"
      title={error} onClick={onRetry}><RotateCcw size={15} aria-hidden="true" /></button>;
  }
  return <strong>{count === null ? '…' : numberFormat.format(count)}</strong>;
}
