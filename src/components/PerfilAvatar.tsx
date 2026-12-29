import { User } from 'lucide-react';
import type { Perfil } from '../db/tipos';
import { iconoDePerfil } from './perfil-visual';

type Props = {
  perfil: Pick<Perfil, 'icono' | 'color' | 'foto'> | null | undefined;
  /** Pinta el círculo con el color del perfil (en listas). Si no, usa el acento del perfil activo. */
  conColor?: boolean;
  size?: number;
};

/** Círculo del perfil: su foto si tiene, o su ícono. */
export function PerfilAvatar({ perfil, conColor = false, size = 30 }: Props) {
  const Icon = perfil ? iconoDePerfil(perfil.icono) : User;
  const style = { width: size, height: size, ...(conColor && perfil ? { background: `hsl(${perfil.color} 78% 50%)` } : {}) };
  return (
    <span className="profile-dot" style={style} aria-hidden="true">
      {perfil?.foto ? <img className="profile-foto" src={perfil.foto} alt="" /> : <Icon size={Math.round(size * 0.53)} />}
    </span>
  );
}
