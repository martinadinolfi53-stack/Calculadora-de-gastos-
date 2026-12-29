import { useState } from 'react';
import { CantidadField, CompraCantidad, leerCantidad } from '../components/cantidad';
import { Sheet, useSheets } from '../components/sheets';
import { useToast } from '../components/toast';
import { AmountField, Field, Notice } from '../components/ui';
import {
  paraElegir,
  useCategorias,
  useCuentas,
  useMovimiento,
  useMovimientoStock,
  usePerfilActivo,
  useProducto,
  useStock,
  useUltimaCuenta,
  useUnPorPagar,
} from '../db/consultas';
import { ErrorDeDatos } from '../db/servicios';
import { archivarProducto, borrarStock, crearProducto, deshacerBorrarStock, editarProducto, registrarStock, stockActual } from '../db/stock';
import type { DatosProducto } from '../db/stock';
import type { Categoria, Cuenta, Producto, TipoStock } from '../db/tipos';
import { UNIDADES, cantidadEditable, formatCantidad } from '../lib/cantidades';
import { formatDate, todayISO } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { navigate } from '../lib/router';
import { avisarQuedaPoco, cruzoElMinimo, esIPhone, estadoAvisos, pedirPermisoAvisos } from '../lib/avisos';
import type { EstadoAvisos } from '../lib/avisos';
import { FaltaAlgo, FormSheet, leerImporte } from './Formularios';

/* ---------- Producto ---------- */

export function ProductoForm({ id }: { id?: string }) {
  const activo = usePerfilActivo();
  const producto = useProducto(id);
  const movimientos = useStock(id ? producto?.perfilId : undefined);
  const title = id ? 'Editar producto' : 'Nuevo producto';
  if (activo === undefined || producto === undefined || movimientos === undefined) return null;
  if (id && (!producto || producto.borrado)) {
    return (
      <Sheet title={title}>
        <p className="hint">Este producto ya no existe.</p>
      </Sheet>
    );
  }
  if (!id && !activo) return <FaltaAlgo title={title} que="perfil" />;
  const usado = Boolean(producto) && movimientos.some((m) => m.productoId === id);
  return <ProductoCampos perfilId={producto?.perfilId ?? activo!.id} producto={producto ?? undefined} unidadFija={usado} />;
}

const OTRA = '__otra';

