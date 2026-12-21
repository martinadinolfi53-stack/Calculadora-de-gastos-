import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CircleCheck } from 'lucide-react';

type Toast = { id: number; text: string; undo?: () => void | Promise<void> };

type ToastApi = { show: (text: string, undo?: Toast['undo']) => void };

const ToastContext = createContext<ToastApi | null>(null);

const DURATION = 6000;

/** Aviso de vidrio abajo de la pantalla, con «Deshacer» cuando corresponde. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const nextId = useRef(1);

  const show = useCallback((text: string, undo?: Toast['undo']) => {
    setToast({ id: nextId.current++, text, undo });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast((t) => (t?.id === toast.id ? null : t)), DURATION);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const undo = async () => {
    const action = toast?.undo;
    setToast(null);
    await action?.();
  };

  const api = useMemo(() => ({ show }), [show]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-zone" role="status" aria-live="polite">
        {toast && (
          <div key={toast.id} className="toast">
            <CircleCheck size={18} aria-hidden="true" className="toast-icon" />
            <span>{toast.text}</span>
            {toast.undo && (
              <button type="button" className="toast-undo" onClick={undo}>
                Deshacer
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast necesita ToastProvider');
  return ctx;
}
