import { useState } from 'react';
import { ChartColumn, ChevronRight, CircleUserRound, DatabaseBackup, HandCoins, Layers, Lock, Palette, Plus, Tags, Users } from 'lucide-react';
import { useSheets } from '../components/sheets';
import { EmptyState, RowLink, Section, Segmented, TopBar } from '../components/ui';
import { applyThemePref, getThemePref } from '../lib/theme';
import type { ThemePref } from '../lib/theme';
import { PerfilAvatar } from '../components/PerfilAvatar';
import { useDatosPerfilActivo, usePerfilActivo, usePerfiles, usePerfilesArchivados } from '../db/consultas';
import type { Categoria, Perfil } from '../db/tipos';
import { useCopiaDrive } from '../respaldo/automatico';
import { useBloqueo } from '../bloqueo/estado';

export function Mas() {
  const copia = useCopiaDrive();
  const bloqueo = useBloqueo();
  return (
    <>
      <TopBar title="Más" />
      <nav className="list glass" aria-label="Más opciones">
        <RowLink
          icon={CircleUserRound}
          title={copia.cuenta ? copia.cuenta.nombre || copia.cuenta.email : 'Cuenta'}
          subtitle={copia.cuenta ? copia.cuenta.email : copia.configurado ? 'Iniciar sesión con Google' : undefined}
          to="/mas/cuenta"
        />
        <RowLink icon={HandCoins} title="Pendientes de pago" to="/pendientes" />
        <RowLink icon={ChartColumn} title="Estadísticas" to="/mas/estadisticas" />
        <RowLink icon={Layers} title="Resumen consolidado" to="/mas/consolidado" />
        <RowLink icon={Users} title="Perfiles" to="/mas/perfiles" />
        <RowLink icon={Tags} title="Categorías" to="/mas/categorias" />
        <RowLink icon={DatabaseBackup} title="Respaldo y datos" to="/mas/respaldo" />
        <RowLink icon={Lock} title="Bloqueo con Face ID o código" subtitle={bloqueo.ajustes ? 'activado' : 'apagado'} to="/mas/bloqueo" />
        <RowLink icon={Palette} title="Apariencia" to="/mas/apariencia" />
      </nav>
      <p className="hint" style={{ textAlign: 'center', marginTop: 24 }}>
        Calculadora de gastos · versión {__APP_VERSION__}
        <br />
        {copia.cuenta ? 'Tus datos se guardan en este dispositivo, con una copia en tu Google Drive.' : 'Tus datos se guardan solo en este dispositivo.'}
      </p>
    </>
  );
}

type Periodo = 'mes' | 'tres-meses' | 'anio';

export function Estadisticas() {
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const datos = useDatosPerfilActivo();
  const hayMovimientos = Boolean(datos && datos.movimientos.length > 0);
  return (
    <>
      <TopBar title="Estadísticas" back="/mas" />
      <div className="stack">
        <Segmented
          label="Período"
          value={periodo}
          onChange={setPeriodo}
          options={[
            { value: 'mes', label: 'Este mes' },
            { value: 'tres-meses', label: '3 meses' },
            { value: 'anio', label: 'Este año' },
          ]}
        />
        <EmptyState
          icon={ChartColumn}
          title={hayMovimientos ? 'Los gráficos llegan pronto' : 'Sin datos para graficar'}
          text={
            hayMovimientos
              ? 'Tus movimientos ya están guardados. Los gráficos de gastos por categoría, ingresos contra gastos y evolución del saldo llegan en la Fase 5.'
              : 'Con tus primeros movimientos vas a ver gastos por categoría, ingresos contra gastos y la evolución del saldo.'
          }
        />
      </div>
    </>
  );
}

export function Consolidado() {
  const { open } = useSheets();
  const perfiles = usePerfiles();
  return (
    <>
      <TopBar title="Resumen consolidado" back="/mas" />
      {perfiles && perfiles.length > 0 ? (
        <EmptyState
          icon={Layers}
          title="Llega en la Fase 6"
          text="Acá vas a ver todos tus perfiles juntos, separando tu plata personal de la de cada negocio, sin contar dos veces lo que pasa de uno a otro."
        />
      ) : (
        <EmptyState
          icon={Layers}
          title="Todavía no hay perfiles"
          text="Acá vas a ver todos tus perfiles juntos, separando tu plata personal de la de cada negocio, sin contar dos veces lo que pasa de uno a otro."
          action={
            <button type="button" className="btn" onClick={() => open('perfil')}>
              Crear perfil
            </button>
          }
        />
      )}
    </>
  );
}

