import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Users, Wallet } from 'lucide-react';
import { Sheet, useSheets } from '../components/sheets';
import { useToast } from '../components/toast';
import { AmountField, EmptyState, Field, Notice, Segmented } from '../components/ui';
import { COLORES, HUE_POR_DEFECTO, ICONOS } from '../components/perfil-visual';
import { PerfilAvatar } from '../components/PerfilAvatar';
import { achicarFoto } from '../lib/foto';
import {
  paraElegir,
  useCategoria,
  useCategorias,
  useCuenta,
  useCuentas,
  useMovimiento,
  useMovimientos,
  usePerfil,
  usePerfilActivo,
  useProductos,
  usePerfiles,
  useProgramado,
  useProgramados,
  useUltimaCuenta,
  useVencimiento,
  useVencimientos,
} from '../db/consultas';
import {
  ErrorDeDatos,
  archivarCategoria,
  archivarCuenta,
  archivarPerfil,
  borrarMovimiento,
  crearCategoria,
  desarchivarCuenta,
  desarchivarPerfil,
  renombrarCategoria,
  borrarProgramado,
  confirmarVencimiento,
  crearCuenta,
  crearProgramado,
  deshacerBorrarProgramado,
  editarProgramado,
  omitirVencimiento,
  proximoPendiente,
  reabrirVencimiento,
  crearPerfil,
  deshacerBorrado,
  editarCuenta,
  editarMovimiento,
  editarPerfil,
  elegirPerfilActivo,
  registrarMovimiento,
} from '../db/servicios';
import type { DatosMovimiento, DatosProgramado } from '../db/servicios';
import type { Categoria, ClaseCategoria, Cuenta, Movimiento, Perfil, Programado, TipoCuenta, Vencimiento } from '../db/tipos';
import { saldoCuenta } from '../lib/saldos';
import { PERIODICIDADES } from '../lib/recurrencias';
import type { Periodicidad, Unidad } from '../lib/recurrencias';
import { navigate } from '../lib/router';
import type { Currency } from '../lib/money';
import { formatMoney, parseAmount } from '../lib/money';
import { addDays, formatDate, todayISO } from '../lib/dates';
import { CompraCantidad, leerCantidad } from '../components/cantidad';
import { borrarStock, registrarStock } from '../db/stock';
import { anotarPorPagar, borrarPorPagar } from '../db/porPagar';
import type { Producto } from '../db/tipos';

type FormSheetProps = {
  title: string;
  children: ReactNode;
  /** Valida y guarda. Si lanza ErrorDeDatos, su mensaje se muestra en la hoja. */
  onSave?: () => Promise<void>;
  /** Solo al editar: borra el registro. */
  onDelete?: () => Promise<void>;
  /** Para hojas que todavía no guardan: en qué entrega se habilita «Guardar». */
  pendiente?: string;
  /** Texto del botón principal; por defecto «Guardar». */
  guardar?: string;
  /** Otra acción en el lugar de «Borrar», por ejemplo «Omitir». */
  secundaria?: { label: string; action: () => Promise<void> };
};

/**
 * Formulario dentro de una hoja. Cualquier cambio lo marca como «con datos sin guardar»,
 * así al cerrarlo se pregunta antes de descartar. Guardar se bloquea mientras guarda,
 * para que dos toques seguidos no creen dos registros.
 */
export function FormSheet({ title, children, onSave, onDelete, pendiente, guardar = 'Guardar', secundaria }: FormSheetProps) {
  const { requestClose, setDirty } = useSheets();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const formId = `form-${title.replace(/\s+/g, '-').toLowerCase()}`;

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof ErrorDeDatos ? e.message : 'No se pudo guardar. Probá de nuevo.');
      if (!(e instanceof ErrorDeDatos)) console.error(e);
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (onSave) run(onSave);
  };

  return (
    <Sheet
      title={title}
      footerClass={onDelete || secundaria ? 'with-delete' : undefined}
      footer={
        <>
          {onDelete && (
            <button type="button" className="btn btn-danger" onClick={() => run(onDelete)} disabled={busy}>
              Borrar
            </button>
          )}
          {secundaria && (
            <button type="button" className="btn" onClick={() => run(secundaria.action)} disabled={busy}>
              {secundaria.label}
            </button>
          )}
          <button type="button" className="btn" onClick={requestClose}>
            Cancelar
          </button>
          <button
            type="submit"
            form={formId}
            className="btn btn-primary"
            disabled={!onSave || busy}
            aria-describedby={pendiente ? `${formId}-aviso` : undefined}
          >
            {busy ? 'Guardando…' : guardar}
          </button>
        </>
      }
    >
      <form id={formId} className="stack" onSubmit={onSubmit} onInput={() => {
          setDirty(true);
          setError('');
        }} noValidate>
        {children}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {pendiente && (
          <div id={`${formId}-aviso`}>
            <Notice>{pendiente}</Notice>
          </div>
        )}
      </form>
    </Sheet>
  );
}

/** Hoja que explica qué falta crear antes, con el botón para crearlo. */
export function FaltaAlgo({ title, que }: { title: string; que: 'perfil' | 'cuenta' }) {
  const { replace } = useSheets();
  return (
    <Sheet title={title}>
      {que === 'perfil' ? (
        <EmptyState
          icon={Users}
          title="Primero creá un perfil"
          text="Los gastos y las cuentas viven dentro de un perfil, por ejemplo «Personal»."
          action={
            <button type="button" className="btn btn-primary" onClick={() => replace('perfil')}>
              Nuevo perfil
            </button>
          }
        />
      ) : (
        <EmptyState
          icon={Wallet}
          title="Primero creá una cuenta"
          text="Elegí de dónde sale o adónde entra la plata: Itaú, BROU, efectivo…"
          action={
            <button type="button" className="btn btn-primary" onClick={() => replace('cuenta')}>
              Nueva cuenta
            </button>
          }
        />
      )}
    </Sheet>
  );
}

export const leerImporte = (texto: string): number => {
  const cents = parseAmount(texto);
  if (cents === null || cents === 0) throw new ErrorDeDatos('Escribí el importe, por ejemplo 1.250,50.');
  return cents;
};

