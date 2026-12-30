import { describe, expect, it } from 'vitest';
import type { EstadoCopia } from './automatico';
import { cartelDeCopia } from './estado';

const base: EstadoCopia = {
  configurado: true,
  cuenta: { email: 'yo@ejemplo.com', nombre: 'Yo', foto: '' },
  archivoId: 'a1',
  ultimaCopia: '2026-12-30T06:40:00.000Z',
  pendiente: false,
  trabajando: 'no',
  faltaPermiso: false,
  error: null,
  aviso: null,
};

const cuando = () => 'hoy 03:40';

describe('cartel de la copia', () => {
  it('dice «guardados» solo con copia al día', () => {
    const c = cartelDeCopia(base, cuando, true);
    expect(c.tono).toBe('ok');
    expect(c.titulo).toBe('Tus datos están guardados');
    expect(c.detalle).toContain('hoy 03:40');
    expect(c.accion).toBeUndefined();
  });

  it('sin Drive conectado avisa y ofrece conectar', () => {
    const c = cartelDeCopia({ ...base, cuenta: null, ultimaCopia: null }, cuando, true);
    expect(c.tono).toBe('aviso');
    expect(c.titulo).toContain('solo en este dispositivo');
    expect(c.accion?.tipo).toBe('conectar');
  });

  it('si falló la copia lo dice y ofrece probar de nuevo', () => {
    const c = cartelDeCopia({ ...base, pendiente: true, error: 'No hay conexión.' }, cuando, true);
    expect(c.tono).toBe('aviso');
    expect(c.titulo).toBe('No se pudo guardar la copia');
    expect(c.accion?.tipo).toBe('guardar');
  });

  it('si venció el permiso pide confirmar con Google', () => {
    const c = cartelDeCopia({ ...base, pendiente: true, faltaPermiso: true }, cuando, true);
    expect(c.accion?.tipo).toBe('renovar');
    expect(c.titulo).not.toContain('guardados');
  });

  it('con cambios sin copiar no dice «guardados»', () => {
    expect(cartelDeCopia({ ...base, pendiente: true }, cuando, true).accion?.tipo).toBe('guardar');
    const sinRed = cartelDeCopia({ ...base, pendiente: true }, cuando, false);
    expect(sinRed.detalle).toContain('No hay internet');
    expect(sinRed.accion).toBeUndefined();
  });

  it('conectado pero sin ninguna copia todavía', () => {
    const c = cartelDeCopia({ ...base, ultimaCopia: null }, cuando, true);
    expect(c.tono).toBe('aviso');
    expect(c.accion?.tipo).toBe('guardar');
  });

  it('mientras guarda muestra que está trabajando', () => {
    expect(cartelDeCopia({ ...base, trabajando: 'guardando' }, cuando, true).tono).toBe('trabajando');
  });
});
