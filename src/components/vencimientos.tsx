import { CalendarClock, Repeat } from 'lucide-react';
import type { Programado, Vencimiento } from '../db/tipos';
import { formatDate } from '../lib/dates';
import { formatMoney } from '../lib/money';
import type { Currency } from '../lib/money';
import { useSheets } from './sheets';

type FilaProps = {
  venc: Vencimiento;
  programado: Programado;
  moneda: Currency | undefined;
  hoy: string;
};

/**
 * Un vencimiento pendiente. Tocar el nombre abre el historial de ese fijo;
 * el botón abre la hoja para confirmar el pago (o el cobro).
 */
export function FilaVencimiento({ venc, programado, moneda, hoy }: FilaProps) {
  const { open } = useSheets();
  const esIngreso = programado.sentido === 'ingreso';
  const vencido = venc.fecha < hoy;
  const Icon = esIngreso ? Repeat : CalendarClock;
  const cuando = venc.fecha === hoy ? 'Vence hoy' : `${vencido ? 'Venció' : 'Vence'} el ${formatDate(venc.fecha, hoy)}`;
  return (
    <div className="row row-venc">
      <a className="row-link" href={`#/fijos/${programado.id}`} aria-label={`${venc.nombre}: ver historial`}>
        <span className={`row-icon ${vencido ? 'overdue' : 'pending'}`} aria-hidden="true">
          <Icon size={18} />
        </span>
        <span className="row-body">
          <span className="row-title">{venc.nombre}</span>
          <br />
          {/* Importe en la segunda línea: en celular deja lugar al nombre y al botón. */}
          <span className="row-sub">
            <span className={vencido ? 'overdue' : undefined}>{cuando}</span>
            {' · '}
            <span className="num">≈ {formatMoney(venc.importe, moneda)}</span>
          </span>
        </span>
      </a>
      <button type="button" className="btn chip confirm-btn" onClick={() => open('confirmar', venc.id)}>
        {esIngreso ? 'Cobrar' : 'Pagar'}
      </button>
    </div>
  );
}