/** Centésimos → texto para editar: 125050 → "1250,50". */
export const importeEditable = (cents: number): string =>
  `${Math.trunc(cents / 100)}${cents % 100 ? `,${String(cents % 100).padStart(2, '0')}` : ''}`;

/* ---------- Gasto e ingreso ---------- */

/** Nuevo gasto, nuevo ingreso y su edición comparten la misma hoja: solo cambian textos y color. */
export function MovimientoForm({ tipo, id }: { tipo: 'gasto' | 'ingreso'; id?: string }) {
  const activo = usePerfilActivo();
  const movimiento = useMovimiento(id);
  // Al editar se usa el perfil del movimiento, no el activo: nada se cruza entre perfiles.
  const perfilId = id ? movimiento?.perfilId : activo?.id;
  const cuentas = useCuentas(perfilId);
  const categorias = useCategorias(perfilId);
  const ultima = useUltimaCuenta(perfilId);
  // Solo al cargar uno nuevo: fijos pendientes del mismo tipo que podrían ser este mismo movimiento.
  const vencimientos = useVencimientos(id ? undefined : perfilId);
  const programados = useProgramados(id ? undefined : perfilId);
  // Solo al cargar un gasto nuevo en un perfil de negocio: puede ser una compra de mercadería.
  const perfil = usePerfil(perfilId);
  const productos = useProductos(!id && tipo === 'gasto' && perfil?.tipo === 'negocio' ? perfilId : undefined);
  const title = `${id ? 'Editar' : 'Nuevo'} ${tipo}`;

  if (
    activo === undefined ||
    movimiento === undefined ||
    cuentas === undefined ||
    categorias === undefined ||
    ultima === undefined ||
    vencimientos === undefined ||
    programados === undefined ||
    perfil === undefined ||
    productos === undefined
  ) {
    return null; // Cargando: es cuestión de milisegundos.
  }
  if (id && (!movimiento || movimiento.borrado)) {
    return (
      <Sheet title={title}>
        <p className="hint">Este movimiento ya no existe.</p>
      </Sheet>
    );
  }
  if (!perfilId) return <FaltaAlgo title={title} que="perfil" />;
  // Archivadas no se ofrecen, salvo la que ya tiene el movimiento que se edita.
  const elegibles = paraElegir(cuentas, movimiento?.cuentaId);
  if (elegibles.length === 0) return <FaltaAlgo title={title} que="cuenta" />;

  const cuentaInicial =
    movimiento?.cuentaId ?? (elegibles.some((c) => c.id === ultima) ? ultima! : elegibles[0].id);
  const vigentes = new Map(programados.filter((p) => p.sentido === tipo).map((p) => [p.id, p]));
  const enUnaSemana = addDays(todayISO(), 7);
  const sugeridos = vencimientos
    .filter((v) => v.estado === 'pendiente' && vigentes.has(v.programadoId) && v.fecha <= enUnaSemana)
    .sort((a, b) => (a.fecha < b.fecha ? -1 : 1))
    .slice(0, 2);
  return (
    <MovimientoCampos
      sugeridos={sugeridos}
      tipo={movimiento?.clase ?? tipo}
      perfilId={perfilId}
      movimiento={movimiento ?? undefined}
      cuentas={elegibles}
      categorias={paraElegir(categorias, movimiento?.categoriaId)}
      cuentaInicial={cuentaInicial}
      productos={perfil?.tipo === 'negocio' ? productos.filter((p) => !p.archivado && p.perfilId === perfilId) : []}
      esNegocio={perfil?.tipo === 'negocio'}
    />
  );
}

type CamposProps = {
  tipo: 'gasto' | 'ingreso';
  perfilId: string;
  movimiento?: Movimiento;
  cuentas: Cuenta[];
  categorias: Categoria[];
  cuentaInicial: string;
  sugeridos: Vencimiento[];
  /** Productos a los que puede entrar la compra; vacío si no corresponde. */
  productos: Producto[];
  esNegocio: boolean;
};

