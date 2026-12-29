import { useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Boxes, ChefHat, ChevronLeft, ChevronRight, ClipboardCheck, Pencil, Plus, SearchX, TriangleAlert } from 'lucide-react';
import { useSheets } from '../components/sheets';
import { EmptyState, Section, Segmented, TopBar } from '../components/ui';
import { porId } from '../components/movimientos';
import { useCuentas, useMovimientos, usePerfilActivo, usePorPagar, useProducto, useProductos, useStock } from '../db/consultas';
import { comprasDelMes, quedaPoco, stockActual } from '../db/stock';
import type { MovimientoStock, Producto } from '../db/tipos';
import { formatCantidad } from '../lib/cantidades';
import { describirPresentacion } from '../components/cantidad';
import { addMonths, formatDate, monthOf, nombreDelMes, todayISO } from '../lib/dates';
import { formatMoney } from '../lib/money';

/** Lista de productos del perfil activo con cuánto queda de cada uno. Solo en perfiles de negocio. */
export function Stock() {
  const { open } = useSheets();
  const perfil = usePerfilActivo();
  const productos = useProductos(perfil?.id);
  const movimientos = useStock(perfil?.id);
  if (perfil === undefined || productos === undefined || movimientos === undefined) return <TopBar title="Stock" back="/mas" />;

  if (!perfil || perfil.tipo !== 'negocio') {
    return (
      <>
        <TopBar title="Stock" back="/mas" />
        <EmptyState
          icon={Boxes}
          title="El stock es para perfiles de negocio"
          text={
            perfil
              ? `«${perfil.nombre}» es un perfil personal. Cambiá a un perfil de negocio, o cambiale el tipo en Perfiles.`
              : 'Primero creá un perfil de negocio, por ejemplo «KND Burger».'
          }
          action={
            <a className="btn" href="#/mas/perfiles">
              Ir a Perfiles
            </a>
          }
        />
      </>
    );
  }

  const enUso = productos.filter((p) => !p.archivado);
  const archivados = productos.filter((p) => p.archivado);
  const fila = (p: Producto) => {
    const stock = stockActual(movimientos, p.id);
    const poco = quedaPoco(p, stock);
    return (
      <a key={p.id} className="row" href={`#/mas/stock/${p.id}`}>
        <span className={`row-icon ${poco ? 'overdue' : ''}`} aria-hidden="true">
          {poco ? <TriangleAlert size={18} /> : <Boxes size={18} />}
        </span>
        <span className="row-body">
          <span className="row-title">{p.nombre}</span>
          {poco && (
            <>
              <br />
              <span className="row-sub">
                <span className="overdue">Queda poco</span>
              </span>
            </>
          )}
        </span>
        <span className="row-amount num">{formatCantidad(stock, p.unidad)}</span>
        <ChevronRight size={18} className="chev" aria-hidden="true" />
      </a>
    );
  };

  return (
    <>
      <TopBar
        title="Stock"
        back="/mas"
        actions={
          <button type="button" className="btn icon-btn glass-thin" onClick={() => open('producto')} aria-label="Nuevo producto">
            <Plus size={20} />
          </button>
        }
      />
      {enUso.length > 0 ? (
        <nav className="list glass" aria-label="Productos">
          {enUso.map(fila)}
        </nav>
      ) : (
        <EmptyState
          icon={Boxes}
          title="Sin productos todavía"
          text="Cargá lo que comprás y vendés (pan, carne, bebidas) con su unidad: kg, litros, unidades… La app suma lo que entra y resta lo que sale."
          action={
            <button type="button" className="btn btn-primary" onClick={() => open('producto')}>
              Nuevo producto
            </button>
          }
        />
      )}
      {archivados.length > 0 && (
        <Section title="Archivados">
          <nav className="list glass archivadas" aria-label="Productos archivados">
            {archivados.map(fila)}
          </nav>
        </Section>
      )}
      <p className="hint" style={{ margin: '12px 4px 0' }}>
        Es el stock de {perfil.nombre}. Cada perfil de negocio lleva el suyo.
      </p>
    </>
  );
}

const TIPOS = {
  compra: { titulo: 'Compra', icono: ArrowDownToLine },
  uso: { titulo: 'Consumo', icono: ChefHat },
  venta: { titulo: 'Venta', icono: ArrowUpFromLine },
  ajuste: { titulo: 'Ajuste', icono: ClipboardCheck },
} as const;

