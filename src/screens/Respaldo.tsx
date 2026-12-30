import { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, Cloud, FileDown, LoaderCircle, ShieldCheck } from 'lucide-react';
import { TopBar } from '../components/ui';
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
import { cartelDeCopia } from '../respaldo/estado';
import type { Accion } from '../respaldo/estado';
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
      show(total === 0 ? 'Este dispositivo ya tenía todo lo del archivo' : `Listo: se sumaron ${total} datos del archivo`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="stack">
      <Fila icono={FileDown} titulo="Archivo en el dispositivo" sub="Plan B, a mano: guarda todo en un archivo que podés mandarte o pasar a otro dispositivo." />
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


/** Cartel principal: dice en una frase si los datos están a salvo y, si no, cómo resolverlo. */
function EstadoDeLaCopia() {
  const c = useCopiaDrive();
  const cartel = cartelDeCopia(c, cuando, navigator.onLine);
  const Icono = cartel.tono === 'ok' ? CircleCheck : cartel.tono === 'trabajando' ? LoaderCircle : CircleAlert;
  const ocupado = c.trabajando !== 'no';

  const hacer = (accion: Accion) => {
    if (accion === 'conectar') conectar();
    else if (accion === 'renovar') renovarPermiso();
    else {
      cerrarAviso();
      guardarCopia();
    }
  };

  return (
    <div className={`card glass stack estado-copia ${cartel.tono}`} aria-live="polite">
      <div className="estado-copia-cabeza">
        <span className="estado-copia-icono" aria-hidden="true">
          <Icono size={26} />
        </span>
        <div className="row-body">
          <h2 className="estado-copia-titulo">{cartel.titulo}</h2>
          <p className="row-sub">{cartel.detalle}</p>
        </div>
      </div>
      {cartel.accion && (
        <button type="button" className="btn btn-primary" onClick={() => hacer(cartel.accion!.tipo)} disabled={ocupado}>
          {cartel.accion.texto}
        </button>
      )}
      {!c.cuenta && c.configurado && (
        <p className="hint" style={{ margin: 0 }}>
          Si ya tenías una copia de otro dispositivo, tus datos vuelven solos al conectar.
        </p>
      )}
      {c.cuenta && (
        <>
          <button type="button" className="btn" onClick={() => restaurarDesdeDrive()} disabled={ocupado}>
            Recuperar mis datos
          </button>
          <p className="hint" style={{ margin: 0 }} role={c.aviso ? 'status' : undefined}>
            {c.aviso ?? 'Para cuando cambiás de dispositivo o te falta algo. Suma lo que falte; no borra nada.'}
          </p>
        </>
      )}
    </div>
  );
}

/** Lo que casi nunca hace falta tocar. Está todo, pero guardado. */
function OpcionesAvanzadas() {
  const c = useCopiaDrive();
  const ocupado = c.trabajando !== 'no';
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
    <details className="more avanzadas">
      <summary>Opciones avanzadas</summary>
      <div className="card glass stack">
        {c.cuenta && (
          <>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              {c.cuenta.foto ? (
                <img className="cuenta-foto" src={c.cuenta.foto} alt="" referrerPolicy="no-referrer" />
              ) : (
                <span className="row-icon" aria-hidden="true">
                  <Cloud size={18} />
                </span>
              )}
              <div className="row-body">
                <div className="row-title">Copia en Google Drive</div>
                <div className="row-sub">{c.cuenta.email}</div>
              </div>
            </div>
            <button
              type="button"
              className="btn"
              onClick={() => {
                cerrarAviso();
                guardarCopia();
              }}
              disabled={ocupado || c.faltaPermiso}
            >
              Guardar copia ahora
            </button>
            <p className="hint" style={{ margin: 0 }}>No hace falta: la copia se guarda sola unos segundos después de cada cambio.</p>
            <hr className="separador" />
          </>
        )}

        <Fila
          icono={ShieldCheck}
          titulo={
            estado === 'cargando'
              ? 'Revisando…'
              : estado === 'protegido'
                ? 'Datos protegidos en el navegador'
                : estado === 'no-protegido'
                  ? 'Datos sin protección en el navegador'
                  : 'Protección no disponible en este navegador'
          }
          sub={
            estado === 'protegido'
              ? 'El navegador no va a borrar tus datos para liberar espacio.'
              : 'Si al dispositivo le falta espacio, el navegador podría borrar los datos. Instalar la app en la pantalla de inicio ayuda.'
          }
        />
        {estado === 'no-protegido' && (
          <button type="button" className="btn" onClick={proteger}>
            Pedir protección
          </button>
        )}
        <hr className="separador" />

        <ArchivoDeRespaldo />

        {c.cuenta && (
          <>
            <hr className="separador" />
            <button type="button" className="btn btn-danger" onClick={() => desconectar()} disabled={ocupado}>
              Dejar de guardar en Drive
            </button>
            <p className="hint" style={{ margin: 0 }}>
              Apaga la copia automática. La copia que ya está en tu Drive queda ahí. No lo toques salvo que quieras cambiar de cuenta.
            </p>
          </>
        )}
      </div>
    </details>
  );
}

export function Respaldo() {
  return (
    <>
      <TopBar title="Respaldo y datos" back="/mas" />
      <div className="stack">
        <EstadoDeLaCopia />
        <OpcionesAvanzadas />
      </div>
    </>
  );
}