function MovimientoCampos({ tipo, perfilId, movimiento, cuentas, categorias, cuentaInicial, sugeridos, productos, esNegocio }: CamposProps) {
  const { closeSaved, replace } = useSheets();
  const { show } = useToast();
  const esGasto = tipo === 'gasto';
  const nombre = esGasto ? 'Gasto' : 'Ingreso';
  const [importe, setImporte] = useState(movimiento ? importeEditable(movimiento.importe) : '');
  const [concepto, setConcepto] = useState(movimiento?.concepto ?? '');
  const [cuentaId, setCuentaId] = useState(cuentaInicial);
  const [categoriaId, setCategoriaId] = useState(movimiento?.categoriaId ?? '');
  const [fecha, setFecha] = useState(movimiento?.fecha ?? todayISO());
  const [descripcion, setDescripcion] = useState(movimiento?.descripcion ?? '');
  const [observaciones, setObservaciones] = useState(movimiento?.observaciones ?? '');
  const moneda = cuentas.find((c) => c.id === cuentaId)?.moneda ?? 'UYU';
  // Compra de mercadería: el gasto y la entrada al stock se guardan juntos.
  const ofrecerStock = esGasto && !movimiento;
  const [esStock, setEsStock] = useState(false);
  const [productoId, setProductoId] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [enPresentacion, setEnPresentacion] = useState(true);
  const producto = productos.find((p) => p.id === productoId) ?? productos[0];
  const conStock = esStock && producto !== undefined;
  // Pendiente de pago: el gasto ya se hizo (o la mercadería ya llegó), pero la plata sale después.
  const ofrecerPendiente = esGasto && !movimiento;
  const [pendiente, setPendiente] = useState(false);

  const marcarStock = (marcado: boolean) => {
    setEsStock(marcado);
    const mercaderia = categorias.find((c) => c.clase === 'gasto' && c.nombre === 'Mercadería e insumos');
    if (marcado && !categoriaId && mercaderia) setCategoriaId(mercaderia.id);
  };

  const datos = (): DatosMovimiento => ({
    clase: tipo,
    cuentaId,
    importe: leerImporte(importe),
    fecha,
    concepto,
    categoriaId: categoriaId || null,
    descripcion,
    observaciones,
  });

  const onSave = async () => {
    if (movimiento) {
      const anterior: DatosMovimiento = { ...movimiento };
      await editarMovimiento(movimiento.id, datos());
      closeSaved();
      show(`${nombre} actualizado`, () => editarMovimiento(movimiento.id, anterior));
    } else if (conStock) {
      const d = datos();
      const stockId = await registrarStock(producto.id, {
        tipo: 'compra',
        cantidad: leerCantidad(cantidad, producto.presentacion && enPresentacion ? producto.presentacion.nombre : producto.unidad),
        enPresentacion: Boolean(producto.presentacion) && enPresentacion,
        fecha: d.fecha,
        nota: d.observaciones,
        plata: { importe: d.importe, cuentaId: d.cuentaId, categoriaId: d.categoriaId, concepto: d.concepto, descripcion: d.descripcion, pendiente },
      });
      closeSaved();
      show(
        pendiente ? `${producto.nombre} entró al stock · queda pendiente de pago` : `Gasto guardado y ${producto.nombre} entró al stock`,
        () => borrarStock(stockId),
      );
    } else if (pendiente) {
      const { clase: _clase, ...d } = datos();
      const nuevo = await anotarPorPagar(perfilId, d);
      closeSaved();
      show('Anotado en Pendientes de pago', () => borrarPorPagar(nuevo));
    } else {
      const nuevo = await registrarMovimiento(perfilId, datos());
      closeSaved();
      show(`${nombre} guardado`, () => borrarMovimiento(nuevo));
    }
  };

  const onDelete = movimiento
    ? async () => {
        await borrarMovimiento(movimiento.id);
        closeSaved();
        show(`${nombre} borrado`, () => deshacerBorrado(movimiento.id));
      }
    : undefined;

  return (
    <FormSheet title={`${movimiento ? 'Editar' : 'Nuevo'} ${tipo}`} onSave={onSave} onDelete={onDelete}>
      {movimiento?.porPagarId && (
        <Notice>Es el pago de algo que estaba pendiente. Si lo borrás, vuelve a Pendientes de pago.</Notice>
      )}
      {movimiento?.stockId && (
        <Notice>
          Se anotó junto con {esGasto ? 'una compra' : 'una venta'} de stock. Si lo borrás acá, el stock no cambia: para deshacer las dos
          cosas, borrá el movimiento desde Stock.
        </Notice>
      )}
      {/* Para no registrar dos veces lo mismo: si es un fijo pendiente, mejor confirmarlo desde ahí. */}
      {sugeridos.map((v) => (
        <div key={v.id} className="sugerencia">
          <span>
            ¿Es {esGasto ? 'el pago de' : ''} «{v.nombre}» del {formatDate(v.fecha)}?
          </span>
          <button type="button" className="btn chip" onClick={() => replace('confirmar', v.id)}>
            {esGasto ? 'Sí, pagarlo' : 'Sí, cobrarlo'}
          </button>
        </div>
      ))}
      <AmountField label="Importe" value={importe} onChange={setImporte} tone={esGasto ? 'expense' : 'income'} currency={moneda} />
      <Field label={esGasto ? 'Establecimiento o concepto' : 'Origen o concepto'}>
        <input
          className="input"
          autoComplete="off"
          value={concepto}
          onChange={(e) => setConcepto(e.target.value)}
          placeholder={esGasto ? 'Por ejemplo: Ta-Ta, UTE, farmacia' : 'Por ejemplo: sueldo, venta'}
        />
      </Field>
      {ofrecerPendiente && (
        <label className="check">
          <input type="checkbox" checked={pendiente} onChange={(e) => setPendiente(e.target.checked)} />
          <span>
            Pendiente de pago
            <br />
            <span className="row-sub">
              {pendiente
                ? 'No se descuenta de ninguna cuenta: queda en Pendientes de pago hasta que toques «Pagar».'
                : 'Marcalo si lo vas a pagar más adelante, por ejemplo a fin de mes.'}
            </span>
          </span>
        </label>
      )}
      <Field label={pendiente ? 'Cuenta con la que pensás pagarlo' : esGasto ? 'Cuenta' : 'Cuenta que recibe'}>
        <select className="input" value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
          {cuentas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
              {c.moneda === 'USD' ? ' (USD)' : ''}
              {c.archivada ? ' · archivada' : ''}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Categoría">
        <select className="input" value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
          <option value="">Sin categoría</option>
          {categorias
            .filter((c) => c.clase === tipo)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
                {c.archivada ? ' · archivada' : ''}
              </option>
            ))}
        </select>
      </Field>
      {ofrecerStock && esNegocio && productos.length === 0 && (
        <p className="hint">¿Es mercadería? Si creás el producto en Más › Stock, desde acá la compra entra al stock sola.</p>
      )}
      {ofrecerStock && productos.length > 0 && (
        <>
          <label className="check">
            <input type="checkbox" checked={esStock} onChange={(e) => marcarStock(e.target.checked)} />
            <span>
              Es compra de mercadería para el stock
              <br />
              <span className="row-sub">
                {pendiente
                  ? 'Al guardar, la mercadería entra al stock y la plata queda pendiente de pago.'
                  : 'Al guardar, se anota el gasto y la mercadería entra al stock, todo junto.'}
              </span>
            </span>
          </label>
          {conStock && (
            <>
              <Field label="Producto">
                <select className="input" value={producto.id} onChange={(e) => setProductoId(e.target.value)}>
                  {productos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </Field>
              <CompraCantidad producto={producto} value={cantidad} onChange={setCantidad} enPresentacion={enPresentacion} onPresentacion={setEnPresentacion} />
            </>
          )}
        </>
      )}
      <Field label={pendiente ? 'Fecha (cuándo lo recibiste)' : 'Fecha'}>
        <input className="input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required />
      </Field>
      <details className="more" open={Boolean(movimiento?.descripcion || movimiento?.observaciones) || undefined}>
        <summary>Más detalles</summary>
        <div className="stack">
          {esGasto && (
            <Field label="Descripción">
              <input className="input" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
            </Field>
          )}
          <Field label="Observaciones">
            <textarea className="input" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} />
          </Field>
        </div>
      </details>
    </FormSheet>
  );
}

