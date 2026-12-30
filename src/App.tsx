import { useEffect } from 'react';
import { Sidebar, TabBar } from './components/Navigation';
import { SheetProvider, useSheets } from './components/sheets';
import type { SheetName } from './components/sheets';
import { EmptyState, TopBar } from './components/ui';
import { useRoute } from './lib/router';
import { Cuentas } from './screens/Cuentas';
import { DetalleFijo, Fijos } from './screens/Fijos';
import { Inicio } from './screens/Inicio';
import { Apariencia, Categorias, Consolidado, Estadisticas, Mas, Perfiles } from './screens/Mas';
import { Respaldo } from './screens/Respaldo';
import { Pendientes } from './screens/Pendientes';
import { PagarForm, PagarVariosForm } from './sheets/Pagar';
import { Movimientos } from './screens/Movimientos';
import { DetalleProducto, Stock } from './screens/Stock';
import { ProductoForm, StockForm, StockMovSheet } from './sheets/StockForms';
import {
  CategoriaForm,
  ConfirmarForm,
  CuentaForm,
  MovimientoForm,
  PerfilForm,
  ProgramadoForm,
  SelectorPerfil,
  TransferenciaForm,
} from './sheets/Formularios';
import { SearchX } from 'lucide-react';
import { ToastProvider } from './components/toast';
import { HUE_POR_DEFECTO } from './components/perfil-visual';
import { usePerfilActivo } from './db/consultas';
import { asegurarVencimientos } from './db/servicios';
import { Bienvenida, bienvenidaPendiente } from './screens/Bienvenida';
import { Cuenta } from './screens/Cuenta';
import { AjustesBloqueo } from './bloqueo/AjustesBloqueo';
import { useCopiaDrive } from './respaldo/automatico';

const SCREENS: Record<string, () => JSX.Element> = {
  '/': Inicio,
  '/movimientos': Movimientos,
  '/fijos': Fijos,
  '/cuentas': Cuentas,
  '/mas': Mas,
  '/mas/cuenta': Cuenta,
  '/mas/bloqueo': AjustesBloqueo,
  '/mas/estadisticas': Estadisticas,
  '/mas/consolidado': Consolidado,
  '/mas/perfiles': Perfiles,
  '/mas/categorias': Categorias,
  '/mas/respaldo': Respaldo,
  '/mas/apariencia': Apariencia,
  '/mas/stock': Stock,
  '/pendientes': Pendientes,
};

function NoEncontrada() {
  return (
    <>
      <TopBar title="No encontrada" back="/" />
      <EmptyState
        icon={SearchX}
        title="Esta pantalla no existe"
        text="Puede ser un enlace viejo. Volvé al inicio para seguir."
        action={
          <a className="btn" href="#/">
            Ir al inicio
          </a>
        }
      />
    </>
  );
}

function CurrentSheet({ name, id }: { name: SheetName; id?: string }) {
  switch (name) {
    case 'gasto':
      return <MovimientoForm tipo="gasto" id={id} />;
    case 'ingreso':
      return <MovimientoForm tipo="ingreso" id={id} />;
    case 'transferir':
      return <TransferenciaForm />;
    case 'fijo-gasto':
      return <ProgramadoForm sentido="gasto" id={id} />;
    case 'fijo-ingreso':
      return <ProgramadoForm sentido="ingreso" id={id} />;
    case 'confirmar':
      return <ConfirmarForm id={id} />;
    case 'cuenta':
      return <CuentaForm id={id} />;
    case 'categoria':
      return <CategoriaForm id={id} />;
    case 'perfil':
      return <PerfilForm id={id} />;
    case 'selector-perfil':
      return <SelectorPerfil />;
    case 'producto':
      return <ProductoForm id={id} />;
    case 'stock-compra':
      return <StockForm tipo="compra" productoId={id} />;
    case 'stock-uso':
      return <StockForm tipo="uso" productoId={id} />;
    case 'stock-venta':
      return <StockForm tipo="venta" productoId={id} />;
    case 'stock-ajuste':
      return <StockForm tipo="ajuste" productoId={id} />;
    case 'stock-mov':
      return <StockMovSheet id={id} />;
    case 'pagar':
      return <PagarForm id={id} />;
    case 'pagar-varios':
      return <PagarVariosForm id={id} />;
  }
}

const SHORTCUTS: Record<string, SheetName> = { g: 'gasto', i: 'ingreso', t: 'transferir' };

function Shell() {
  const path = useRoute();
  const { current, currentId, open } = useSheets();
  // Rutas con parámetro: el historial de un gasto fijo vive en #/fijos/<id>.
  const fijoId = /^\/fijos\/([\w-]+)$/.exec(path)?.[1];
  // La ficha de un producto vive en #/mas/stock/<id>.
  const productoId = /^\/mas\/stock\/([\w-]+)$/.exec(path)?.[1];
  const Screen = SCREENS[path] ?? NoEncontrada;
  const perfil = usePerfilActivo();

  // El fondo y los acentos se tiñen con el color del perfil activo.
  useEffect(() => {
    document.documentElement.style.setProperty('--hue', String(perfil?.color ?? HUE_POR_DEFECTO));
  }, [perfil?.color]);

  // Guarda los vencimientos que hayan llegado desde la última vez (por ejemplo, el UTE de este mes).
  // Corre al abrir la app, al cambiar de perfil y al volver a la app otro día. Nunca duplica.
  useEffect(() => {
    if (!perfil) return;
    const revisar = () => asegurarVencimientos(perfil.id).catch((e) => console.error(e));
    revisar();
    const alVolver = () => {
      if (document.visibilityState === 'visible') revisar();
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [perfil?.id]);

  // Atajos de teclado para la computadora, solo fuera de campos de texto y sin hojas abiertas.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (current || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable]')) return;
      const sheet = SHORTCUTS[e.key.toLowerCase()];
      if (sheet) {
        e.preventDefault();
        open(sheet);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, open]);

  return (
    <div className="layout">
      <div className="backdrop" aria-hidden="true" />
      <Sidebar path={path} />
      <main className="main" aria-hidden={current ? true : undefined}>
        <div key={path} className="screen-in">
          {fijoId ? <DetalleFijo id={fijoId} /> : productoId ? <DetalleProducto id={productoId} /> : <Screen />}
        </div>
      </main>
      <TabBar path={path} />
      {current && <CurrentSheet key={`${current}-${currentId ?? ''}`} name={current} id={currentId} />}
    </div>
  );
}

export default function App() {
  // useCopiaDrive hace que, al iniciar o cerrar sesión, se vuelva a decidir si va la bienvenida.
  useCopiaDrive();
  if (bienvenidaPendiente()) return <Bienvenida />;
  return (
    <SheetProvider>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </SheetProvider>
  );
}
