import { CalendarClock, Minus, Plus, ReceiptText, Users, Wallet } from 'lucide-react';
import { useSheets } from '../components/sheets';
import { EmptyState, Section, TopBar } from '../components/ui';
import { ListaMovimientos, porId } from '../components/movimientos';
import { useDatosPerfilActivo } from '../db/consultas';
import { navigate } from '../lib/router';
import { formatMoney } from '../lib/money';
import type { Currency } from '../lib/money';
import { monthOf, todayISO } from '../lib/dates';
import { ordenarRecientes, pendientesHasta, proyeccionPorMoneda, resumenPorMoneda } from '../lib/saldos';
import { FilaVencimiento } from '../components/vencimientos';
import type { Resumen } from '../lib/saldos';

// Sin cuentas todavía no hay saldos que calcular: se muestra «—» en vez de inventar un $ 0.
const NO_DATA = '—';

export function Inicio() {
  const { open } = useSheets();
  const datos = useDatosPerfilActivo();
  const perfil = datos?.perfil;
  const resumen = datos ? resumenPorMoneda(datos.cuentas, datos.movimientos, monthOf(todayISO())) : new Map<Currency, Resumen>();
  const moneda: Currency = perfil?.moneda ?? 'UYU';
  const principal = resumen.get(moneda);
  // Otra moneda (por ejemplo dólares) se muestra aparte: no se convierte ni se suma.
  const otras = [...resumen.entries()].filter(([m]) => m !== moneda);
  const valor = (cents: number | undefined) => (cents === undefined ? NO_DATA : formatMoney(cents, moneda));
  const ultimos = datos ? [...datos.movimientos].sort(ordenarRecientes).slice(0, 5) : [];

  // Lo pendiente hasta fin de mes (incluye lo vencido) para el saldo proyectado.
  const hoy = todayISO();
  const cuentas = porId(datos?.cuentas);
  const programados = porId(datos?.programados);
  const pendientes = datos ? pendientesHasta(datos.programados, datos.vencimientos, `${monthOf(hoy)}-31`) : [];
  const proyeccion = proyeccionPorMoneda(resumen, pendientes, (id) => cuentas.get(id)?.moneda, datos?.porPagar).get(moneda);
  const hayPorPagar = Boolean(datos?.porPagar.some((d) => d.estado === 'pendiente'));
  // Las archivadas siguen contando en el saldo, pero no alcanzan para cargar nada nuevo.
  const sinCuentas = Boolean(datos && !datos.cuentas.some((c) => !c.archivada));
  const hayFijos = Boolean(datos && datos.programados.length > 0);
  const proximos = (datos?.vencimientos ?? [])
    .filter((v) => v.estado === 'pendiente' && programados.has(v.programadoId))
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))
    .slice(0, 4);

  return (
    <>
      <TopBar title="Inicio" />

      <div className="card glass">
        <p className="hero-label">Saldo real</p>
        <p className="hero-value num">{valor(principal?.saldoReal)}</p>
        {otras.map(([m, r]) => (
          <p key={m} className="hero-sub num">
            y {formatMoney(r.saldoReal, m)}
          </p>
        ))}
        {principal && principal.deudaTarjetas > 0 && (
          <p className="hint num">Deuda de tarjetas: {formatMoney(principal.deudaTarjetas, moneda)}</p>
        )}
        {datos && !perfil && <p className="hint">Aparece cuando crees tu primer perfil y una cuenta.</p>}
        {perfil && sinCuentas && <p className="hint">Aparece cuando crees tu primera cuenta.</p>}
      </div>

      <div className="kpis" style={{ marginTop: 12 }}>
        <div className="kpi glass">
          <span className="kpi-label">Ingresos del mes</span>
          <span className="kpi-value income num">{valor(principal?.ingresosMes)}</span>
        </div>
        <div className="kpi glass">
          <span className="kpi-label">Gastos del mes</span>
          <span className="kpi-value num">{valor(principal?.gastosMes)}</span>
        </div>
        <div className="kpi glass projected">
          <span className="kpi-label">Saldo proyectado · estimado</span>
          <span className="kpi-value num">≈ {valor(proyeccion?.saldoProyectado)}</span>
          <span className="kpi-note">A fin de mes, si pagás y cobrás lo pendiente</span>
        </div>
        <a className="kpi glass kpi-link" href="#/pendientes">
          <span className="kpi-label">Pendientes de pago</span>
          <span className="kpi-value num">{valor(proyeccion?.gastosPendientes)}</span>
          <span className="kpi-note">
            {proyeccion && proyeccion.ingresosPendientes > 0
              ? `Por cobrar: ${formatMoney(proyeccion.ingresosPendientes, moneda)}`
              : hayPorPagar
                ? hayFijos
                  ? 'Compras, gastos y fijos sin pagar · Ver'
                  : 'Compras y gastos sin pagar · Ver'
                : hayFijos
                  ? 'Gastos fijos sin pagar · Ver'
                  : 'Lo que falta pagar · Ver'}
          </span>
        </a>
      </div>

      <div className="quick-actions section">
        <button type="button" className="quick glass" onClick={() => open('gasto')}>
          <span className="quick-icon expense" aria-hidden="true">
            <Minus size={24} />
          </span>
          Nuevo gasto
        </button>
        <button type="button" className="quick glass" onClick={() => navigate('/fijos')}>
          <span className="quick-icon fixed" aria-hidden="true">
            <CalendarClock size={24} />
          </span>
          Gastos fijos
        </button>
        <button type="button" className="quick glass" onClick={() => open('ingreso')}>
          <span className="quick-icon income" aria-hidden="true">
            <Plus size={24} />
          </span>
          Nuevo ingreso
        </button>
      </div>

      {datos && !perfil && (
        <Section title="Para empezar">
          <EmptyState
            icon={Users}
            title="Creá tu primer perfil"
            text="Por ejemplo «Personal». Después podés sumar uno por cada negocio, cada uno con sus cuentas y movimientos."
            action={
              <button type="button" className="btn btn-primary" onClick={() => open('perfil')}>
                Nuevo perfil
              </button>
            }
          />
        </Section>
      )}

      {perfil && sinCuentas && (
        <Section title="Para empezar">
          <EmptyState
            icon={Wallet}
            title="Agregá tu primera cuenta"
            text="Itaú, BROU, efectivo, una billetera digital o una tarjeta de crédito, con el saldo que tiene hoy."
            action={
              <button type="button" className="btn btn-primary" onClick={() => open('cuenta')}>
                Nueva cuenta
              </button>
            }
          />
        </Section>
      )}

      <Section
        title="Próximos vencimientos"
        action={
          hayFijos ? (
            <a className="btn chip" href="#/fijos">
              Ver todos
            </a>
          ) : undefined
        }
      >
        {proximos.length > 0 ? (
          <div className="list glass">
            {proximos.map((v) => {
              const p = programados.get(v.programadoId)!;
              return <FilaVencimiento key={v.id} venc={v} programado={p} moneda={cuentas.get(p.cuentaId)?.moneda} hoy={hoy} />;
            })}
          </div>
        ) : (
          <EmptyState
            icon={CalendarClock}
            title="Sin vencimientos"
            text="Agregá tus gastos fijos, como UTE, OSE o el alquiler, y acá vas a ver cuándo vence cada uno."
            action={
              <button type="button" className="btn" onClick={() => open('fijo-gasto')}>
                Agregar gasto fijo
              </button>
            }
          />
        )}
      </Section>

      <Section
        title="Últimos movimientos"
        action={
          ultimos.length > 0 ? (
            <a className="btn chip" href="#/movimientos">
              Ver todos
            </a>
          ) : undefined
        }
      >
        {ultimos.length > 0 && datos ? (
          <ListaMovimientos movimientos={ultimos} cuentas={porId(datos.cuentas)} categorias={porId(datos.categorias)} />
        ) : (
          <EmptyState
            icon={ReceiptText}
            title="Sin movimientos todavía"
            text="Cuando registres un gasto o un ingreso va a aparecer acá."
          />
        )}
      </Section>
    </>
  );
}