/* ---------- Hojas que todavía no guardan (fases siguientes) ---------- */

/** Lista de cuentas del perfil activo para las hojas que todavía son vista previa. */
function CuentaSelectPrevia({ label }: { label: string }) {
  const activo = usePerfilActivo();
  const cuentas = paraElegir(useCuentas(activo?.id) ?? []);
  return (
    <Field label={label}>
      <select className="input" defaultValue="">
        <option value="" disabled>
          {cuentas.length ? 'Elegí una cuenta' : 'Primero creá una cuenta'}
        </option>
        {cuentas.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nombre}
          </option>
        ))}
      </select>
    </Field>
  );
}

type TipoTransferencia = 'cuentas' | 'tarjeta' | 'perfiles';

export function TransferenciaForm() {
  const [importe, setImporte] = useState('');
  const [tipo, setTipo] = useState<TipoTransferencia>('cuentas');
  return (
    <FormSheet title="Transferir" pendiente="Vista previa: las transferencias se guardan a partir de la Fase 6.">
      <Segmented
        label="Tipo de transferencia"
        value={tipo}
        onChange={setTipo}
        options={[
          { value: 'cuentas', label: 'Entre cuentas' },
          { value: 'tarjeta', label: 'Pagar tarjeta' },
          { value: 'perfiles', label: 'Entre perfiles' },
        ]}
      />
      <AmountField label="Importe" value={importe} onChange={setImporte} />
      <CuentaSelectPrevia label="Desde" />
      {tipo === 'perfiles' ? (
        <Field label="Hacia el perfil">
          <select className="input" defaultValue="">
            <option value="" disabled>
              Elegí el perfil
            </option>
          </select>
        </Field>
      ) : (
        <CuentaSelectPrevia label={tipo === 'tarjeta' ? 'Tarjeta de crédito' : 'Hacia'} />
      )}
      <Field label="Nombre">
        <input
          className="input"
          autoComplete="off"
          placeholder={
            tipo === 'tarjeta' ? 'Por ejemplo: Visa octubre' : tipo === 'perfiles' ? 'Por ejemplo: Sueldo de la hamburguesería' : 'Opcional'
          }
        />
      </Field>
      <Field label="Fecha">
        <input className="input" type="date" defaultValue={todayISO()} />
      </Field>
      <p className="hint">
        {tipo === 'cuentas' && 'Mover plata entre tus cuentas no cuenta como gasto ni como ingreso.'}
        {tipo === 'tarjeta' && 'Lo que compraste con la tarjeta ya se contó como gasto; el pago solo baja la deuda.'}
        {tipo === 'perfiles' &&
          'Sale del negocio como «Retiro» y entra en el perfil personal como ingreso. En el resumen consolidado no se cuenta dos veces.'}
      </p>
    </FormSheet>
  );
}

/* ---------- Gastos fijos e ingresos recurrentes ---------- */

export function ProgramadoForm({ sentido, id }: { sentido: 'gasto' | 'ingreso'; id?: string }) {
  const activo = usePerfilActivo();
  const programado = useProgramado(id);
  const perfilId = id ? programado?.perfilId : activo?.id;
  const cuentas = useCuentas(perfilId);
  const categorias = useCategorias(perfilId);
  const vencimientos = useVencimientos(perfilId);
  const ultima = useUltimaCuenta(perfilId);
  const esGasto = (programado?.sentido ?? sentido) === 'gasto';
  const title = `${id ? 'Editar' : 'Nuevo'} ${esGasto ? 'gasto fijo' : 'ingreso recurrente'}`;

  if (
    activo === undefined ||
    programado === undefined ||
    cuentas === undefined ||
    categorias === undefined ||
    vencimientos === undefined ||
    ultima === undefined
  ) {
    return null;
  }
  if (id && (!programado || programado.borrado)) {
    return (
      <Sheet title={title}>
        <p className="hint">Este {esGasto ? 'gasto fijo' : 'ingreso recurrente'} ya no existe.</p>
      </Sheet>
    );
  }
  if (!perfilId) return <FaltaAlgo title={title} que="perfil" />;
  const elegibles = paraElegir(cuentas, programado?.cuentaId);
  if (elegibles.length === 0) return <FaltaAlgo title={title} que="cuenta" />;

  const proximo = programado
    ? proximoPendiente(vencimientos.filter((v) => v.programadoId === programado.id), todayISO())?.fecha ?? programado.fechaAncla
    : todayISO();
  const cuentaInicial = programado?.cuentaId ?? (elegibles.some((c) => c.id === ultima) ? ultima! : elegibles[0].id);
  return (
    <ProgramadoCampos
      title={title}
      sentido={programado?.sentido ?? sentido}
      perfilId={perfilId}
      programado={programado ?? undefined}
      cuentas={elegibles}
      categorias={paraElegir(categorias, programado?.categoriaId)}
      cuentaInicial={cuentaInicial}
      proximo={proximo}
    />
  );
}

type ProgramadoCamposProps = {
  title: string;
  sentido: 'gasto' | 'ingreso';
  perfilId: string;
  programado?: Programado;
  cuentas: Cuenta[];
  categorias: Categoria[];
  cuentaInicial: string;
  proximo: string;
};

