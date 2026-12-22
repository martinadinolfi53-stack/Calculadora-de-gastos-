import { Field } from './ui';
import { ErrorDeDatos } from '../db/servicios';
import { definicionDe, formatCantidad, parseCantidad } from '../lib/cantidades';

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