export function Perfiles() {
  const { open } = useSheets();
  const perfiles = usePerfiles();
  const archivados = usePerfilesArchivados() ?? [];
  const activo = usePerfilActivo();
  const fila = (p: Perfil) => {
    return (
      <button key={p.id} type="button" className="row" onClick={() => open('perfil', p.id)} aria-label={`${p.nombre}. Editar perfil`}>
        <PerfilAvatar perfil={p} conColor />
        <span className="row-body">
          <span className="row-title">{p.nombre}</span>
          <br />
          <span className="row-sub">
            {p.tipo === 'personal' ? 'Personal' : 'Negocio'}
            {p.id === activo?.id ? ' · activo' : ''}
          </span>
        </span>
        <ChevronRight size={18} className="chev" aria-hidden="true" />
      </button>
    );
  };
  return (
    <>
      <TopBar
        title="Perfiles"
        back="/mas"
        actions={
          perfiles && perfiles.length > 0 ? (
            <button type="button" className="btn icon-btn glass-thin" onClick={() => open('perfil')} aria-label="Nuevo perfil">
              <Plus size={20} />
            </button>
          ) : undefined
        }
      />
      {perfiles && perfiles.length > 0 ? (
        <>
          <div className="list glass">{perfiles.map(fila)}</div>
          <p className="hint" style={{ margin: '12px 4px 0' }}>
            Para cambiar de perfil tocá la píldora de arriba a la izquierda.
          </p>
          {archivados.length > 0 && (
            <Section title="Archivados">
              <div className="list glass archivadas">{archivados.map(fila)}</div>
              <p className="hint" style={{ margin: '8px 4px 0' }}>
                No aparecen para elegir. Sus cuentas y movimientos se conservan; tocá uno para desarchivarlo.
              </p>
            </Section>
          )}
        </>
      ) : perfiles ? (
        <EmptyState
          icon={Users}
          title="Creá tu primer perfil"
          text="Un perfil para tus finanzas personales y uno por cada negocio, como KND Burger. Cada uno tiene sus propias cuentas y movimientos."
          action={
            <button type="button" className="btn btn-primary" onClick={() => open('perfil')}>
              Nuevo perfil
            </button>
          }
        />
      ) : null}
    </>
  );
}

export function Categorias() {
  const { open } = useSheets();
  const datos = useDatosPerfilActivo();
  if (!datos) return <TopBar title="Categorías" back="/mas" />;
  const grupos = [
    { clase: 'gasto', titulo: 'De gastos' },
    { clase: 'ingreso', titulo: 'De ingresos' },
  ] as const;
  const archivadas = datos.categorias.filter((c) => c.archivada);
  const fila = (c: Categoria) => (
    <button
      key={c.id}
      type="button"
      className="row"
      onClick={() => open('categoria', c.id)}
      aria-label={`${c.nombre}${c.archivada ? ', archivada' : ''}. Editar categoría`}
    >
      <span className="row-body">
        <span className="row-title">{c.nombre}</span>
        {c.archivada && (
          <>
            <br />
            <span className="row-sub">{c.clase === 'gasto' ? 'De gastos' : 'De ingresos'}</span>
          </>
        )}
      </span>
      <ChevronRight size={18} className="chev" aria-hidden="true" />
    </button>
  );
  return (
    <>
      <TopBar
        title="Categorías"
        back="/mas"
        actions={
          datos.perfil ? (
            <button type="button" className="btn icon-btn glass-thin" onClick={() => open('categoria')} aria-label="Nueva categoría">
              <Plus size={20} />
            </button>
          ) : undefined
        }
      />
      {datos.perfil ? (
        <>
          {grupos.map(({ clase, titulo }) => {
            const lista = datos.categorias.filter((c) => c.clase === clase && !c.archivada);
            return (
              <Section key={clase} title={titulo}>
                {lista.length > 0 ? (
                  <div className="list glass">{lista.map(fila)}</div>
                ) : (
                  <p className="hint" style={{ margin: '0 4px' }}>
                    No hay ninguna en uso. Creá una con el «+».
                  </p>
                )}
              </Section>
            );
          })}
          {archivadas.length > 0 && (
            <Section title="Archivadas">
              <div className="list glass archivadas">{archivadas.map(fila)}</div>
            </Section>
          )}
          <p className="hint" style={{ margin: '12px 4px 0' }}>
            Son las categorías de {datos.perfil.nombre}. Tocá una para cambiarle el nombre o archivarla.
          </p>
        </>
      ) : (
        <EmptyState
          icon={Tags}
          title="Sin categorías"
          text="Cada perfil arranca con categorías básicas (Supermercado, Servicios, Transporte, Sueldo…) que después podés editar."
          action={
            <button type="button" className="btn" onClick={() => open('perfil')}>
              Crear perfil
            </button>
          }
        />
      )}
    </>
  );
}

export function Apariencia() {
  const [tema, setTema] = useState<ThemePref>(getThemePref);
  const cambiar = (pref: ThemePref) => {
    setTema(pref);
    applyThemePref(pref);
  };
  return (
    <>
      <TopBar title="Apariencia" back="/mas" />
      <Section title="Tema">
        <Segmented
          label="Tema"
          value={tema}
          onChange={cambiar}
          options={[
            { value: 'auto', label: 'Automático' },
            { value: 'claro', label: 'Claro' },
            { value: 'oscuro', label: 'Oscuro' },
          ]}
        />
        <p className="hint" style={{ margin: '8px 4px 0' }}>
          Automático sigue la configuración de tu dispositivo.
        </p>
      </Section>
    </>
  );
}
