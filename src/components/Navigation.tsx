import { Boxes, CalendarClock, Ellipsis, House, ReceiptText, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { sectionOf } from '../lib/router';
import { ProfilePill } from './ProfilePill';
import { usePerfilActivo } from '../db/consultas';

type NavItem = { path: string; label: string; icon: LucideIcon };

// Las mismas secciones en celular y computadora; solo cambia dónde se ubican.
export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Inicio', icon: House },
  { path: '/movimientos', label: 'Movimientos', icon: ReceiptText },
  { path: '/fijos', label: 'Fijos', icon: CalendarClock },
  { path: '/cuentas', label: 'Cuentas', icon: Wallet },
  { path: '/mas', label: 'Más', icon: Ellipsis },
];

// Stock solo existe en los perfiles de negocio: ahí va en el menú, entre Cuentas y Más.
const STOCK: NavItem = { path: '/mas/stock', label: 'Stock', icon: Boxes };

/** Las secciones del menú para el tipo de perfil activo. */
export function itemsDelMenu(tipo?: string): NavItem[] {
  if (tipo !== 'negocio') return NAV_ITEMS;
  const mas = NAV_ITEMS.length - 1;
  return [...NAV_ITEMS.slice(0, mas), STOCK, NAV_ITEMS[mas]];
}

/** Qué sección del menú se marca: Stock y la ficha de un producto marcan Stock, no Más. */
export function seccionActiva(path: string, items: NavItem[]): string {
  const enStock = path === STOCK.path || path.startsWith(`${STOCK.path}/`);
  return enStock && items.includes(STOCK) ? STOCK.path : sectionOf(path);
}

function useMenu(path: string) {
  const items = itemsDelMenu(usePerfilActivo()?.tipo);
  return { items, active: seccionActiva(path, items) };
}

export function TabBar({ path }: { path: string }) {
  const { items, active } = useMenu(path);
  return (
    <nav className="tabbar glass-thin" aria-label="Secciones" style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}>
      {items.map(({ path: to, label, icon: Icon }) => (
        <a key={to} className="tab" href={`#${to}`} aria-current={active === to ? 'page' : undefined}>
          <Icon size={22} aria-hidden="true" />
          {label}
        </a>
      ))}
    </nav>
  );
}

export function Sidebar({ path }: { path: string }) {
  const { items, active } = useMenu(path);
  return (
    <aside className="sidebar glass-thin">
      <ProfilePill />
      <nav aria-label="Secciones">
        {items.map(({ path: to, label, icon: Icon }) => (
          <a key={to} className="side-link" href={`#${to}`} aria-current={active === to ? 'page' : undefined}>
            <Icon size={20} aria-hidden="true" />
            {label}
          </a>
        ))}
      </nav>
      <p className="side-foot">
        Atajos: <kbd>G</kbd> gasto · <kbd>I</kbd> ingreso · <kbd>T</kbd> transferir
      </p>
    </aside>
  );
}
