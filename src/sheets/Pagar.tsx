import { useState } from 'react';
import { Sheet, useSheets } from '../components/sheets';
import { useToast } from '../components/toast';
import { AmountField, Field } from '../components/ui';
import { paraElegir, useCuentas, usePorPagar, useUnPorPagar } from '../db/consultas';
import { borrarPorPagar, deshacerBorrarPorPagar, deshacerPago, pagarPorPagar } from '../db/porPagar';
import type { Cuenta, PorPagar } from '../db/tipos';
import { formatDate, todayISO } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { FaltaAlgo, FormSheet, importeEditable, leerImporte } from './Formularios';

/** Cuentas en las que se puede pagar: activas y en la misma moneda que lo anotado. */
function cuentasParaPagar(cuentas: Cuenta[], cuentaAnotada: string) {
  const moneda = cuentas.find((c) => c.id === cuentaAnotada)?.moneda;
  return paraElegir(cuentas).filter((c) => !moneda || c.moneda === moneda);
}

function SelectCuenta({ cuentas, value, onChange }: { cuentas: Cuenta[]; value: string; onChange: (id: string) => void }) {
  return (
    <Field label="Pagar con">
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {cuentas.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nombre}
            {c.moneda === 'USD' ? ' (USD)' : ''}
          </option>
        ))}
      </select>
    </Field>
  );
}

/* ---------- Pagar uno ---------- */

export function PagarForm({ id }: { id?: string }) {
  const deuda = useUnPorPagar(id);
  const cuentas = useCuentas(deuda?.perfilId);
  if (deuda === undefined || cuentas === undefined) return null;
  if (!deuda || deuda.borrado) {
    return (
      <Sheet title="Pagar">
        <p className="hint">Este pendiente ya no existe.</p>
      </Sheet>
    );
  }
  if (deuda.estado !== 'pendiente') {
    return (
      <Sheet title="Pagar">
        <p className="hint">«{deuda.concepto}» ya está pago. Su gasto está en Movimientos.</p>
      </Sheet>
    );
  }
  const elegibles = cuentasParaPagar(cuentas, deuda.cuentaId);
  if (elegibles.length === 0) return <FaltaAlgo title="Pagar" que="cuenta" />;
  const inicial = elegibles.some((c) => c.id === deuda.cuentaId) ? deuda.cuentaId : elegibles[0].id;
  return <PagarCampos deuda={deuda} cuentas={elegibles} cuentaInicial={inicial} />;
}

function PagarCampos({ deuda, cuentas, cuentaInicial }: { deuda: PorPagar; cuentas: Cuenta[]; cuentaInicial: string }) {
  const { closeSaved } = useSheets();
  const { show } = useToast();
  const [importe, setImporte] = useState(importeEditable(deuda.importe));
  const [cuentaId, setCuentaId] = useState(cuentaInicial);
  const [fecha, setFecha] = useState(todayISO());
  const moneda = cuentas.find((c) => c.id === cuentaId)?.moneda ?? 'UYU';

  const onSave = async () => {
    const pagos = await pagarPorPagar([deuda.id], { cuentaId, fecha, importe: leerImporte(importe) });
    closeSaved();
    show(`${deuda.concepto}: pago registrado`, () => deshacerPago(pagos));
  };

  const borrar = async () => {
    await borrarPorPagar(deuda.id);
    closeSaved();
    show(deuda.stockId ? 'Pendiente borrado, con su compra de stock' : 'Pendiente borrado', () => deshacerBorrarPorPagar(deuda.id));
  };

  return (
    <FormSheet title="Pagar" onSave={onSave} guardar="Pagar" secundaria={{ label: 'Borrar', action: borrar }}>
      <p className="hint">
        <strong>{deuda.concepto}</strong>
        {deuda.descripcion ? ` · ${deuda.descripcion}` : ''}
        <br />
        Anotado el {formatDate(deuda.fecha)}
      </p>
      <AmountField label="Importe pagado" value={importe} onChange={setImporte} tone="expense" currency={moneda} />
      <SelectCuenta cuentas={cuentas} value={cuentaId} onChange={setCuentaId} />
      <Field label="Fecha de pago">
        <input className="input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required />
      </Field>
      <p className="hint">
        «Pagar» registra el gasto y lo descuenta de la cuenta.
        {deuda.stockId ? ' «Borrar» quita también la compra del stock.' : ' «Borrar» lo quita si lo anotaste por error.'}
      </p>
    </FormSheet>
  );
}