function ProgramadoCampos({ title, sentido, perfilId, programado, cuentas, categorias, cuentaInicial, proximo: proximoInicial }: ProgramadoCamposProps) {
  const { closeSaved } = useSheets();
  const { show } = useToast();
  const esGasto = sentido === 'gasto';
  const nombreTipo = esGasto ? 'Gasto fijo' : 'Ingreso recurrente';
  const [nombre, setNombre] = useState(programado?.nombre ?? '');
  const [importe, setImporte] = useState(programado ? importeEditable(programado.importe) : '');
  const [periodicidad, setPeriodicidad] = useState<Periodicidad>(programado?.periodicidad ?? 'mensual');
  const [cada, setCada] = useState(String(programado?.frecuencia.cada ?? 1));
  const [unidad, setUnidad] = useState<Unidad>(programado?.frecuencia.unidad ?? 'meses');
  const [proximo, setProximo] = useState(proximoInicial);
  const [cuentaId, setCuentaId] = useState(cuentaInicial);
  const [categoriaId, setCategoriaId] = useState(programado?.categoriaId ?? '');
  const [observaciones, setObservaciones] = useState(programado?.observaciones ?? '');
  const moneda = cuentas.find((c) => c.id === cuentaId)?.moneda ?? 'UYU';

  const datos = (): DatosProgramado => ({
    sentido,
    nombre,
    importe: leerImporte(importe),
    cuentaId,
    categoriaId: categoriaId || null,
    periodicidad,
    cada: Number(cada),
    unidad,
    proximo,
    observaciones,
  });

  const onSave = async () => {
    if (programado) {
      await editarProgramado(programado.id, datos());
      closeSaved();
      show(`${nombreTipo} actualizado`);
    } else {
      const nuevo = await crearProgramado(perfilId, datos());
      closeSaved();
      show(`${nombreTipo} guardado`, () => borrarProgramado(nuevo));
    }
  };

  const onDelete = programado
    ? async () => {
        await borrarProgramado(programado.id);
        closeSaved();
        navigate('/fijos');
        show(`${nombreTipo} borrado`, () => deshacerBorrarProgramado(programado.id));
      }
    : undefined;

  return (
    <FormSheet title={title} onSave={onSave} onDelete={onDelete}>
      <Field label="Nombre">
        <input
          className="input"
          autoComplete="off"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder={esGasto ? 'Por ejemplo: UTE, alquiler' : 'Por ejemplo: Sueldo'}
        />
      </Field>
      <AmountField label="Importe estimado" value={importe} onChange={setImporte} tone={esGasto ? 'expense' : 'income'} currency={moneda} />
      <Field label="Periodicidad">
        <select className="input" value={periodicidad} onChange={(e) => setPeriodicidad(e.target.value as Periodicidad)}>
          {PERIODICIDADES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </select>
      </Field>
      {periodicidad === 'personalizado' && (
        <div className="pair">
          <Field label="Cada">
            <input className="input" type="number" inputMode="numeric" min={1} value={cada} onChange={(e) => setCada(e.target.value)} />
          </Field>
          <Field label="Unidad">
            <select className="input" value={unidad} onChange={(e) => setUnidad(e.target.value as Unidad)}>
              <option value="dias">Días</option>
              <option value="semanas">Semanas</option>
              <option value="meses">Meses</option>
            </select>
          </Field>
        </div>
      )}
      <Field label="Próximo vencimiento">
        <input className="input" type="date" value={proximo} onChange={(e) => setProximo(e.target.value)} required />
      </Field>
      <Field label={esGasto ? 'Cuenta habitual' : 'Cuenta que recibe'}>
        <select className="input" value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
          {cuentas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
              {c.moneda === 'USD' ? ' (USD)' : ''}
              {c.archivada ? ' · archivada' : ''}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Categoría">
        <select className="input" value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
          <option value="">Sin categoría</option>
          {categorias
            .filter((c) => c.clase === sentido)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
                {c.archivada ? ' · archivada' : ''}
              </option>
            ))}
        </select>
      </Field>
      <details className="more" open={Boolean(programado?.observaciones) || undefined}>
        <summary>Más detalles</summary>
        <Field label="Observaciones">
          <textarea className="input" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} />
        </Field>
      </details>
      <p className="hint">
        {programado
          ? 'Los cambios valen para lo pendiente; los pagos ya hechos quedan como estaban.'
          : esGasto
            ? 'Cada vencimiento queda pendiente hasta que toques «Pagar». Nunca se descuenta solo.'
            : 'El ingreso no suma al saldo hasta que confirmes que lo recibiste.'}
      </p>
    </FormSheet>
  );
}

/** Confirmar el pago de un gasto fijo (o el cobro de un ingreso recurrente). */
export function ConfirmarForm({ id }: { id?: string }) {
  const venc = useVencimiento(id);
  const programado = useProgramado(venc?.programadoId);
  const cuentas = useCuentas(venc?.perfilId);
  if (venc === undefined || programado === undefined || cuentas === undefined) return null;
  if (!venc || !programado || venc.borrado) {
    return (
      <Sheet title="Confirmar">
        <p className="hint">Este vencimiento ya no existe.</p>
      </Sheet>
    );
  }
  const esGasto = programado.sentido === 'gasto';
  const title = esGasto ? 'Confirmar pago' : 'Confirmar cobro';
  if (venc.estado !== 'pendiente') {
    return (
      <Sheet title={title}>
        <p className="hint">Este vencimiento ya está {venc.estado === 'pagado' ? (esGasto ? 'pago' : 'cobrado') : 'omitido'}.</p>
      </Sheet>
    );
  }
  const activas = paraElegir(cuentas);
  if (activas.length === 0) return <FaltaAlgo title={title} que="cuenta" />;
  const cuentaInicial = activas.some((c) => c.id === programado.cuentaId) ? programado.cuentaId : activas[0].id;
  return <ConfirmarCampos title={title} venc={venc} esGasto={esGasto} cuentas={activas} cuentaInicial={cuentaInicial} />;
}

type ConfirmarCamposProps = { title: string; venc: Vencimiento; esGasto: boolean; cuentas: Cuenta[]; cuentaInicial: string };

