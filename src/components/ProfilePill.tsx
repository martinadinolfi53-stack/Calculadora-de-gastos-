import { User } from 'lucide-react';
import { useSheets } from './sheets';
import { usePerfilActivo } from '../db/consultas';
import { iconoDePerfil } from './perfil-visual';

/** Muestra el perfil activo, con su color e ícono, y abre el selector. */
export function ProfilePill() {
  const { open } = useSheets();
  const perfil = usePerfilActivo();
  const Icon = perfil ? iconoDePerfil(perfil.icono) : User;
  const nombre = perfil === undefined ? '…' : (perfil?.nombre ?? 'Sin perfil');
  return (
    <button
      type="button"
      className="btn profile-pill glass-thin"
      onClick={() => open('selector-perfil')}
      aria-label={`Perfil activo: ${perfil ? perfil.nombre : 'ninguno'}. Cambiar de perfil`}
    >
      <span className="profile-dot" aria-hidden="true">
        <Icon size={16} />
      </span>
      <span>{nombre}</span>
    </button>
  );
}
