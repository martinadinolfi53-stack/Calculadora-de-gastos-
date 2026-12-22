// Las cantidades de stock se guardan como enteros en milésimas (1,5 kg → 1500),
// igual que los importes en centésimos: así sumar y restar nunca da errores de redondeo.

export const ESCALA = 1000;
const MAX = 999_999_999_999; // 999.999.999,999

export type DefUnidad = {
  id: string;
  /** Cómo se muestra después de la cantidad: «3 kg», «1 unidad», «2 unidades». */
  singular: string;
  plural: string;
  /** Si se cuenta de a uno (no acepta decimales). */
  entera: boolean;
};

export const UNIDADES: DefUnidad[] = [
  { id: 'unidad', singular: 'unidad', plural: 'unidades', entera: true },
  { id: 'kg', singular: 'kg', plural: 'kg', entera: false },
  { id: 'g', singular: 'g', plural: 'g', entera: false },
  { id: 'l', singular: 'litro', plural: 'litros', entera: false },
  { id: 'ml', singular: 'ml', plural: 'ml', entera: false },
  { id: 'm', singular: 'metro', plural: 'metros', entera: false },
  { id: 'cm', singular: 'cm', plural: 'cm', entera: false },
  { id: 'feta', singular: 'feta', plural: 'fetas', entera: true },
  { id: 'maple', singular: 'maple', plural: 'maples', entera: true },
  { id: 'docena', singular: 'docena', plural: 'docenas', entera: false },
  { id: 'caja', singular: 'caja', plural: 'cajas', entera: true },
  { id: 'paquete', singular: 'paquete', plural: 'paquetes', entera: true },
];

/**
 * La unidad de un producto: una de la lista o una escrita a mano («docena», «bolsa de 25 kg»).
 * Las escritas a mano aceptan decimales y se muestran tal cual.
 */
export function definicionDe(unidad: string): DefUnidad {
  return UNIDADES.find((u) => u.id === unidad) ?? { id: unidad, singular: unidad, plural: unidad, entera: false };
}

/**
 * Convierte lo que escribe la persona a milésimas: "1,5" → 1500, "2.000" → 2000000, "0.25" → 250.
 * Con unidades que se cuentan de a uno no acepta decimales. Devuelve null si no es válido.
 */
export function parseCantidad(input: string, unidad: string): number | null {
  const raw = input.replace(/\s/g, '');
  if (raw === '' || !/^[\d.,]+$/.test(raw)) return null;
  let entero: string;
  let decimales = '';
  const coma = raw.lastIndexOf(',');
  if (coma >= 0) {
    if (raw.indexOf(',') !== coma) return null;
    entero = raw.slice(0, coma);
    decimales = raw.slice(coma + 1);
    if (!agrupadoEnMiles(entero)) return null;
    entero = entero.replace(/\./g, '');
  } else if (raw.split('.').length === 2 && !/^\d{1,3}\.\d{3}$/.test(raw)) {
    // Un solo punto que no parece de miles: «0.25», «12.5». «2.000» se lee como dos mil.
    [entero, decimales] = raw.split('.');
  } else {
    if (!agrupadoEnMiles(raw)) return null;
    entero = raw.replace(/\./g, '');
  }
  if (decimales.length > 3 || !/^\d*$/.test(decimales)) return null;
  if (entero === '' && decimales === '') return null;
  if (definicionDe(unidad).entera && /[1-9]/.test(decimales)) return null;
  const valor = Number(entero || '0') * ESCALA + Number(decimales.padEnd(3, '0'));
  if (!Number.isSafeInteger(valor) || valor > MAX) return null;
  return valor;
}

function agrupadoEnMiles(valor: string): boolean {
  if (!valor.includes('.')) return /^\d*$/.test(valor);
  const partes = valor.split('.');
  return /^\d{1,3}$/.test(partes[0]) && partes.slice(1).every((p) => /^\d{3}$/.test(p));
}

const numero = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 3 });

/** Milésimas → texto con la unidad: 1500 → "1,5 kg"; 1000 → "1 unidad". */
export function formatCantidad(milesimas: number, unidad: string): string {
  const def = definicionDe(unidad);
  const nombre = Math.abs(milesimas) === ESCALA ? def.singular : def.plural;
  return `${numero.format(milesimas / ESCALA)} ${nombre}`;
}

/** Milésimas → texto para editar: 1500 → "1,5". */
export function cantidadEditable(milesimas: number): string {
  const entero = Math.trunc(milesimas / ESCALA);
  const resto = milesimas % ESCALA;
  return resto ? `${entero},${String(resto).padStart(3, '0').replace(/0+$/, '')}` : String(entero);
}
