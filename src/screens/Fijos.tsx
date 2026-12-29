import { useState } from 'react';
import { CalendarClock, ChevronRight, Pencil, Plus, Repeat, SearchX } from 'lucide-react';
import { useSheets } from '../components/sheets';
import { EmptyState, Section, Segmented, TopBar } from '../components/ui';
import { FilaVencimiento } from '../components/vencimientos';
import { porId } from '../components/movimientos';
import { useCuentas, useDatosPerfilActivo, useMovimientos, useProgramado, useVencimientos } from '../db/consultas';
import type { Programado, Vencimiento } from '../db/tipos';
import { formatDate, todayISO } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { URGENCIAS, describirFrecuencia, urgenciaDe } from '../lib/recurrencias';
import type { Urgencia } from '../lib/recurrencias';

type Pestana = 'gastos' | 'ingresos';

export function Fijos() {
  const { open } = useSheets();
  const [pestana, setPestana] = useState<Pestana>('gastos');
  const datos = useDatosPerfilActivo();
  const sentido = pestana === 'gastos' ? 'gasto' : 'ingreso';
  const nuevo = () => open(pestana === 'gastos' ? 'fijo-gasto' : 'fijo-ingreso');
  const hoy = todayISO();

  const programados = (datos?.programados ?? []).filter((p) => p.sentido === sentido);
  const porProgramado = porId(programados);
  const cuentas = porId(datos?.cuentas);
  const pendientes = (datos?.vencimientos ?? [])
    .filter((v) => v.estado === 'pendiente' && porProgramado.has(v.programadoId))
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
  const grupos = new Map<Urgencia, Vencimiento[]>();
  for (const v of pendientes) {
    const g = urgenciaDe(v.fecha, hoy);
    grupos.set(g, [...(grupos.get(g) ?? []), v]);
  }
  const monedaDe = (p: Programado) => cuentas.get(p.cuentaId)?.moneda;

  return (
    <>
      <TopBar
        title="Gastos e ingresos fijos"
        actions={
          <button
            type="button"
            className="btn icon-btn glass-thin"
            onClick={nuevo}
            aria-label={pestana === 'gastos' ? 'Nuevo gasto fijo' : 'Nuevo ingreso recurrente'}
          >
            <Plus size={20} />
          </button>
        }
      />

      <div className="stack">
        <Segmented
          label="Tipo de obligación"
          value={pestana}
          onChange={setPestana}
          options={[
            { value: 'gastos', label: 'Gastos fijos' },
            { value: 'ingresos', label: 'Ingresos recurrentes' },
          ]}
        />

        {datos && programados.length === 0 &&
          (pestana === 'gastos' ? (
            <EmptyState
              icon={CalendarClock}
              title="Sin gastos fijos"
              text="Alquiler, UTE, OSE, Antel, suscripciones. La app te avisa cuándo vencen y vos confirmás cada pago: nunca se descuentan solos."
              action={
                <button type="button" className="btn btn-primary" onClick={nuevo}>
                  Nuevo gasto fijo
                </button>
              }
            />
          ) : (
            <EmptyState
              icon={Repeat}
              title="Sin ingresos recurrentes"
              text="Por ejemplo, el sueldo. Un ingreso previsto no suma al saldo hasta que confirmes que lo recibiste."
              action={
                <button type="button" className="btn btn-primary" onClick={nuevo}>
                  Nuevo ingreso recurrente
                </button>
              }
            />
          ))}
      </div>

      {URGENCIAS.filter((u) => grupos.has(u.id)).map((u) => (
        <Section key={u.id} title={u.titulo}>
          <div className="list glass">
            {grupos.get(u.id)!.map((v) => {
              const p = porProgramado.get(v.programadoId)!;
              return <FilaVencimiento key={v.id} venc={v} programado={p} moneda={monedaDe(p)} hoy={hoy} />;
            })}
          </div>
        </Section>
      ))}

      {programados.length > 0 && (
        <Section title={pestana === 'gastos' ? 'Todos tus gastos fijos' : 'Todos tus ingresos recurrentes'}>
          <nav className="list glass" aria-label="Ver historial">
            {programados.map((p) => (
              <a key={p.id} className="row" href={`#/fijos/${p.id}`}>
                <span className="row-body">
                  <span className="row-title">{p.nombre}</span>
                  <br />
                  <span className="row-sub">
                    {describirFrecuencia(p.periodicidad, p.frecuencia)} · {cuentas.get(p.cuentaId)?.nombre ?? 'Sin cuenta'}
                  </span>
                </span>
                <span className="row-amount num pending-amount">≈ {formatMoney(p.importe, monedaDe(p))}</span>
                <ChevronRight size={18} className="chev" aria-hidden="true" />
              </a>
            ))}
          </nav>
        </Section>
      )}
    </>
  );
}

