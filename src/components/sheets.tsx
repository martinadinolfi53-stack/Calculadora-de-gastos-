import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';

export type SheetName =
  | 'gasto'
  | 'ingreso'
  | 'transferir'
  | 'fijo-gasto'
  | 'fijo-ingreso'
  | 'confirmar'
  | 'cuenta'
  | 'categoria'
  | 'perfil'
  | 'selector-perfil'
  | 'producto'
  | 'stock-compra'
  | 'stock-uso'
  | 'stock-venta'
  | 'stock-ajuste'
  | 'stock-mov'
  | 'pagar'
  | 'pagar-varios';

type SheetApi = {
  current: SheetName | null;
  /** Registro que abre la hoja para editarlo (por ejemplo, el id del gasto). Sin él, la hoja crea uno nuevo. */
  currentId: string | undefined;
  open: (name: SheetName, id?: string) => void;
  /** Cambia a otra hoja sin apilarla (por ejemplo, del selector de perfil a «Nuevo perfil»). */
  replace: (name: SheetName, id?: string) => void;
  /** Cierra sin preguntar, después de guardar. */
  closeSaved: () => void;
  requestClose: () => void;
  setDirty: (dirty: boolean) => void;
};

const SheetContext = createContext<SheetApi | null>(null);

const DISCARD_MESSAGE = '¿Descartar lo que escribiste?';

/**
 * Las hojas se abren sumando una entrada al historial, así el botón Atrás
 * del celular (o del navegador) las cierra en vez de salir de la pantalla.
 */
export function SheetProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ name: SheetName; id?: string } | null>(null);
  const current = state?.name ?? null;
  const currentId = state?.id;
  const dirty = useRef(false);

  const open = useCallback((name: SheetName, id?: string) => {
    dirty.current = false;
    window.history.pushState({ sheet: name, id }, '');
    setState({ name, id });
  }, []);

  const replace = useCallback((name: SheetName, id?: string) => {
    dirty.current = false;
    window.history.replaceState({ sheet: name, id }, '');
    setState({ name, id });
  }, []);

  const requestClose = useCallback(() => {
    if (dirty.current && !window.confirm(DISCARD_MESSAGE)) return;
    dirty.current = false;
    if (window.history.state?.sheet) window.history.back();
    else setState(null);
  }, []);

  const closeSaved = useCallback(() => {
    dirty.current = false;
    if (window.history.state?.sheet) window.history.back();
    else setState(null);
  }, []);

  const setDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);

  const currentRef = useRef(current);
  currentRef.current = current;
  const currentStateRef = useRef<{ sheet: SheetName; id?: string } | null>(null);
  currentStateRef.current = state ? { sheet: state.name, id: state.id } : null;

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const prev = currentRef.current;
      const next = (event.state?.sheet as SheetName | undefined) ?? null;
      // Atrás con datos sin guardar: se pregunta y, si se cancela, la hoja queda.
      if (prev && !next && dirty.current) {
        if (!window.confirm(DISCARD_MESSAGE)) {
          window.history.pushState(currentStateRef.current, '');
          return;
        }
        dirty.current = false;
      }
      setState(next ? { name: next, id: event.state?.id as string | undefined } : null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const api = useMemo(
    () => ({ current, currentId, open, replace, closeSaved, requestClose, setDirty }),
    [current, currentId, open, replace, closeSaved, requestClose, setDirty],
  );
  return <SheetContext.Provider value={api}>{children}</SheetContext.Provider>;
}

export function useSheets(): SheetApi {
  const ctx = useContext(SheetContext);
  if (!ctx) throw new Error('useSheets necesita SheetProvider');
  return ctx;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])';

type SheetProps = {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Clase extra del pie, por ejemplo para sumar «Borrar». */
  footerClass?: string;
};

/** Hoja de vidrio: sube desde abajo en el celular y aparece centrada en la computadora. */
export function Sheet({ title, children, footer, footerClass }: SheetProps) {
  const { requestClose } = useSheets();
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first = panel.current?.querySelector<HTMLElement>('input, select, textarea') ??
      panel.current?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus({ preventScroll: true });
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      requestClose();
      return;
    }
    // Mantiene el foco del teclado dentro de la hoja.
    if (event.key === 'Tab' && panel.current) {
      const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && requestClose()}>
      <div
        ref={panel}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
      >
        <div className="sheet-grip" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="btn icon-btn" onClick={requestClose} aria-label="Cerrar">
            <X size={20} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className={`sheet-foot ${footerClass ?? ''}`}>{footer}</div>}
      </div>
    </div>
  );
}