function ProductoCampos({ perfilId, producto, unidadFija }: { perfilId: string; producto?: Producto; unidadFija: boolean }) {
  const { closeSaved } = useSheets();
  const { show } = useToast();
  const deLista = !producto || UNIDADES.some((u) => u.id === producto.unidad);
  const [nombre, setNombre] = useState(producto?.nombre ?? '');
  const [eleccion, setEleccion] = useState(producto ? (deLista ? producto.unidad : OTRA) : 'unidad');
  const [otra, setOtra] = useState(deLista ? '' : (producto?.unidad ?? ''));
  const [minimo, setMinimo] = useState(producto?.minimo != null ? cantidadEditable(producto.minimo) : '');
  const [inicial, setInicial] = useState('');
  const [conAviso, setConAviso] = useState(producto?.minimo != null);
  const [conPresentacion, setConPresentacion] = useState(Boolean(producto?.presentacion));
  const [presNombre, setPresNombre] = useState(producto?.presentacion?.nombre ?? '');
  const [presTrae, setPresTrae] = useState(producto?.presentacion ? cantidadEditable(producto.presentacion.equivale) : '');
  const unidad = eleccion === OTRA ? otra.trim() : eleccion;

  const datos = (): DatosProducto => {
    if (unidad === '') throw new ErrorDeDatos('Escribí la unidad, por ejemplo «docena».');
    let presentacion = null;
    if (conPresentacion) {
      if (presNombre.trim() === '') throw new ErrorDeDatos('Escribí cómo se compra, por ejemplo «maple».');
      presentacion = { nombre: presNombre.trim(), equivale: leerCantidad(presTrae, unidad) };
    }
    if (conAviso && minimo.trim() === '') throw new ErrorDeDatos('Escribí con cuánto querés el aviso, o desmarcá «Avisarme cuando quede poco».');
    return { nombre, unidad, minimo: conAviso ? leerCantidad(minimo, unidad, true) : null, presentacion };
  };

  const onSave = async () => {
    if (producto) {
      const anterior: DatosProducto = { nombre: producto.nombre, unidad: producto.unidad, minimo: producto.minimo, presentacion: producto.presentacion ?? null };
      await editarProducto(producto.id, datos());
      closeSaved();
      show('Producto actualizado', () => editarProducto(producto.id, anterior));
    } else {
      const d = datos();
      const nuevo = await crearProducto(perfilId, d, undefined, inicial.trim() === '' ? 0 : leerCantidad(inicial, d.unidad, true));
      // Cerrar la hoja vuelve atrás en el historial: recién después se abre la ficha del producto.
      if (window.history.state?.sheet) window.addEventListener('popstate', () => navigate(`/mas/stock/${nuevo}`), { once: true });
      else navigate(`/mas/stock/${nuevo}`);
      closeSaved();
      show('Producto creado', () => archivarProducto(nuevo));
    }
  };

  const archivar = producto
    ? {
        label: producto.archivado ? 'Desarchivar' : 'Archivar',
        action: async () => {
          const archivado = !producto.archivado;
          await archivarProducto(producto.id, archivado);
          closeSaved();
          show(archivado ? `${producto.nombre} archivado` : `${producto.nombre}: vuelve a estar en uso`, () =>
            archivarProducto(producto.id, !archivado),
          );
        },
      }
    : undefined;

  return (
    <FormSheet title={producto ? 'Editar producto' : 'Nuevo producto'} onSave={onSave} secundaria={archivar}>
      {producto?.archivado && <Notice>Está archivado: no aparece en la lista ni acepta movimientos. Su historial se conserva.</Notice>}
      <Field label="Nombre">
        <input
          className="input"
          autoComplete="off"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder="Por ejemplo: Pan de hamburguesa, Carne picada, Coca-Cola 1,5 L"
        />
      </Field>
      <Field label="Se mide en">
        <select className="input" value={eleccion} onChange={(e) => setEleccion(e.target.value)} disabled={unidadFija}>
          {UNIDADES.map((u) => (
            <option key={u.id} value={u.id}>
              {u.plural === u.singular ? u.singular : `${u.plural[0].toUpperCase()}${u.plural.slice(1)}`}
            </option>
          ))}
          <option value={OTRA}>Otra…</option>
        </select>
      </Field>
      {eleccion === OTRA && (
        <Field label="Unidad">
          <input
            className="input"
            autoComplete="off"
            value={otra}
            onChange={(e) => setOtra(e.target.value)}
            disabled={unidadFija}
            placeholder="Por ejemplo: docena, bolsa, rollo"
          />
        </Field>
      )}
      {unidadFija && <p className="hint">La unidad no se puede cambiar porque ya tiene movimientos.</p>}
      <label className="check">
        <input type="checkbox" checked={conPresentacion} onChange={(e) => setConPresentacion(e.target.checked)} />
        <span>
          Lo compro de otra forma
          <br />
          <span className="row-sub">Por ejemplo, huevos que se usan por unidad pero se compran por maple.</span>
        </span>
      </label>
      {conPresentacion && (
        <>
          <Field label="¿Cómo lo comprás?">
            <input
              className="input"
              autoComplete="off"
              value={presNombre}
              onChange={(e) => setPresNombre(e.target.value)}
              placeholder="Por ejemplo: maple, caja, bolsa"
            />
          </Field>
          <CantidadField
            label={`¿Cuántas ${UNIDADES.find((u) => u.id === unidad)?.plural ?? unidad} trae cada ${presNombre.trim() || 'una'}?`}
            value={presTrae}
            onChange={setPresTrae}
            unidad={unidad || 'unidad'}
          />
          <p className="hint">Al comprar elegís si escribís en {presNombre.trim() || 'esa presentación'} o en {UNIDADES.find((u) => u.id === unidad)?.plural ?? unidad}. El stock se cuenta siempre en {UNIDADES.find((u) => u.id === unidad)?.plural ?? unidad}.</p>
        </>
      )}
      {!producto && (
        <>
          <CantidadField label="¿Cuánto tenés ahora? (opcional)" value={inicial} onChange={setInicial} unidad={unidad || 'unidad'} />
          <p className="hint">
            Lo que ya tenés guardado, por ejemplo 5 kg de carne. Queda como «Stock inicial» en el historial y no mueve plata.
            Después, cada compra suma y cada consumo o venta resta.
          </p>
        </>
      )}
      <label className="check">
        <input type="checkbox" checked={conAviso} onChange={(e) => setConAviso(e.target.checked)} />
        <span>
          Avisarme cuando quede poco
          <br />
          <span className="row-sub">En Stock el producto se marca en rojo con «Queda poco», y te puede llegar una notificación.</span>
        </span>
      </label>
      {conAviso && (
        <>
          <CantidadField label="Avisarme cuando tenga esto o menos" value={minimo} onChange={setMinimo} unidad={unidad || 'unidad'} />
          <AvisosCelular />
        </>
      )}
    </FormSheet>
  );
}

