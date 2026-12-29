import { useSheets } from './sheets';
import { usePerfilActivo } from '../db/consultas';
import { PerfilAvatar } from './PerfilAvatar';

/** Muestra el perfil activo, con su color e ícono, y abre el selector. */
export function ProfilePill() {
  const { open } = useSheets();
  const perfil = usePerfilActivo();
  const nombre = perfil === undefined ? '…' : (perfil?.nombre ?? 'Sin perfil');
  return (
    <button
      type="button"
      className="btn profile-pill glass-thin"
      onClick={() => open('selector-perfil')}
      aria-label={`Perfil activo: ${perfil ? perfil.nombre : 'ninguno'}. Cambiar de perfil`}
    >
      <PerfilAvatar perfil={perfil} />
      <span>{nombre}</span>
    </button>
  );
}
