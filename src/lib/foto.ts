/** Lado de la foto guardada, en píxeles: alcanza para verse nítida en el círculo del perfil. */
const LADO = 160;

/**
 * Achica una imagen elegida por la persona a un cuadrado chico (recorta el centro) y la devuelve
 * como JPEG en data URL, para guardarla dentro del perfil. Una foto del celular de varios MB queda en unos 10 a 15 KB.
 */
export async function achicarFoto(archivo: Blob): Promise<string> {
  let imagen: ImageBitmap;
  try {
    imagen = await createImageBitmap(archivo);
  } catch {
    throw new Error('Ese archivo no es una foto que se pueda abrir. Probá con otra.');
  }
  const lado = Math.min(imagen.width, imagen.height);
  const lienzo = document.createElement('canvas');
  lienzo.width = LADO;
  lienzo.height = LADO;
  const ctx = lienzo.getContext('2d');
  if (!ctx) throw new Error('No se pudo preparar la foto.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(imagen, (imagen.width - lado) / 2, (imagen.height - lado) / 2, lado, lado, 0, 0, LADO, LADO);
  imagen.close();
  return lienzo.toDataURL('image/jpeg', 0.82);
}
