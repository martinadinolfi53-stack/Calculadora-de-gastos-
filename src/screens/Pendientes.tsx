import { Boxes, HandCoins, ReceiptText } from 'lucide-react';
import { useSheets } from '../components/sheets';
import { EmptyState, Section, TopBar } from '../components/ui';
import { porId } from '../components/movimientos';
import { FilaVencimiento } from '../components/vencimientos';
import { useDatosPerfilActivo } from '../db/consultas';
import { agruparPorPagar } from '../db/porPagar';
import type { PorPagar } from '../db/tipos';
import { formatDate, monthOf, todayISO } from '../lib/dates';
import { formatMoney } from '../lib/money';
import type { Currency } from '../lib/money';

/**
 * Todo lo que falta pagar del perfil activo, en un solo lugar:
 * lo anotado «Pendiente de pago» (compras de stock y otros gastos), agrupado por proveedor,
 * y los gastos fijos del mes sin confirmar. Nada de esto toca el saldo real hasta que se paga.
 */
export function Pendientes() {
  const { open } = useSheets();
  const datos = useDatosPerfilActivo();
  if (!datos) return <TopBar title="Pendientes de pago" back="/" />;
  const hoy = todayISO();
  const finDeMes = `${monthOf(hoy)}-31`;
  const cuentas = porId(datos.cuentas);
  const programados = porId(datos.programados);
  const monedaDe = (cuentaId: string): Currency => cuentas.get(cuentaId)?.moneda ?? datos.perfil?.moneda ?? 'UYU';
  const grupos = agruparPorPagar(datos.porPagar, monedaDe);
  // Los fijos se pagan con su propia confirmación: acá solo se muestran, así no se cuentan dos veces.
  const fijos = datos.vencimientos
    .filter((v) => v.estado === 'pendiente' && v.fecha <= finDeMes && programados.get(v.programadoId)?.sentido === 'gasto')
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));

  const totales = new Map<Currency, number>();
  const sumar = (m: Currency, n: number) => totales.set(m, (totales.get(m) ?? 0) + n);
  for (const g of grupos) sumar(g.moneda as Currency, g.total);
  for (const v of fijos) sumar(monedaDe(programados.get(v.programadoId)!.cuentaId), v.importe);
  const nada = grupos.length === 0 && fijos.length === 0;

  const fila = (d: PorPagar, moneda: Currency) => (
    <button key={d.id} type="button" className="row" onClick={() => open('pagar', d.id)} aria-label={`${d.concepto}, ${formatMoney(d.importe, moneda)}. Pagar`}>
      <span className="row-icon pending" aria-hidden="true">
        {d.stockId ? <Boxes size={18} /> : <ReceiptText size={18} />}
      </span>
      <span className="row-body">
        <span className="row-title">{d.descripcion || d.concepto}</span>
        <br />
        <span className="row-sub">{formatDate(d.fecha, hoy)}</span>
      </span>
      <span className="row-amount num">{formatMoney(d.importe, moneda)}</span>
    </button>
  );

  return (
    <>
      <TopBar title="Pendientes de pago" back="/" />
      <div className="card glass">
        <p className="hero-label">Te falta pagar</p>
        {nada ? (
          <p className="hero-value num">{formatMoney(0, datos.perfil?.moneda ?? 'UYU')}</p>
        ) : (
          [...totales.entries()].map(([m, t], i) => (
            <p key={m} className={i === 0 ? 'hero-value num' : 'hero-sub num'}>
              {i > 0 ? 'y ' : ''}
              {formatMoney(t, m)}
            </p>
          ))
        )}
        <p className="hint">Todavía no se descontó de ninguna cuenta. Se descuenta recién cuando tocás «Pagar».</p>
      </div>

      {nada && (
        <Section title="Nada pendiente">
          <EmptyState
            icon={HandCoins}
            title="Estás al día"
            text="Cuando cargues un gasto o una compra de stock con «Pendiente de pago» marcado, va a aparecer acá hasta que lo pagues."
            action={
              <button type="button" className="btn" onClick={() => open('gasto')}>
                Nuevo gasto
              </button>
            }
          />
        </Section>
      )}

      {grupos.map((g) => {
        const moneda = g.moneda as Currency;
        return (
          <Section
            key={`${g.concepto}|${g.moneda}`}
            title={g.concepto}
            action={
              <button type="button" className="btn chip confirm-btn" onClick={() => open(g.items.length === 1 ? 'pagar' : 'pagar-varios', g.items.map((d) => d.id).join(','))}>
                {g.items.length === 1 ? 'Pagar' : `Pagar todo · ${formatMoney(g.total, moneda)}`}
              </button>
            }
          >
            <div className="list glass">{g.items.map((d) => fila(d, moneda))}</div>
          </Section>
        );
      })}

      {fijos.length > 0 && (
        <Section
          title="Gastos fijos del mes"
          action={
            <a className="btn chip" href="#/fijos">
              Ver todos
            </a>
          }
        >
          <div className="list glass">
            {fijos.map((v) => {
              const p = programados.get(v.programadoId)!;
              return <FilaVencimiento key={v.id} venc={v} programado={p} moneda={cuentas.get(p.cuentaId)?.moneda} hoy={hoy} />;
            })}
          </div>
        </Section>
      )}
    </>
  );
}
