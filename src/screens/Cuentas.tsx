import { Banknote, CreditCard, Landmark, PiggyBank, Plus, Smartphone, Users, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useSheets } from '../components/sheets';
import { EmptyState, Section, TopBar } from '../components/ui';
import { useDatosPerfilActivo } from '../db/consultas';
import type { Cuenta, TipoCuenta } from '../db/tipos';
import { formatMoney } from '../lib/money';
import { saldosPorCuenta } from '../lib/saldos';

const ICONO: Record<TipoCuenta, LucideIcon> = {
  banco: Landmark,
  efectivo: Banknote,
  billetera: Smartphone,
  ahorro: PiggyBank,
  credito: CreditCard,
};

const NOMBRE_TIPO: Record<TipoCuenta, string> = {
  banco: 'Cuenta bancaria',
  efectivo: 'Efectivo',
  billetera: 'Billetera digital',
  ahorro: 'Ahorro',
  credito: 'Tarjeta de crédito',
};

export function Cuentas() {
  const { open } = useSheets();
  const datos = useDatosPerfilActivo();
  const saldos = datos ? saldosPorCuenta(datos.cuentas, datos.movimientos) : new Map<string, number>();

  const activas = datos ? datos.cuentas.filter((c) => !c.archivada) : [];
  const archivadas = datos ? datos.cuentas.filter((c) => c.archivada) : [];

  const fila = (c: Cuenta) => {
    const Icon = ICONO[c.tipo];
    const saldo = saldos.get(c.id) ?? 0;
    const esDeuda = c.tipo === 'credito' && saldo < 0;
    const texto = esDeuda ? `Debe ${formatMoney(-saldo, c.moneda)}` : formatMoney(saldo, c.moneda);
    return (
      <button
        key={c.id}
        type="button"
        className="row"
        onClick={() => open('cuenta', c.id)}
        aria-label={`${c.nombre}, ${NOMBRE_TIPO[c.tipo]}${c.archivada ? ', archivada' : ''}, ${texto}. Editar`}
      >
        <span className="row-icon" aria-hidden="true">
          <Icon size={18} />
        </span>
        <span className="row-body">
          <span className="row-title">{c.nombre}</span>
          <br />
          <span className="row-sub">
            {NOMBRE_TIPO[c.tipo]}
            {c.moneda === 'USD' ? ' · dólares' : ''}
          </span>
        </span>
        <span className={`row-amount num ${esDeuda ? 'debt' : ''}`}>{texto}</span>
      </button>
    );
  };

  return (
    <>
      <TopBar
        title="Cuentas"
        actions={
          <button type="button" className="btn icon-btn glass-thin" onClick={() => open('cuenta')} aria-label="Nueva cuenta">
            <Plus size={20} />
          </button>
        }
      />
      {datos && !datos.perfil ? (
        <EmptyState
          icon={Users}
          title="Primero creá un perfil"
          text="Cada perfil tiene sus propias cuentas: las de tu plata personal no se mezclan con las del negocio."
          action={
            <button type="button" className="btn btn-primary" onClick={() => open('perfil')}>
              Nuevo perfil
            </button>
          }
        />
      ) : datos && datos.cuentas.length > 0 ? (
        <>
          {activas.length > 0 ? (
            <div className="list glass">{activas.map(fila)}</div>
          ) : (
            <p className="hint" style={{ margin: '0 4px' }}>
              Todas tus cuentas están archivadas. Creá una nueva con el «+» o desarchivá una de abajo.
            </p>
          )}
          {archivadas.length > 0 && (
            <Section title="Archivadas">
              <div className="list glass archivadas">{archivadas.map(fila)}</div>
              <p className="hint" style={{ margin: '8px 4px 0' }}>
                No aparecen al cargar gastos ni ingresos. Sus movimientos se conservan y su saldo sigue contando en el total.
              </p>
            </Section>
          )}
        </>
      ) : datos ? (
        <EmptyState
          icon={Wallet}
          title="Agregá tu primera cuenta"
          text="Itaú, BROU, Santander, efectivo, una billetera digital o una tarjeta de crédito. Cada una muestra su saldo y sus movimientos."
          action={
            <button type="button" className="btn btn-primary" onClick={() => open('cuenta')}>
              Nueva cuenta
            </button>
          }
        />
      ) : null}
    </>
  );
}
