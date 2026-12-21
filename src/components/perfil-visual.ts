import { Briefcase, Heart, Home, Store, User } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/** Colores del perfil: el tono tiñe el fondo y los acentos de toda la app. */
export const COLORES = [
  { hue: 222, nombre: 'Azul' },
  { hue: 268, nombre: 'Violeta' },
  { hue: 330, nombre: 'Rosa' },
  { hue: 18, nombre: 'Naranja' },
  { hue: 145, nombre: 'Verde' },
  { hue: 190, nombre: 'Turquesa' },
];

export const ICONOS: { id: string; icon: LucideIcon; nombre: string }[] = [
  { id: 'user', icon: User, nombre: 'Persona' },
  { id: 'store', icon: Store, nombre: 'Local' },
  { id: 'briefcase', icon: Briefcase, nombre: 'Trabajo' },
  { id: 'home', icon: Home, nombre: 'Casa' },
  { id: 'heart', icon: Heart, nombre: 'Familia' },
];

export function iconoDePerfil(id: string): LucideIcon {
  return ICONOS.find((i) => i.id === id)?.icon ?? User;
}

/** Tono por defecto de la app cuando todavía no hay perfil. */
export const HUE_POR_DEFECTO = 222;