/** Estado de las notificaciones en este celular, con el botón para permitirlas. */
function AvisosCelular() {
  const [estado, setEstado] = useState<EstadoAvisos>(estadoAvisos);
  if (estado === 'permitido') {
    return <p className="hint">Cuando un consumo o una venta lo deje en el mínimo, te llega una notificación a este celular.</p>;
  }
  if (estado === 'bloqueado') {
    return (
      <p className="hint">
        Las notificaciones de esta app están bloqueadas en este celular. Para recibirlas, activalas en los ajustes del celular. Igual lo vas a ver
        marcado en Stock.
      </p>
    );
  }
  if (estado === 'no-disponible') {
    return (
      <p className="hint">
        {esIPhone()
          ? 'Para que también te llegue una notificación en iPhone, agregá la app a la pantalla de inicio (Compartir › Agregar a inicio) y abrila desde ahí.'
          : 'Este navegador no muestra notificaciones. Igual lo vas a ver marcado en Stock.'}
      </p>
    );
  }
  return (
    <div className="sugerencia">
      <span>¿Querés que además te llegue una notificación al celular?</span>
      <button type="button" className="btn chip" onClick={async () => setEstado(await pedirPermisoAvisos())}>
        Permitir
      </button>
    </div>
  );
}

/* ---------- Compra, venta y ajuste ---------- */

export function StockForm({ tipo, productoId }: { tipo: TipoStock; productoId?: string }) {
  const producto = useProducto(productoId);
  const movimientos = useStock(producto?.perfilId);
  const cuentas = useCuentas(producto?.perfilId);
  const categorias = useCategorias(producto?.perfilId);
  const ultima = useUltimaCuenta(producto?.perfilId);
  const title = TITULOS[tipo];
  if (producto === undefined || movimientos === undefined || cuentas === undefined || categorias === undefined || ultima === undefined) return null;
  if (!producto || producto.borrado) {
    return (
      <Sheet title={title}>
        <p className="hint">Este producto ya no existe.</p>
      </Sheet>
    );
  }
  if (producto.archivado) {
    return (
      <Sheet title={title}>
        <p className="hint">«{producto.nombre}» está archivado. Desarchivalo para cargarle movimientos.</p>
      </Sheet>
    );
  }
  const elegibles = paraElegir(cuentas);
  const cuentaInicial = elegibles.some((c) => c.id === ultima) ? ultima! : (elegibles[0]?.id ?? '');
  return (
    <StockCampos
      tipo={tipo}
      producto={producto}
      hay={stockActual(movimientos, producto.id)}
      cuentas={elegibles}
      categorias={paraElegir(categorias)}
      cuentaInicial={cuentaInicial}
    />
  );
}

