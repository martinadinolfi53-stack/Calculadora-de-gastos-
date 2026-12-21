import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import type { Categoria, Cuenta, Movimiento } from '../db/tipos';
import { formatDate } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { useSheets } from './sheets';

type Props = {
  movimientos: Movimiento[];
  cuentas: Map<string, Cuenta>;
  categorias: Map<string, Categoria>;
};

/** Lista de movimientos. Tocar uno abre su hoja para editarlo o borrarlo. */
export function ListaMovimientos({ movimientos, cuentas, categorias }: Props) {
  const { open } = useSheets();
  return (
    <div className="list glass">
      {movimientos.map((m) => {
        const cuenta = cuentas.get(m.cuentaId);
        const categoria = m.categoriaId ? categorias.get(m.categoriaId) : undefined;
        const esIngreso = m.clase === 'ingreso';
        const Icon = esIngreso ? ArrowDownLeft : ArrowUpRight;
        const detalle = [categoria?.nombre, cuenta?.nombre, formatDate(m.fecha)].filter(Boolean).join(' · ');
        // Los gastos van en el color de texto normal con signo menos; los ingresos en verde.
        const importe = `${esIngreso ? '+' : '−'}${formatMoney(m.importe, cuenta?.moneda)}`;
        return (
          <button
            key={m.id}
            type="button"
            className="row"
            onClick={() => open(m.clase, m.id)}
            aria-label={`${esIngreso ? 'Ingreso' : 'Gasto'}: ${m.concepto}, ${importe}, ${detalle}. Editar`}
          >
            <span className={`row-icon ${esIngreso ? 'income' : ''}`} aria-hidden="true">
              <Icon size={18} />
            </span>
            <span className="row-body">
              <span className="row-title">{m.concepto}</span>
              <br />
              <span className="row-sub">{detalle}</span>
            </span>
            <span className={`row-amount num ${esIngreso ? 'income' : ''}`}>{importe}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Mapa por id, para buscar nombres de cuentas y categorías sin recorrer listas. */
export function porId<T extends { id: string }>(items: T[] | undefined): Map<string, T> {
  return new Map((items ?? []).map((i) => [i.id, i]));
}