/* ---------- Pagar varios juntos (todo lo de un proveedor) ---------- */

/** id: los ids de los pendientes separados por coma. */
export function PagarVariosForm({ id }: { id?: string }) {
  const ids = (id ?? '').split(',').filter(Boolean);
  const primera = useUnPorPagar(ids[0]);
  const todos = usePorPagar(primera?.perfilId);
  const cuentas = useCuentas(primera?.perfilId);
  if (primera === undefined || todos === undefined || cuentas === undefined) return null;
  const deudas = todos
    .filter((d) => ids.includes(d.id) && d.estado === 'pendiente')
    .sort((a, b) => (a.fecha !== b.fecha ? (a.fecha < b.fecha ? -1 : 1) : a.creado < b.creado ? -1 : 1));
  if (!primera || deudas.length === 0) {
    return (
      <Sheet title="Pagar todo">
        <p className="hint">No queda nada pendiente acá.</p>
      </Sheet>
    );
  }
  const elegibles = cuentasParaPagar(cuentas, deudas[0].cuentaId);
  if (elegibles.length === 0) return <FaltaAlgo title="Pagar todo" que="cuenta" />;
  const inicial = elegibles.some((c) => c.id === deudas[0].cuentaId) ? deudas[0].cuentaId : elegibles[0].id;
  return <PagarVariosCampos deudas={deudas} cuentas={elegibles} cuentaInicial={inicial} />;
}

function PagarVariosCampos({ deudas, cuentas, cuentaInicial }: { deudas: PorPagar[]; cuentas: Cuenta[]; cuentaInicial: string }) {
  const { closeSaved } = useSheets();
  const { show } = useToast();
  const [elegidos, setElegidos] = useState(() => new Set(deudas.map((d) => d.id)));
  const [cuentaId, setCuentaId] = useState(cuentaInicial);
  const [fecha, setFecha] = useState(todayISO());
  const moneda = cuentas.find((c) => c.id === cuentaId)?.moneda ?? 'UYU';
  const marcadas = deudas.filter((d) => elegidos.has(d.id));
  const total = marcadas.reduce((t, d) => t + d.importe, 0);

  const alternar = (id: string, marcado: boolean) => {
    const nuevo = new Set(elegidos);
    if (marcado) nuevo.add(id);
    else nuevo.delete(id);
    setElegidos(nuevo);
  };

  const onSave = async () => {
    const pagos = await pagarPorPagar(
      marcadas.map((d) => d.id),
      { cuentaId, fecha },
    );
    closeSaved();
    show(`${pagos.length === 1 ? 'Pago registrado' : `${pagos.length} pagos registrados`} · ${formatMoney(total, moneda)}`, () => deshacerPago(pagos));
  };

  return (
    <FormSheet title={`Pagar a ${deudas[0].concepto}`} onSave={marcadas.length > 0 ? onSave : undefined} guardar={`Pagar ${formatMoney(total, moneda)}`}>
      <div className="stack">
        {deudas.map((d) => (
          <label key={d.id} className="check">
            <input type="checkbox" checked={elegidos.has(d.id)} onChange={(e) => alternar(d.id, e.target.checked)} />
            <span>
              <span className="num">{formatMoney(d.importe, moneda)}</span>
              <br />
              <span className="row-sub">
                {formatDate(d.fecha)}
                {d.descripcion ? ` · ${d.descripcion}` : ''}
              </span>
            </span>
          </label>
        ))}
      </div>
      <SelectCuenta cuentas={cuentas} value={cuentaId} onChange={setCuentaId} />
      <Field label="Fecha de pago">
        <input className="input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required />
      </Field>
      <p className="hint">
        Cada uno queda como su propio gasto, con la fecha de pago, así el historial no se mezcla. Si alguno costó distinto, desmarcalo y
        pagalo aparte para cambiar el importe.
      </p>
    </FormSheet>
  );
}