function ConfirmarCampos({ title, venc, esGasto, cuentas, cuentaInicial }: ConfirmarCamposProps) {
  const { closeSaved } = useSheets();
  const { show } = useToast();
  const [importe, setImporte] = useState(importeEditable(venc.importe));
  const [cuentaId, setCuentaId] = useState(cuentaInicial);
  const [fecha, setFecha] = useState(todayISO());
  const moneda = cuentas.find((c) => c.id === cuentaId)?.moneda ?? 'UYU';

  const onSave = async () => {
    const movimientoId = await confirmarVencimiento(venc.id, { importe: leerImporte(importe), cuentaId, fecha });
    closeSaved();
    show(`${venc.nombre}: ${esGasto ? 'pago registrado' : 'cobro registrado'}`, () => borrarMovimiento(movimientoId));
  };

  const omitir = async () => {
    await omitirVencimiento(venc.id);
    closeSaved();
    show(`${venc.nombre}: omitido`, () => reabrirVencimiento(venc.id));
  };

  return (
    <FormSheet title={title} onSave={onSave} guardar="Confirmar" secundaria={{ label: 'Omitir', action: omitir }}>
      <p className="hint">
        <strong>{venc.nombre}</strong> · {venc.fecha < todayISO() ? 'venció' : 'vence'} el {formatDate(venc.fecha)}
      </p>
      <AmountField label={esGasto ? 'Importe pagado' : 'Importe cobrado'} value={importe} onChange={setImporte} tone={esGasto ? 'expense' : 'income'} currency={moneda} />
      <Field label={esGasto ? 'Cuenta' : 'Cuenta que recibe'}>
        <select className="input" value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
          {cuentas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
              {c.moneda === 'USD' ? ' (USD)' : ''}
              {c.archivada ? ' · archivada' : ''}
            </option>
          ))}
        </select>
      </Field>
      <Field label={esGasto ? 'Fecha de pago' : 'Fecha de cobro'}>
        <input className="input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required />
      </Field>
      <p className="hint">
        {esGasto
          ? '«Confirmar» registra el gasto y lo descuenta de la cuenta. «Omitir» lo saltea este período sin mover plata.'
          : '«Confirmar» registra el ingreso en la cuenta. «Omitir» lo saltea este período sin mover plata.'}
      </p>
    </FormSheet>
  );
}

/* ---------- Cuentas ---------- */

const TIPOS_CUENTA: [TipoCuenta, string][] = [
  ['banco', 'Cuenta bancaria'],
  ['efectivo', 'Efectivo'],
  ['billetera', 'Billetera digital'],
  ['ahorro', 'Ahorro'],
  ['credito', 'Tarjeta de crédito'],
];

export function CuentaForm({ id }: { id?: string }) {
  const activo = usePerfilActivo();
  const cuenta = useCuenta(id);
  const movimientos = useMovimientos(id ? cuenta?.perfilId : undefined);
  const title = id ? 'Editar cuenta' : 'Nueva cuenta';
  if (activo === undefined || cuenta === undefined || movimientos === undefined) return null;
  if (id && (!cuenta || cuenta.borrado)) {
    return (
      <Sheet title={title}>
        <p className="hint">Esta cuenta ya no existe.</p>
      </Sheet>
    );
  }
  if (!id && !activo) return <FaltaAlgo title={title} que="perfil" />;
  const tieneMovimientos = Boolean(cuenta && movimientos.some((m) => m.cuentaId === cuenta.id));
  const saldo = cuenta ? saldoCuenta(cuenta, movimientos) : 0;
  return (
    <CuentaCampos perfilId={cuenta?.perfilId ?? activo!.id} cuenta={cuenta ?? undefined} monedaFija={tieneMovimientos} saldoHoy={saldo} />
  );
}

type CuentaCamposProps = { perfilId: string; cuenta?: Cuenta; monedaFija: boolean; saldoHoy: number };

