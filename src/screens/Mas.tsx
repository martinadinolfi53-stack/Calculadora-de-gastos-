import { useEffect, useState } from 'react';
import { Boxes, ChartColumn, ChevronRight, DatabaseBackup, Layers, Palette, Plus, ShieldCheck, Tags, Users } from 'lucide-react';
import { useSheets } from '../components/sheets';
import { EmptyState, Notice, RowLink, Section, Segmented, TopBar } from '../components/ui';
import { applyThemePref, getThemePref } from '../lib/theme';
import type { ThemePref } from '../lib/theme';
import { iconoDePerfil } from '../components/perfil-visual';
import { useDatosPerfilActivo, usePerfilActivo, usePerfiles, usePerfilesArchivados } from '../db/consultas';
import type { Categoria, Perfil } from '../db/tipos';

export function Mas() {
  const perfil = usePerfilActivo();
  return (
    <>
      <TopBar title="Más" />
      <nav className="list glass" aria-label="Más opciones">
        {perfil?.tipo === 'negocio' && <RowLink icon={Boxes} title="Stock" subtitle={perfil.nombre} to="/mas/stock" />}
        <RowLink icon={ChartColumn} title="Estadísticas" to="/mas/estadisticas" />
        <RowLink icon={Layers} title="Resumen consolidado" to="/mas/consolidado" />
        <RowLink icon={Users} title="Perfiles" to="/mas/perfiles" />
        <RowLink icon={Tags} title="Categorías" to="/mas/categorias" />
        <RowLink icon={DatabaseBackup} title="Respaldo y datos" to="/mas/respaldo" />
        <RowLink icon={Palette} title="Apariencia" to="/mas/apariencia" />
      </nav>
      <p className="hint" style={{ textAlign: 'center', marginTop: 24 }}>
        Calculadora de gastos · versión {__APP_VERSION__}
        <br />
        Tus datos se guardan solo en este dispositivo.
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
    const Icon = iconoDePerfil(p.icono);
    return (
      <button key={p.id} type="button" className="row" onClick={() => open('perfil', p.id)} aria-label={`${p.nombre}. Editar perfil`}>
        <span className="profile-dot" style={{ background: `hsl(${p.color} 78% 50%)` }} aria-hidden="true">
          <Icon size={16} />
        </span>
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

type Persistencia = 'cargando' | 'protegido' | 'no-protegido' | 'no-disponible';

export function Respaldo() {
  const [estado, setEstado] = useState<Persistencia>('cargando');

  useEffect(() => {
    if (!navigator.storage?.persisted) {
      setEstado('no-disponible');
      return;
    }
    navigator.storage.persisted().then((ok) => setEstado(ok ? 'protegido' : 'no-protegido'));
  }, []);

  const proteger = async () => {
    const ok = await navigator.storage.persist();
    setEstado(ok ? 'protegido' : 'no-protegido');
  };

  return (
    <>
      <TopBar title="Respaldo y datos" back="/mas" />
      <div className="stack">
        <Notice>
          Tus datos se guardan solo en este dispositivo, no en internet. Se pueden perder si borrás los datos del
          navegador o cambiás de celular. Por eso conviene hacer un respaldo seguido.
        </Notice>

        <Section title="Almacenamiento">
          <div className="card glass stack">
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <span className="row-icon" aria-hidden="true">
                <ShieldCheck size={18} />
              </span>
              <div className="row-body" aria-live="polite">
                <div className="row-title">
                  {estado === 'cargando' && 'Revisando…'}
                  {estado === 'protegido' && 'Protegido'}
                  {estado === 'no-protegido' && 'Sin protección'}
                  {estado === 'no-disponible' && 'No disponible en este navegador'}
                </div>
                <div className="row-sub">
                  {estado === 'protegido'
                    ? 'El navegador no va a borrar tus datos para liberar espacio.'
                    : 'El navegador podría borrar los datos si le falta espacio. Instalar la app ayuda.'}
                </div>
              </div>
            </div>
            {estado === 'no-protegido' && (
              <button type="button" className="btn" onClick={proteger}>
                Pedir protección
              </button>
            )}
          </div>
        </Section>

        <Section title="Exportar e importar">
          <p className="hint" style={{ margin: '0 4px' }}>
            Guardar un archivo de respaldo y restaurarlo llega en la Fase 6, junto con las validaciones del archivo.
          </p>
        </Section>
      </div>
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
