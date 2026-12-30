import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Delete } from 'lucide-react';
import { LARGO_CODIGO } from './codigo';

type Props = {
  titulo: string;
  texto?: string;
  /** Recibe el código completo. Devuelve un mensaje de error para mostrar, o nada si está bien. */
  alCompletar: (codigo: string) => Promise<string | void> | string | void;
  /** Botón de la esquina de abajo a la izquierda (por ejemplo, Face ID). */
  extra?: ReactNode;
  /** Mientras hay que esperar por demasiados errores. */
  trabado?: boolean;
  pie?: ReactNode;
};

const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** Teclado de números de pantalla completa, con los puntitos del código. Sirve con dedo y con teclado. */
export function Teclado({ titulo, texto, alCompletar, extra, trabado = false, pie }: Props) {
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [revisando, setRevisando] = useState(false);
  const [sacudir, setSacudir] = useState(0);

  const apretar = (d: string) => {
    if (revisando || trabado) return;
    setError(null);
    setCodigo((c) => (c.length < LARGO_CODIGO ? c + d : c));
  };
  const borrar = () => setCodigo((c) => c.slice(0, -1));

  useEffect(() => {
    if (codigo.length !== LARGO_CODIGO) return;
    let vigente = true;
    setRevisando(true);
    Promise.resolve(alCompletar(codigo)).then((msj) => {
      if (!vigente) return;
      setRevisando(false);
      setCodigo('');
      if (msj) {
        setError(msj);
        setSacudir((n) => n + 1);
      }
    });
    return () => {
      vigente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codigo]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) apretar(e.key);
      else if (e.key === 'Backspace') borrar();
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  });

  return (
    <div className="teclado">
      <h1>{titulo}</h1>
      {texto && <p className="teclado-texto">{texto}</p>}
      <div key={sacudir} className={`puntos ${sacudir ? 'sacudir' : ''}`} aria-hidden="true">
        {Array.from({ length: LARGO_CODIGO }, (_, i) => (
          <span key={i} className={i < codigo.length ? 'lleno' : ''} />
        ))}
      </div>
      <p className="teclado-error" role="alert" aria-live="assertive">
        {error ?? ' '}
      </p>
      <span className="visually-hidden" aria-live="polite">
        {codigo.length} de {LARGO_CODIGO} números
      </span>
      <div className="teclas">
        {TECLAS.map((d) => (
          <button key={d} type="button" className="tecla glass-thin" onClick={() => apretar(d)} disabled={trabado}>
            {d}
          </button>
        ))}
        <div className="tecla-lugar">{extra}</div>
        <button type="button" className="tecla glass-thin" onClick={() => apretar('0')} disabled={trabado}>
          0
        </button>
        <button type="button" className="tecla tecla-sin-fondo" onClick={borrar} aria-label="Borrar un número" disabled={codigo.length === 0}>
          <Delete size={26} />
        </button>
      </div>
      {pie && <div className="teclado-pie">{pie}</div>}
    </div>
  );
}