const ESTADOS = { pagado: 'Pagado', omitido: 'Omitido', pendiente: 'Pendiente', vencido: 'Vencido' } as const;

/** Historial de un gasto fijo (o ingreso recurrente): cada vencimiento con lo que se pagó. */
export function DetalleFijo({ id }: { id: string }) {
  const { open } = useSheets();
  const programado = useProgramado(id);
  const vencimientos = useVencimientos(programado?.perfilId);
  const movimientos = useMovimientos(programado?.perfilId);
  const cuentas = useCuentas(programado?.perfilId);
  const hoy = todayISO();

  if (programado === undefined || vencimientos === undefined || movimientos === undefined || cuentas === undefined) return null;
  if (!programado || programado.borrado) {
    return (
      <>
        <TopBar title="Historial" back="/fijos" />
        <EmptyState
          icon={SearchX}
          title="Este fijo ya no existe"
          text="Puede que lo hayas borrado. Volvé a Fijos para ver los que tenés."
          action={
            <a className="btn" href="#/fijos">
              Ir a Fijos
            </a>
          }
        />
      </>
    );
  }

  const esGasto = programado.sentido === 'gasto';
  const moneda = cuentas.find((c) => c.id === programado.cuentaId)?.moneda;
  const movs = porId(movimientos);
  const historial = vencimientos.filter((v) => v.programadoId === id).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  const anio = hoy.slice(0, 4);
  // Lo realmente pagado sale de los movimientos, no del importe estimado.
  const pagadoAnio = historial.reduce((total, v) => {
    const m = v.movimientoId ? movs.get(v.movimientoId) : undefined;
    return m && m.fecha.startsWith(anio) ? total + m.importe : total;
  }, 0);

  return (
    <>
      <TopBar
        title={programado.nombre}
        back="/fijos"
        actions={
          <button
            type="button"
            className="btn icon-btn glass-thin"
            onClick={() => open(esGasto ? 'fijo-gasto' : 'fijo-ingreso', id)}
            aria-label="Editar"
          >
            <Pencil size={18} />
          </button>
        }
      />

      <div className="kpis">
        <div className="kpi glass projected">
          <span className="kpi-label">Importe estimado</span>
          <span className="kpi-value num">≈ {formatMoney(programado.importe, moneda)}</span>
          <span className="kpi-note">{describirFrecuencia(programado.periodicidad, programado.frecuencia)}</span>
        </div>
        <div className="kpi glass">
          <span className="kpi-label">{esGasto ? 'Pagado' : 'Cobrado'} en {anio}</span>
          <span className={`kpi-value num ${esGasto ? '' : 'income'}`}>{formatMoney(pagadoAnio, moneda)}</span>
          <span className="kpi-note">{cuentas.find((c) => c.id === programado.cuentaId)?.nombre ?? ''}</span>
        </div>
      </div>

      <Section title="Historial">
        <div className="list glass">
          {historial.map((v) => {
            const m = v.movimientoId ? movs.get(v.movimientoId) : undefined;
            const estado = v.estado === 'pendiente' && v.fecha < hoy ? 'vencido' : v.estado;
            const importe = m ? m.importe : v.importe;
            const detalle =
              estado === 'pagado' && m
                ? `${esGasto ? 'Pagado' : 'Cobrado'} el ${formatDate(m.fecha, hoy)}`
                : ESTADOS[estado];
            const contenido = (
              <>
                <span className="row-body">
                  <span className="row-title">Vencimiento del {formatDate(v.fecha, hoy)}</span>
                  <br />
                  <span className={`estado ${estado}`}>{detalle}</span>
                </span>
                <span className={`row-amount num ${m ? (esGasto ? '' : 'income') : 'pending-amount'}`}>
                  {m ? `${esGasto ? '−' : '+'}${formatMoney(importe, moneda)}` : estado === 'omitido' ? '—' : `≈ ${formatMoney(importe, moneda)}`}
                </span>
              </>
            );
            if (v.estado === 'pendiente') {
              return (
                <button key={v.id} type="button" className="row" onClick={() => open('confirmar', v.id)}>
                  {contenido}
                </button>
              );
            }
            if (m) {
              return (
                <button key={v.id} type="button" className="row" onClick={() => open(m.clase, m.id)} aria-label={`${detalle}. Editar el movimiento`}>
                  {contenido}
                </button>
              );
            }
            return (
              <div key={v.id} className="row">
                {contenido}
              </div>
            );
          })}
        </div>
        {programado.observaciones && <p className="hint">{programado.observaciones}</p>}
      </Section>
    </>
  );
}
