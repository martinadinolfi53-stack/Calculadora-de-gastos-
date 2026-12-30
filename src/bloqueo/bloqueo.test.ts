import { beforeEach, describe, expect, it, vi } from 'vitest';
import { codigoCorrecto, codigoValido, esperaTras, guardarCodigo } from './codigo';

describe('código de la app', () => {
  it('guarda una huella, no el código', async () => {
    const g = await guardarCodigo('1234');
    expect(JSON.stringify(g)).not.toContain('1234');
    expect(await codigoCorrecto('1234', g)).toBe(true);
    expect(await codigoCorrecto('1235', g)).toBe(false);
    expect(await codigoCorrecto('123', g)).toBe(false);
  });

  it('el mismo código da huellas distintas (sal al azar)', async () => {
    const a = await guardarCodigo('0000');
    const b = await guardarCodigo('0000');
    expect(a.huella).not.toBe(b.huella);
  });

  it('solo acepta 4 números', () => {
    expect(codigoValido('0420')).toBe(true);
    expect(codigoValido('12a4')).toBe(false);
    expect(codigoValido('12345')).toBe(false);
  });

  it('después de 5 errores hace esperar, cada vez más, hasta 15 minutos', () => {
    expect(esperaTras(4)).toBe(0);
    expect(esperaTras(5)).toBe(30_000);
    expect(esperaTras(6)).toBe(60_000);
    expect(esperaTras(50)).toBe(15 * 60_000);
  });
});

function almacen(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

describe('bloqueo al abrir', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('localStorage', almacen());
    vi.stubGlobal('sessionStorage', almacen());
  });

  it('sin bloqueo puesto, la app abre directo', async () => {
    const e = await import('./estado');
    expect(e.leerEstado().bloqueada).toBe(false);
  });

  it('con bloqueo, al abrir de nuevo pide el código; el correcto abre y el incorrecto no', async () => {
    let e = await import('./estado');
    await e.activar('2468');
    // Se cierra la app del todo y se abre más tarde.
    sessionStorage.clear();
    vi.resetModules();
    e = await import('./estado');
    expect(e.leerEstado().bloqueada).toBe(true);
    expect((await e.probarCodigo('1111')).ok).toBe(false);
    expect(e.leerEstado().bloqueada).toBe(true);
    expect((await e.probarCodigo('2468')).ok).toBe(true);
    expect(e.leerEstado().bloqueada).toBe(false);
  });

  it('una recarga enseguida (por ejemplo, al volver de Google) no lo vuelve a pedir', async () => {
    let e = await import('./estado');
    await e.activar('2468');
    vi.resetModules();
    e = await import('./estado');
    expect(e.leerEstado().bloqueada).toBe(false);
  });

  it('después de 5 errores no deja probar hasta que pase la espera, aunque sea el código correcto', async () => {
    const e = await import('./estado');
    await e.activar('2468');
    e.leerEstado().bloqueada = true; // simula la app bloqueada
    for (let i = 0; i < 4; i++) expect(await e.probarCodigo('0000')).toEqual({ ok: false, espera: 0 });
    expect(await e.probarCodigo('0000')).toEqual({ ok: false, espera: 30_000 });
    const r = await e.probarCodigo('2468');
    expect(r.ok).toBe(false);
  });

  it('desactivar saca el código y la app abre directo', async () => {
    let e = await import('./estado');
    await e.activar('2468');
    e.desactivar();
    sessionStorage.clear();
    vi.resetModules();
    e = await import('./estado');
    expect(e.leerEstado().bloqueada).toBe(false);
  });

  it('el bloqueo no viaja en la copia de Drive (se guarda aparte, en este dispositivo)', async () => {
    const { TABLAS } = await import('../respaldo/combinar');
    const e = await import('./estado');
    await e.activar('2468');
    expect(localStorage.getItem('calc.bloqueo')).not.toBeNull();
    expect(TABLAS as readonly string[]).not.toContain('config');
  });
});