function CuentaCampos({ perfilId, cuenta, monedaFija, saldoHoy }: CuentaCamposProps) {
  const { closeSaved } = useSheets();
  const { show } = useToast();
  const [nombre, setNombre] = useState(cuenta?.nombre ?? '');
  const [tipo, setTipo] = useState<TipoCuenta>(cuenta?.tipo ?? 'banco');
  const [moneda, setMoneda] = useState<Currency>(cuenta?.moneda ?? 'UYU');
  const [saldo, setSaldo] = useState(cuenta && cuenta.saldoInicial !== 0 ? importeEditable(Math.abs(cuenta.saldoInicial)) : '');
  const esCredito = tipo === 'credito';

  const onSave = async () => {
    const cents = saldo.trim() === '' ? 0 : parseAmount(saldo);
    if (cents === null) throw new ErrorDeDatos('Revisá el saldo, por ejemplo 15.000 o 1.250,50.');
    // La deuda de una tarjeta se guarda en negativo: es plata que se debe.
    const datos = { nombre, tipo, moneda, saldoInicial: esCredito ? -cents : cents };
    if (cuenta) {
      await editarCuenta(cuenta.id, datos);
      closeSaved();
      show('Cuenta actualizada');
    } else {
      await crearCuenta(perfilId, datos);
      closeSaved();
      show('Cuenta creada');
    }
  };

  // Archivar no borra nada y se deshace desde el aviso o desde «Archivadas».
  const archivar = cuenta
    ? cuenta.archivada
      ? {
          label: 'Desarchivar',
          action: async () => {
            await desarchivarCuenta(cuenta.id);
            closeSaved();
            show(`${cuenta.nombre}: vuelve a estar en uso`, () => archivarCuenta(cuenta.id));
          },
        }
      : {
          label: 'Archivar',
          action: async () => {
            await archivarCuenta(cuenta.id);
            closeSaved();
            show(`${cuenta.nombre} archivada`, () => desarchivarCuenta(cuenta.id));
          },
        }
    : undefined;

  return (
    <FormSheet title={cuenta ? 'Editar cuenta' : 'Nueva cuenta'} onSave={onSave} secundaria={archivar}>
      {cuenta?.archivada && (
        <Notice>Está archivada: no aparece para cargar gastos ni ingresos. Sus movimientos se conservan.</Notice>
      )}
      <Field label="Nombre">
        <input
          className="input"
          autoComplete="off"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder="Por ejemplo: Itaú, BROU, Efectivo"
        />
      </Field>
      <Field label="Tipo">
        <select className="input" value={tipo} onChange={(e) => setTipo(e.target.value as TipoCuenta)}>
          {TIPOS_CUENTA.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      {monedaFija ? (
        <p className="hint">
          Moneda: {moneda === 'UYU' ? 'pesos (UYU)' : 'dólares (USD)'}. No se puede cambiar porque la cuenta ya tiene movimientos.
        </p>
      ) : (
        <Segmented
          label="Moneda"
          value={moneda}
          onChange={setMoneda}
          options={[
            { value: 'UYU', label: 'Pesos (UYU)' },
            { value: 'USD', label: 'Dólares (USD)' },
          ]}
        />
      )}
      <AmountField
        label={cuenta ? (esCredito ? 'Deuda al crearla' : 'Saldo al crearla') : esCredito ? 'Deuda actual' : 'Saldo actual'}
        value={saldo}
        onChange={setSaldo}
        currency={moneda}
      />
      <p className="hint">
        {cuenta
          ? 'Es el punto de partida. Si lo cambiás, el saldo de hoy se recalcula con todos los movimientos.'
          : esCredito
            ? 'Las compras con tarjeta se cuentan como gasto el día que comprás; la deuda baja cuando la pagás.'
            : 'Es el punto de partida: desde acá la app suma y resta tus movimientos.'}
      </p>
      {cuenta && !cuenta.archivada && (
        <p className="hint">
          «Archivar» la saca de la lista cuando ya no la usás, sin borrar sus movimientos.
          {saldoHoy !== 0 &&
            ` Hoy tiene ${formatMoney(Math.abs(saldoHoy), cuenta.moneda)}${saldoHoy < 0 ? ' en contra' : ''}: aunque la archives, ese saldo sigue contando en el total.`}
        </p>
      )}
    </FormSheet>
  );
}

/* ---------- Categorías ---------- */

export function CategoriaForm({ id }: { id?: string }) {
  const activo = usePerfilActivo();
  const categoria = useCategoria(id);
  const title = id ? 'Editar categoría' : 'Nueva categoría';
  if (activo === undefined || categoria === undefined) return null;
  if (id && (!categoria || categoria.borrado)) {
    return (
      <Sheet title={title}>
        <p className="hint">Esta categoría ya no existe.</p>
      </Sheet>
    );
  }
  if (!id && !activo) return <FaltaAlgo title={title} que="perfil" />;
  return <CategoriaCampos perfilId={categoria?.perfilId ?? activo!.id} categoria={categoria ?? undefined} />;
}

function CategoriaCampos({ perfilId, categoria }: { perfilId: string; categoria?: Categoria }) {
  const { closeSaved } = useSheets();
  const { show } = useToast();
  const [nombre, setNombre] = useState(categoria?.nombre ?? '');
  const [clase, setClase] = useState<ClaseCategoria>(categoria?.clase ?? 'gasto');

  const onSave = async () => {
    if (categoria) {
      const anterior = categoria.nombre;
      await renombrarCategoria(categoria.id, nombre);
      closeSaved();
      const nuevo = nombre.trim();
      if (anterior !== nuevo) show(`«${anterior}» ahora se llama «${nuevo}»`, () => renombrarCategoria(categoria.id, anterior));
    } else {
      const nueva = await crearCategoria(perfilId, { nombre, clase });
      closeSaved();
      show('Categoría creada', () => archivarCategoria(nueva));
    }
  };

  const archivar = categoria
    ? {
        label: categoria.archivada ? 'Desarchivar' : 'Archivar',
        action: async () => {
          const archivada = !categoria.archivada;
          await archivarCategoria(categoria.id, archivada);
          closeSaved();
          show(
            archivada ? `${categoria.nombre} archivada` : `${categoria.nombre}: vuelve a estar en uso`,
            () => archivarCategoria(categoria.id, !archivada),
          );
        },
      }
    : undefined;

  return (
    <FormSheet title={categoria ? 'Editar categoría' : 'Nueva categoría'} onSave={onSave} secundaria={archivar}>
      {categoria?.archivada && <Notice>Está archivada: no aparece al cargar. Los movimientos que la usan la siguen mostrando.</Notice>}
      <Field label="Nombre">
        <input
          className="input"
          autoComplete="off"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder={clase === 'gasto' ? 'Por ejemplo: Mascotas, Gimnasio' : 'Por ejemplo: Aguinaldo, Alquiler cobrado'}
        />
      </Field>
      {!categoria && (
        <Segmented
          label="Es de"
          value={clase}
          onChange={setClase}
          options={[
            { value: 'gasto', label: 'Gastos' },
            { value: 'ingreso', label: 'Ingresos' },
          ]}
        />
      )}
      <p className="hint">
        {categoria
          ? 'Si le cambiás el nombre, cambia también en los movimientos que ya la usan. «Archivar» la saca de la lista sin tocar esos movimientos.'
          : 'Aparece al cargar un gasto o un ingreso, según lo que elijas.'}
      </p>
    </FormSheet>
  );
}

/* ---------- Perfiles ---------- */

export function PerfilForm({ id }: { id?: string }) {
  const perfil = usePerfil(id);
  const perfiles = usePerfiles();
  if (perfil === undefined || perfiles === undefined) return null;
  if (id && (!perfil || perfil.borrado)) {
    return (
      <Sheet title="Editar perfil">
        <p className="hint">Este perfil ya no existe.</p>
      </Sheet>
    );
  }
  return <PerfilCampos perfil={perfil ?? undefined} primero={perfiles.length === 0} />;
}

function PerfilCampos({ perfil, primero }: { perfil?: Perfil; primero: boolean }) {
  const { closeSaved } = useSheets();
  const activo = usePerfilActivo();
  const { show } = useToast();
  const [nombre, setNombre] = useState(perfil?.nombre ?? (primero ? 'Personal' : ''));
  const [tipo, setTipo] = useState<'personal' | 'negocio'>(perfil?.tipo ?? (primero ? 'personal' : 'negocio'));
  const [hue, setHue] = useState(perfil?.color ?? HUE_POR_DEFECTO);
  const [icono, setIcono] = useState(perfil?.icono ?? (primero ? 'user' : 'store'));
  const [foto, setFoto] = useState<string | null>(perfil?.foto ?? null);
  const [errorFoto, setErrorFoto] = useState('');

  const elegirFoto = async (archivo: File | undefined) => {
    if (!archivo) return;
    setErrorFoto('');
    try {
      setFoto(await achicarFoto(archivo));
    } catch (e) {
      setErrorFoto((e as Error).message);
    }
  };

  const onSave = async () => {
    const datos = { nombre, tipo, color: hue, icono, foto };
    if (perfil) {
      await editarPerfil(perfil.id, datos);
      closeSaved();
      show('Perfil actualizado');
      return;
    }
    const nuevo = await crearPerfil(datos);
    // Quien crea un perfil casi siempre quiere empezar a usarlo.
    await elegirPerfilActivo(nuevo);
    closeSaved();
    show(`Perfil creado: ahora estás en ${nombre.trim()}`);
    // Pide al navegador que no borre los datos para liberar espacio (en algunos navegadores lo pregunta).
    if (primero) navigator.storage?.persist?.().catch(() => undefined);
  };

  const archivar = perfil
    ? perfil.archivado
      ? {
          label: 'Desarchivar',
          action: async () => {
            await desarchivarPerfil(perfil.id);
            closeSaved();
            show(`${perfil.nombre}: vuelve a estar en uso`, () => archivarPerfil(perfil.id));
          },
        }
      : {
          label: 'Archivar',
          action: async () => {
            const eraActivo = activo?.id === perfil.id;
            await archivarPerfil(perfil.id);
            closeSaved();
            show(`${perfil.nombre} archivado`, async () => {
              await desarchivarPerfil(perfil.id);
              if (eraActivo) await elegirPerfilActivo(perfil.id);
            });
          },
        }
    : undefined;

  return (
    <FormSheet title={perfil ? 'Editar perfil' : 'Nuevo perfil'} onSave={onSave} secundaria={archivar}>
      {perfil?.archivado && (
        <Notice>Está archivado: no aparece para elegir. Sus cuentas y movimientos se conservan.</Notice>
      )}
      <Field label="Nombre">
        <input
          className="input"
          autoComplete="off"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder="Por ejemplo: Personal, KND Burger"
        />
      </Field>
      <Segmented
        label="Tipo"
        value={tipo}
        onChange={setTipo}
        options={[
          { value: 'personal', label: 'Personal' },
          { value: 'negocio', label: 'Negocio' },
        ]}
      />
      {!perfil && (
        <p className="hint">
          {tipo === 'personal'
            ? 'Arranca con categorías como Supermercado, Servicios, Transporte y Sueldo.'
            : 'Arranca con categorías como Mercadería e insumos, Sueldos, Impuestos y Ventas.'}
        </p>
      )}
      {perfil && !perfil.archivado && (
        <p className="hint">«Archivar» lo saca de la lista cuando ya no lo usás, sin borrar sus cuentas ni sus movimientos.</p>
      )}
      <div className="field">
        <span>Color</span>
        <div className="swatches" role="group" aria-label="Color">
          {COLORES.map((c) => (
            <button
              key={c.hue}
              type="button"
              className="swatch"
              style={{ background: `hsl(${c.hue} 78% 52%)` }}
              aria-pressed={hue === c.hue}
              aria-label={c.nombre}
              onClick={() => setHue(c.hue)}
            />
          ))}
        </div>
      </div>
      <div className="field">
        <span>Ícono</span>
        <div className="swatches" role="group" aria-label="Ícono">
          {ICONOS.map(({ id, icon: Icon, nombre: etiqueta }) => (
            <button
              key={id}
              type="button"
              className="btn icon-btn"
              aria-pressed={icono === id}
              aria-label={etiqueta}
              onClick={() => setIcono(id)}
              style={icono === id ? { background: `hsl(${hue} 78% 52%)`, color: '#fff' } : undefined}
            >
              <Icon size={20} />
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Foto</span>
        <div className="foto-perfil">
          <PerfilAvatar perfil={{ icono, color: hue, foto }} conColor size={56} />
          <label className="btn">
            {foto ? 'Cambiar foto' : 'Elegir foto'}
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                elegirFoto(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          {foto && (
            <button type="button" className="btn" onClick={() => setFoto(null)}>
              Quitar foto
            </button>
          )}
        </div>
        {errorFoto ? (
          <p className="hint" role="alert">{errorFoto}</p>
        ) : (
          <p className="hint">Opcional. Si no ponés foto, se muestra el ícono.</p>
        )}
      </div>
    </FormSheet>
  );
}

export function SelectorPerfil() {
  const { replace, closeSaved } = useSheets();
  const perfiles = usePerfiles();
  const activo = usePerfilActivo();
  if (perfiles === undefined || activo === undefined) return null;

  const elegir = async (id: string) => {
    await elegirPerfilActivo(id);
    closeSaved();
  };

  return (
    <Sheet title="Perfiles">
      {perfiles.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Todavía no hay perfiles"
          text="Creá uno para tus finanzas personales y otro por cada negocio. Cambiás entre ellos desde acá."
          action={
            <button type="button" className="btn btn-primary" onClick={() => replace('perfil')}>
              Nuevo perfil
            </button>
          }
        />
      ) : (
        <div className="stack">
          <div className="list glass" role="group" aria-label="Elegí el perfil">
            {perfiles.map((p) => {
              const esActivo = p.id === activo?.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  className="row"
                  aria-current={esActivo || undefined}
                  onClick={() => elegir(p.id)}
                >
                  <PerfilAvatar perfil={p} conColor />
                  <span className="row-body">
                    <span className="row-title">{p.nombre}</span>
                    <br />
                    <span className="row-sub">{p.tipo === 'personal' ? 'Personal' : 'Negocio'}</span>
                  </span>
                  {esActivo && <span className="row-sub">Activo</span>}
                </button>
              );
            })}
          </div>
          <button type="button" className="btn" onClick={() => replace('perfil')}>
            Nuevo perfil
          </button>
        </div>
      )}
    </Sheet>
  );
}
