import { Field, Segmented } from './ui';
import type { Producto } from '../db/tipos';
import { ErrorDeDatos } from '../db/servicios';
import { ESCALA, definicionDe, formatCantidad, parseCantidad } from '../lib/cantidades';

/** Campo de cantidad con la unidad al lado y la vista previa de lo que se va a guardar. */
export function CantidadField({ label, value, onChange, unidad }: { label: string; value: string; onChange: (v: string) => void; unidad: string }) {
  const milesimas = parseCantidad(value, unidad);
  const invalida = value.trim() !== '' && milesimas === null;
  const def = definicionDe(unidad);
  return (
    <Field label={label}>
      <input
        className="input num"
        inputMode="decimal"
        autoComplete="off"
        placeholder={def.entera ? 'Por ejemplo: 12' : 'Por ejemplo: 2,5'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalida}
      />
      <span className={invalida ? 'field-error' : 'amount-preview'} aria-live="polite">
        {invalida
          ? def.entera
            ? `Se cuenta de a uno: escribí un número entero de ${def.plural}.`
            : 'Revisá la cantidad: por ejemplo 2,5 (hasta 3 decimales).'
          : milesimas !== null
            ? formatCantidad(milesimas, unidad)
            : `En ${def.plural}`}
      </span>
    </Field>
  );
}

export const leerCantidad = (texto: string, unidad: string, permiteCero = false): number => {
  const v = parseCantidad(texto, unidad);
  if (v === null || (v === 0 && !permiteCero)) throw new ErrorDeDatos('Escribí la cantidad, por ejemplo 2,5.');
  return v;
};

/** Plural para mostrar el nombre de una presentación: «maple» → «maples». */
const pluralDe = (nombre: string) => definicionDe(nombre).plural;

type CompraCantidadProps = {
  producto: Producto;
  value: string;
  onChange: (v: string) => void;
  enPresentacion: boolean;
  onPresentacion: (v: boolean) => void;
};

/**
 * Cuánto entra en una compra. Si el producto se compra por otra presentación (maple de 30 huevos),
 * deja elegir en cuál se escribe y muestra a cuánto equivale en la unidad del producto.
 */
export function CompraCantidad({ producto, value, onChange, enPresentacion, onPresentacion }: CompraCantidadProps) {
  const p = producto.presentacion;
  const usaPresentacion = Boolean(p) && enPresentacion;
  const unidad = usaPresentacion ? p!.nombre : producto.unidad;
  const escrita = parseCantidad(value, unidad);
  const equivale = usaPresentacion && escrita !== null ? (escrita * p!.equivale) / ESCALA : null;
  return (
    <>
      {p && (
        <Segmented
          label="Se compra en"
          value={enPresentacion ? 'presentacion' : 'unidad'}
          onChange={(v) => onPresentacion(v === 'presentacion')}
          options={[
            { value: 'presentacion', label: `En ${pluralDe(p.nombre)}` },
            { value: 'unidad', label: `En ${definicionDe(producto.unidad).plural}` },
          ]}
        />
      )}
      <CantidadField label="¿Cuánto entra?" value={value} onChange={onChange} unidad={unidad} />
      {equivale !== null && escrita !== 0 && (
        <p className="hint">
          Al stock entran <strong>{formatCantidad(equivale, producto.unidad)}</strong> ({describirPresentacion(producto)}).
        </p>
      )}
    </>
  );
}

/** «1 maple = 30 unidades» */
export function describirPresentacion(producto: Producto): string {
  const p = producto.presentacion;
  return p ? `1 ${definicionDe(p.nombre).singular} = ${formatCantidad(p.equivale, producto.unidad)}` : '';
}