const TITULOS: Record<TipoStock, string> = { compra: 'Compra', uso: 'Consumo', venta: 'Venta', ajuste: 'Ajuste de stock' };
/** Categoría que se propone para la plata, si el perfil la tiene. */
const CATEGORIA_SUGERIDA = { compra: 'Mercadería e insumos', venta: 'Ventas' } as const;

type StockCamposProps = { tipo: TipoStock; producto: Producto; hay: number; cuentas: Cuenta[]; categorias: Categoria[]; cuentaInicial: string };

function StockCampos({ tipo, producto, hay, cuentas, categorias, cuentaInicial }: StockCamposProps) {
  const { closeSaved } = useSheets();
  const { show } = useToast();
  const esAjuste = tipo === 'ajuste';
  const esCompra = tipo === 'compra';
  const esUso = tipo === 'uso';
  // Ajuste y uso nunca mueven plata: lo usado ya se pagó al comprarlo.
  const sinPlata = esAjuste || esUso;
  const clase = esCompra ? 'gasto' : 'ingreso';
  const deClase = categorias.filter((c) => c.clase === clase);
  const sugerida = tipo === 'compra' || tipo === 'venta' ? deClase.find((c) => c.nombre === CATEGORIA_SUGERIDA[tipo]) : undefined;
  const [cantidad, setCantidad] = useState('');
  const [enPresentacion, setEnPresentacion] = useState(Boolean(producto.presentacion));
  const usaPresentacion = esCompra && Boolean(producto.presentacion) && enPresentacion;
  const [fecha, setFecha] = useState(todayISO());
  const [nota, setNota] = useState('');
  // Mientras la persona no los toca, la casilla, la cuenta y la categoría siguen lo propuesto:
  // las listas pueden terminar de cargar después de abrir la hoja.
  const [conPlataElegido, setConPlata] = useState<boolean | null>(null);
  const [importe, setImporte] = useState('');
  const [cuentaElegida, setCuentaId] = useState<string | null>(null);
  const [categoriaElegida, setCategoriaId] = useState<string | null>(null);
  const [pendienteElegido, setPendiente] = useState(false);
  const conPlata = !sinPlata && cuentas.length > 0 && (conPlataElegido ?? true);
  const cuentaId = cuentaElegida !== null && cuentas.some((c) => c.id === cuentaElegida) ? cuentaElegida : cuentaInicial;
  const categoriaId = categoriaElegida ?? sugerida?.id ?? '';
  const moneda = cuentas.find((c) => c.id === cuentaId)?.moneda ?? 'UYU';
  // La mercadería entra ya y la plata se paga después (a fin de mes, por ejemplo).
  const pendiente = esCompra && conPlata && pendienteElegido;
  const hayTexto = formatCantidad(hay, producto.unidad);

  const onSave = async () => {
    const leida = leerCantidad(cantidad, usaPresentacion ? producto.presentacion!.nombre : producto.unidad, esAjuste);
    const id = await registrarStock(producto.id, {
      tipo,
      cantidad: leida,
      enPresentacion: usaPresentacion,
      fecha,
      nota,
      plata: conPlata ? { importe: leerImporte(importe), cuentaId, categoriaId: categoriaId || null, pendiente } : null,
    });
    closeSaved();
    // Si con esto llegó al mínimo, notificación en el celular (si la persona la permitió).
    const despues = esAjuste ? leida : esCompra ? hay : hay - leida;
    if (cruzoElMinimo(producto.minimo, hay, despues)) {
      void avisarQuedaPoco(
        producto.id,
        `Queda poco: ${producto.nombre}`,
        `Hay ${formatCantidad(despues, producto.unidad)} y tu mínimo es ${formatCantidad(producto.minimo!, producto.unidad)}. Acordate de comprar.`,
      );
    }
    const texto = esAjuste
      ? 'Stock ajustado'
      : esUso
        ? 'Consumo guardado'
        : pendiente
          ? 'Compra guardada · queda pendiente de pago'
          : `${TITULOS[tipo]} guardada${conPlata ? (esCompra ? ' con su gasto' : ' con su ingreso') : ''}`;
    show(texto, () => borrarStock(id));
  };

  return (
    <FormSheet title={`${TITULOS[tipo]} · ${producto.nombre}`} onSave={onSave}>
      <p className="hint">
        Hay <strong>{hayTexto}</strong>
        {esAjuste
          ? '. Contá lo que tenés y escribí cuánto hay: la app guarda la diferencia.'
          : esUso
            ? '. Anotá lo que usaste para trabajar (por ejemplo, los huevos de las tortas de hoy): se resta del stock. La plata no cambia, porque ya la pagaste al comprarlo.'
            : '.'}
      </p>
      {esCompra ? (
        <CompraCantidad producto={producto} value={cantidad} onChange={setCantidad} enPresentacion={enPresentacion} onPresentacion={setEnPresentacion} />
      ) : (
        <CantidadField
          label={esAjuste ? '¿Cuánto hay al contar?' : esUso ? '¿Cuánto usaste?' : '¿Cuánto sale?'}
          value={cantidad}
          onChange={setCantidad}
          unidad={producto.unidad}
        />
      )}
      {!sinPlata && (
        <>
          <label className="check">
            <input type="checkbox" checked={conPlata} onChange={(e) => setConPlata(e.target.checked)} disabled={cuentas.length === 0} />
            <span>
              {esCompra ? 'Anotar también el gasto' : 'Anotar también el ingreso'}
              <br />
              <span className="row-sub">
                {cuentas.length === 0
                  ? 'Para anotar la plata, primero creá una cuenta en Cuentas.'
                  : esCompra
                    ? 'Desmarcalo si ya lo cargaste como gasto.'
                    : 'Desmarcalo si ya lo cargaste como ingreso o si no la cobraste.'}
              </span>
            </span>
          </label>
          {conPlata && esCompra && (
            <label className="check">
              <input type="checkbox" checked={pendienteElegido} onChange={(e) => setPendiente(e.target.checked)} />
              <span>
                Pendiente de pago
                <br />
                <span className="row-sub">
                  {pendienteElegido
                    ? 'La mercadería entra al stock, pero la plata no se toca hasta que la pagues desde Pendientes de pago.'
                    : 'Marcalo si se la pagás al proveedor más adelante, por ejemplo a fin de mes.'}
                </span>
              </span>
            </label>
          )}
          {conPlata && (
            <>
              <AmountField
                label={pendiente ? 'Total a pagar' : esCompra ? 'Total pagado' : 'Total cobrado'}
                value={importe}
                onChange={setImporte}
                tone={esCompra ? 'expense' : 'income'}
                currency={moneda}
              />
              <Field label={pendiente ? 'Cuenta con la que pensás pagarla' : esCompra ? 'Cuenta' : 'Cuenta que recibe'}>
                <select className="input" value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
                  {cuentas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                      {c.moneda === 'USD' ? ' (USD)' : ''}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Categoría">
                <select className="input" value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
                  <option value="">Sin categoría</option>
                  {deClase.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
        </>
      )}
      <Field label="Fecha">
        <input className="input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required />
      </Field>
      <Field label={pendiente ? 'Proveedor (opcional)' : 'Nota (opcional)'}>
        <input
          className="input"
          autoComplete="off"
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          placeholder={
            esAjuste ? 'Por ejemplo: se venció, conteo de fin de mes' : esCompra ? (pendiente ? 'Por ejemplo: Panadería La Espiga' : 'Por ejemplo: proveedor') : esUso ? 'Por ejemplo: producción del día' : 'Por ejemplo: cliente'
          }
        />
      </Field>
    </FormSheet>
  );
}

/* ---------- Detalle de un movimiento de stock ---------- */

/** Ver un movimiento de stock y borrarlo. Para corregirlo: borrar y cargarlo de nuevo. */
export function StockMovSheet({ id }: { id?: string }) {
  const { closeSaved, replace } = useSheets();
  const { show } = useToast();
  const mov = useMovimientoStock(id);
  const producto = useProducto(mov?.productoId);
  const plata = useMovimiento(mov?.movimientoId ?? undefined);
  const cuentas = useCuentas(mov?.perfilId);
  const deuda = useUnPorPagar(mov?.porPagarId ?? undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (mov === undefined || producto === undefined || plata === undefined || cuentas === undefined || deuda === undefined) return null;
  if (!mov || mov.borrado || !producto) {
    return (
      <Sheet title="Movimiento de stock">
        <p className="hint">Este movimiento ya no existe.</p>
      </Sheet>
    );
  }
  const titulo = TITULOS[mov.tipo];
  const cantidad = `${mov.cantidad > 0 ? '+' : '−'}${formatCantidad(Math.abs(mov.cantidad), producto.unidad)}`;
  const plataVigente = plata && !plata.borrado ? plata : null;
  const cuenta = plataVigente ? cuentas.find((c) => c.id === plataVigente.cuentaId) : undefined;

  const borrar = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await borrarStock(mov.id);
      closeSaved();
      show(plataVigente ? `Movimiento borrado, con su ${plataVigente.clase}` : 'Movimiento borrado', () => deshacerBorrarStock(mov.id));
    } catch (e) {
      setError(e instanceof ErrorDeDatos ? e.message : 'No se pudo borrar. Probá de nuevo.');
      if (!(e instanceof ErrorDeDatos)) console.error(e);
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={`${titulo} · ${producto.nombre}`}
      footer={
        <>
          <button type="button" className="btn btn-danger" onClick={borrar} disabled={busy}>
            Borrar
          </button>
          <button type="button" className="btn btn-primary" onClick={closeSaved}>
            Listo
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="kpi-value num">{cantidad}</p>
        <p className="hint">
          {formatDate(mov.fecha)}
          {mov.nota ? ` · ${mov.nota}` : ''}
        </p>
        {deuda && !deuda.borrado && deuda.estado === 'pendiente' ? (
          <div className="sugerencia">
            <span>
              Quedó pendiente de pago: {formatMoney(deuda.importe, cuentas.find((c) => c.id === deuda.cuentaId)?.moneda)}
              {deuda.concepto ? ` a ${deuda.concepto}` : ''}.
            </span>
            <button type="button" className="btn chip" onClick={() => replace('pagar', deuda.id)}>
              Pagar
            </button>
          </div>
        ) : plataVigente ? (
          <div className="sugerencia">
            <span>
              Se anotó {plataVigente.clase === 'gasto' ? 'un gasto' : 'un ingreso'} de {formatMoney(plataVigente.importe, cuenta?.moneda)}
              {cuenta ? ` en ${cuenta.nombre}` : ''}.
            </span>
            <button type="button" className="btn chip" onClick={() => replace(plataVigente.clase, plataVigente.id)}>
              Ver {plataVigente.clase}
            </button>
          </div>
        ) : (
          (mov.tipo === 'compra' || mov.tipo === 'venta') && <p className="hint">No se anotó plata con este movimiento.</p>
        )}
        <p className="hint">
          {deuda && !deuda.borrado && deuda.estado === 'pendiente'
            ? 'Para corregirlo, borralo y cargalo de nuevo. Borrar quita también lo pendiente de pago, y podés deshacerlo.'
            : plataVigente
            ? `Para corregirlo, borralo y cargalo de nuevo. Borrar quita también ${plataVigente.clase === 'gasto' ? 'el gasto' : 'el ingreso'}, y podés deshacerlo.`
            : 'Para corregirlo, borralo y cargalo de nuevo. Podés deshacerlo.'}
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
