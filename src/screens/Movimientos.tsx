import { useState } from 'react';
import { ArrowLeftRight, ReceiptText, Search, SearchX } from 'lucide-react';
import { useSheets } from '../components/sheets';
import { EmptyState, Field, TopBar } from '../components/ui';
import { ListaMovimientos, porId } from '../components/movimientos';
import { useDatosPerfilActivo } from '../db/consultas';
import { formatMoney } from '../lib/money';
import type { Periodo } from '../lib/dates';
import { todayISO } from '../lib/dates';
import { filtrarMovimientos, netoPorMoneda } from '../lib/saldos';
import type { Filtros } from '../lib/saldos';

type Tipo = Filtros['tipo'];

const TIPOS: { value: Tipo; label: string }[] = [
  { value: 'todos', label: 'Todos' },
  { value: 'gastos', label: 'Gastos' },
  { value: 'ingresos', label: 'Ingresos' },
  { value: 'transferencias', label: 'Transferencias' },
];

const PERIODOS: { value: Periodo; label: string }[] = [
  { value: 'mes', label: 'Este mes' },
  { value: 'mes-anterior', label: 'Mes anterior' },
  { value: 'tres-meses', label: 'Últimos 3 meses' },
  { value: 'anio', label: 'Este año' },
  { value: 'rango', label: 'Rango' },
];

export function Movimientos() {
  const { open } = useSheets();
  const datos = useDatosPerfilActivo();
  const [texto, setTexto] = useState('');
  const [tipo, setTipo] = useState<Tipo>('todos');
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  const cuentas = porId(datos?.cuentas);
  const categorias = porId(datos?.categorias);
  const todos = datos?.movimientos ?? [];
  // Los filtros se combinan: tipo + período + texto a la vez.
  const resultados = filtrarMovimientos(todos, { texto, tipo, periodo, desde, hasta }, todayISO(), (m) => [
    cuentas.get(m.cuentaId)?.nombre ?? '',
    (m.categoriaId && categorias.get(m.categoriaId)?.nombre) || '',
  ]);
  const netos = netoPorMoneda(resultados, (m) => cuentas.get(m.cuentaId)?.moneda ?? 'UYU');
  const total =
    netos.size === 0
      ? formatMoney(0)
      : [...netos.entries()].map(([moneda, cents]) => `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${formatMoney(Math.abs(cents), moneda)}`).join(' · ');

  return (
    <>
      <TopBar
        title="Movimientos"
        actions={
          <button type="button" className="btn icon-btn glass-thin" onClick={() => open('transferir')} aria-label="Transferir">
            <ArrowLeftRight size={20} />
          </button>
        }
      />

      <div className="stack">
        <label className="search glass">
          <Search size={18} aria-hidden="true" />
          <span className="visually-hidden">Buscar</span>
          <input
            type="search"
            placeholder="Buscar, por ejemplo «UTE»"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </label>

        <div className="chips" role="group" aria-label="Tipo">
          {TIPOS.map((t) => (
            <button key={t.value} type="button" className="btn chip" aria-pressed={tipo === t.value} onClick={() => setTipo(t.value)}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="chips" role="group" aria-label="Período">
          {PERIODOS.map((p) => (
            <button key={p.value} type="button" className="btn chip" aria-pressed={periodo === p.value} onClick={() => setPeriodo(p.value)}>
              {p.label}
            </button>
          ))}
        </div>

        {periodo === 'rango' && (
          <div className="pair">
            <Field label="Desde">
              <input className="input" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
            </Field>
            <Field label="Hasta">
              <input className="input" type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} />
            </Field>
          </div>
        )}

        <Field label="Gasto fijo">
          <select className="input" defaultValue="todos">
            <option value="todos">Todos los gastos fijos</option>
          </select>
        </Field>

        <div className="totals num" aria-live="polite">
          <span>
            {resultados.length} {resultados.length === 1 ? 'movimiento' : 'movimientos'}
          </span>
          <span>Total {total}</span>
        </div>

        {resultados.length > 0 ? (
          <ListaMovimientos movimientos={resultados} cuentas={cuentas} categorias={categorias} />
        ) : todos.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            title="No hay movimientos"
            text="Todavía no registraste gastos ni ingresos. Cuando lo hagas, los vas a poder buscar y filtrar acá."
            action={
              <button type="button" className="btn" onClick={() => open('gasto')}>
                Registrar un gasto
              </button>
            }
          />
        ) : (
          <EmptyState
            icon={SearchX}
            title="Nada con estos filtros"
            text={
              tipo === 'transferencias'
                ? 'Las transferencias se registran a partir de una próxima entrega.'
                : 'Probá con otro período o con otra palabra.'
            }
          />
        )}
      </div>
    </>
  );
}
