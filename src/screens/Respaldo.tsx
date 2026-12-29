import { useEffect, useState } from 'react';
import { Cloud, CloudOff, FileDown, ShieldCheck } from 'lucide-react';
import { Notice, Section, TopBar } from '../components/ui';
import { useToast } from '../components/toast';
import { db } from '../db/base';
import { todayISO } from '../lib/dates';
import {
  cerrarAviso,
  conectar,
  desconectar,
  guardarCopia,
  renovarPermiso,
  restaurarDesdeDrive,
  useCopiaDrive,
} from '../respaldo/automatico';
import { armarRespaldo, leerRespaldo, nombreDeArchivo, restaurarRespaldo } from '../respaldo/respaldo';

type Persistencia = 'cargando' | 'protegido' | 'no-protegido' | 'no-disponible';

/** «hoy 13:20», «ayer 09:05» o «28/12 18:40». */
function cuando(iso: string): string {
  const d = new Date(iso);
  const hora = d.toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit' });
  const dia = todayISO(d);
  const hoy = todayISO();
  const ayer = todayISO(new Date(Date.now() - 86_400_000));
  if (dia === hoy) return `hoy ${hora}`;
  if (dia === ayer) return `ayer ${hora}`;
  return `${d.toLocaleDateString('es-UY', { day: '2-digit', month: '2-digit' })} ${hora}`;
}

function CopiaEnDrive() {
  const c = useCopiaDrive();
  const ocupado = c.trabajando !== 'no';

  if (!c.configurado) {
    return (
      <div className="card glass stack">
        <Fila icono={CloudOff} titulo="Todavía no disponible" sub="Falta registrar la app en Google para poder guardar la copia en tu Drive." />
      </div>
    );
  }

  if (!c.cuenta) {
    return (
      <div className="card glass stack">
        <Fila
          icono={Cloud}
          titulo="Guardá una copia en tu Google Drive"
          sub="Se actualiza sola con cada cambio. Si perdés o cambiás el celular, la recuperás desde ahí. La app solo ve los archivos que ella misma crea en tu Drive."
        />
        {c.error && <p className="hint" role="alert">{c.error}</p>}
        <button type="button" className="btn btn-primary" onClick={conectar} disabled={ocupado}>
          {c.trabajando === 'conectando' ? 'Conectando…' : 'Conectar con Google'}
        </button>
      </div>
    );
  }

  const estado =
    c.trabajando === 'guardando'
      ? 'Guardando copia…'
      : c.trabajando === 'restaurando'
        ? 'Trayendo la copia…'
        : c.trabajando === 'conectando'
          ? 'Conectando…'
          : c.pendiente
            ? navigator.onLine
              ? 'Hay cambios sin copiar.'
              : 'Hay cambios sin copiar: se guardan cuando vuelva internet.'
            : c.ultimaCopia
              ? `Copia al día · ${cuando(c.ultimaCopia)}`
              : 'Todavía sin copia.';

  return (
    <div className="card glass stack">
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        {c.cuenta.foto ? (
          <img className="cuenta-foto" src={c.cuenta.foto} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span className="row-icon" aria-hidden="true">
            <Cloud size={18} />
          </span>
        )}
        <div className="row-body" aria-live="polite">
          <div className="row-title">{c.cuenta.nombre || c.cuenta.email}</div>
          <div className="row-sub">{c.cuenta.email}</div>
          <div className="row-sub">{estado}</div>
        </div>
      </div>
      {c.faltaPermiso && (
        <>
          <Notice>Google pide confirmar de nuevo para seguir guardando la copia. Es un toque y volvés acá.</Notice>
          <button type="button" className="btn btn-primary" onClick={renovarPermiso}>
            Seguir guardando en Drive
          </button>
        </>
      )}
      {(c.error || c.aviso) && (
        <p className="hint" role={c.error ? 'alert' : 'status'}>
          {c.error ?? c.aviso}
        </p>
      )}
      {!c.faltaPermiso && (
        <button
          type="button"
          className="btn"
          onClick={() => {
            cerrarAviso();
            guardarCopia();
          }}
          disabled={ocupado}
        >
          Guardar copia ahora
        </button>
      )}
      <button type="button" className="btn" onClick={() => restaurarDesdeDrive()} disabled={ocupado}>
        Traer la copia del Drive
      </button>
      <p className="hint" style={{ margin: 0 }}>
        Traer la copia suma lo que falte en este celular; no borra nada de lo que ya tenés.
      </p>
      <button type="button" className="btn btn-danger" onClick={() => desconectar()} disabled={ocupado}>
        Dejar de guardar en Drive
      </button>
    </div>
  );
}

function Fila({ icono: Icono, titulo, sub }: { icono: typeof Cloud; titulo: string; sub: string }) {
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
      <span className="row-icon" aria-hidden="true">
        <Icono size={18} />
      </span>
      <div className="row-body">
        <div className="row-title">{titulo}</div>
        <div className="row-sub">{sub}</div>
      </div>
    </div>
  );
}

function ArchivoDeRespaldo() {
  const { show } = useToast();
  const [error, setError] = useState('');

  const guardar = async () => {
    const texto = JSON.stringify(await armarRespaldo(db));
    const url = URL.createObjectURL(new Blob([texto], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = nombreDeArchivo(todayISO());
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const restaurar = async (archivo: File | undefined) => {
    if (!archivo) return;
    setError('');
    try {
      const total = await restaurarRespaldo(db, leerRespaldo(await archivo.text()));
      show(total === 0 ? 'Este celular ya tenía todo lo del archivo' : `Listo: se sumaron ${total} datos del archivo`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="card glass stack">
      <Fila icono={FileDown} titulo="Archivo en el dispositivo" sub="Guarda todo en un archivo que podés mandarte o pasar a otro celular." />
      <button type="button" className="btn" onClick={guardar}>
        Guardar archivo de respaldo
      </button>
      <label className="btn">
        Restaurar desde un archivo
        <input
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            restaurar(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </label>
      {error ? (
        <p className="hint" role="alert">{error}</p>
      ) : (
        <p className="hint" style={{ margin: 0 }}>Restaurar suma lo que falte; no borra nada de lo que ya tenés.</p>
      )}
    </div>
  );
}

export function Respaldo() {
  const [estado, setEstado] = useState<Persistencia>('cargando');
  const copia = useCopiaDrive();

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
        {!copia.cuenta && (
          <Notice>
            Tus datos se guardan solo en este dispositivo. Se pueden perder si borrás los datos del navegador o cambiás de
            celular. Por eso conviene tener una copia.
          </Notice>
        )}

        <Section title="Copia en Google Drive">
          <CopiaEnDrive />
        </Section>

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

        <Section title="Archivo de respaldo">
          <ArchivoDeRespaldo />
        </Section>
      </div>
    </>
  );
}