/** Ficha de un producto: cuánto hay, los botones para cargar y el historial. */
export function DetalleProducto({ id }: { id: string }) {
  const { open } = useSheets();
  const producto = useProducto(id);
  const movimientos = useStock(producto?.perfilId);
  const plata = useMovimientos(producto?.perfilId);
  const cuentas = useCuentas(producto?.perfilId);
  const deudas = usePorPagar(producto?.perfilId);
  const hoy = todayISO();
  const [mes, setMes] = useState(monthOf(hoy));
  const [ver, setVer] = useState<'todo' | 'compras'>('todo');

  if (producto === undefined || movimientos === undefined || plata === undefined || cuentas === undefined || deudas === undefined) return null;
  if (!producto || producto.borrado) {
    return (
      <>
        <TopBar title="Producto" back="/mas/stock" />
        <EmptyState
          icon={SearchX}
          title="Este producto ya no existe"
          text="Volvé a Stock para ver los que tenés."
          action={
            <a className="btn" href="#/mas/stock">
              Ir a Stock
            </a>
          }
        />
      </>
    );
  }

  const stock = stockActual(movimientos, id);
  const poco = quedaPoco(producto, stock);
  const movs = porId(plata);
  const porPagar = porId(deudas);
  /** La plata de un movimiento de stock: el gasto pagado o, si quedó pendiente, lo que se debe. */
  const plataDe = (m: MovimientoStock) => {
    const mov = m.movimientoId ? movs.get(m.movimientoId) : undefined;
    if (mov) return { importe: mov.importe, cuentaId: mov.cuentaId, pendiente: false };
    const deuda = m.porPagarId ? porPagar.get(m.porPagarId) : undefined;
    if (deuda && deuda.estado === 'pendiente') return { importe: deuda.importe, cuentaId: deuda.cuentaId, pendiente: true };
    return undefined;
  };
  const monedaDe = (cuentaId: string) => cuentas.find((c) => c.id === cuentaId)?.moneda;
  const delMes = comprasDelMes(movimientos, id, mes);
  // Lo gastado en el mes, pagado y pendiente, por moneda de la cuenta (normalmente una sola).
  const comprasMes = movimientos.filter((m) => m.productoId === id && m.tipo === 'compra' && monthOf(m.fecha) === mes);
  let pagadoMes = 0;
  let pendienteMes = 0;
  let monedaMes: ReturnType<typeof monedaDe>;
  for (const m of comprasMes) {
    const p = plataDe(m);
    if (!p) continue;
    monedaMes ??= monedaDe(p.cuentaId);
    if (p.pendiente) pendienteMes += p.importe;
    else pagadoMes += p.importe;
  }
  const historial = movimientos
    .filter((m) => m.productoId === id && (ver === 'todo' || m.tipo === 'compra'))
    .sort((a, b) => (a.fecha !== b.fecha ? (a.fecha < b.fecha ? 1 : -1) : a.creado < b.creado ? 1 : -1));

  return (
    <>
      <TopBar
        title={producto.nombre}
        back="/mas/stock"
        actions={
          <button type="button" className="btn icon-btn glass-thin" onClick={() => open('producto', id)} aria-label="Editar producto">
            <Pencil size={18} />
          </button>
        }
      />

      <div className="kpis">
        <div className="kpi glass">
          <span className="kpi-label">Hay ahora</span>
          <span className={`kpi-value num ${poco ? 'low' : ''}`}>{formatCantidad(stock, producto.unidad)}</span>
          <span className="kpi-note">
            {[
              producto.minimo !== null ? `${poco ? 'Queda poco · ' : ''}mínimo ${formatCantidad(producto.minimo, producto.unidad)}` : 'Sin mínimo de aviso',
              producto.presentacion ? describirPresentacion(producto) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
      </div>

      {producto.archivado ? (
        <p className="hint" style={{ margin: '12px 4px' }}>
          Está archivado: no acepta movimientos nuevos. Para usarlo de nuevo, tocá el lápiz y desarchivalo.
        </p>
      ) : (
        <div className="quick-actions cuatro" style={{ marginTop: 16 }}>
          <button type="button" className="quick glass" onClick={() => open('stock-compra', id)}>
            <span className="quick-icon expense" aria-hidden="true">
              <ArrowDownToLine size={22} />
            </span>
            Compra
          </button>
          <button type="button" className="quick glass" onClick={() => open('stock-uso', id)}>
            <span className="quick-icon expense" aria-hidden="true">
              <ChefHat size={22} />
            </span>
            Consumo
          </button>
          <button type="button" className="quick glass" onClick={() => open('stock-venta', id)}>
            <span className="quick-icon income" aria-hidden="true">
              <ArrowUpFromLine size={22} />
            </span>
            Venta
          </button>
          <button type="button" className="quick glass" onClick={() => open('stock-ajuste', id)}>
            <span className="quick-icon fixed" aria-hidden="true">
              <ClipboardCheck size={22} />
            </span>
            Ajuste
          </button>
        </div>
      )}

      <Section
        title={`Compras de ${nombreDelMes(mes, hoy)}`}
        action={
          <span className="mes-nav">
            <button type="button" className="btn icon-btn glass-thin" onClick={() => setMes(addMonths(mes, -1))} aria-label="Mes anterior">
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="btn icon-btn glass-thin"
              onClick={() => setMes(addMonths(mes, 1))}
              disabled={mes >= monthOf(hoy)}
              aria-label="Mes siguiente"
            >
              <ChevronRight size={18} />
            </button>
          </span>
        }
      >
        <div className="kpis">
          <div className="kpi glass">
            <span className="kpi-label">Pedidos</span>
            <span className="kpi-value num">{delMes.veces === 1 ? '1 vez' : `${delMes.veces} veces`}</span>
            <span className="kpi-note">{delMes.veces > 0 ? `Entraron ${formatCantidad(delMes.cantidad, producto.unidad)}` : 'Sin compras este mes'}</span>
          </div>
          <div className="kpi glass">
            <span className="kpi-label">Gastado</span>
            <span className="kpi-value num">{formatMoney(pagadoMes + pendienteMes, monedaMes)}</span>
            <span className="kpi-note">
              {pendienteMes > 0 ? <span className="overdue">Falta pagar {formatMoney(pendienteMes, monedaMes)}</span> : pagadoMes > 0 ? 'Todo pago' : 'Pagado y pendiente'}
            </span>
          </div>
        </div>
      </Section>

      <Section title="Historial">
        <Segmented
          label="Qué mostrar"
          value={ver}
          onChange={setVer}
          options={[
            { value: 'todo', label: 'Todo' },
            { value: 'compras', label: 'Solo compras' },
          ]}
        />
        <div style={{ height: 8 }} />
        {historial.length > 0 ? (
          <div className="list glass">
            {historial.map((m) => {
              const { titulo, icono: Icon } = TIPOS[m.tipo];
              const p = plataDe(m);
              const detalle = [
                formatDate(m.fecha),
                p ? `${m.tipo === 'compra' ? '−' : '+'}${formatMoney(p.importe, monedaDe(p.cuentaId))}` : null,
                m.tipo === 'compra' && p ? (p.pendiente ? 'Pendiente de pago' : 'Pago') : null,
                m.nota || null,
              ]
                .filter(Boolean)
                .join(' · ');
              const cantidad = `${m.cantidad > 0 ? '+' : '−'}${formatCantidad(Math.abs(m.cantidad), producto.unidad)}`;
              return (
                <button
                  key={m.id}
                  type="button"
                  className="row"
                  onClick={() => open('stock-mov', m.id)}
                  aria-label={`${titulo}: ${cantidad}, ${detalle}. Ver detalle`}
                >
                  <span className={`row-icon ${m.cantidad > 0 ? 'income' : ''}`} aria-hidden="true">
                    <Icon size={18} />
                  </span>
                  <span className="row-body">
                    <span className="row-title">{titulo}</span>
                    <br />
                    <span className="row-sub">{detalle}</span>
                  </span>
                  <span className={`row-amount num ${m.cantidad > 0 ? 'income' : ''}`}>{cantidad}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="hint" style={{ margin: '0 4px' }}>
            Todavía no tiene movimientos. Empezá con una compra (también podés cargarla desde «Nuevo gasto») o, si ya tenés mercadería, con un ajuste que diga cuánto hay.
          </p>
        )}
      </Section>
    </>
  );
}
