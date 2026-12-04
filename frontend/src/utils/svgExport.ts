/** Convierte un título en un nombre de archivo legible y seguro. */
export function buildSafeFilename(title: string, ext: 'png' | 'svg'): string {
  const clean = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `mapa_mental_${clean || 'via'}.${ext}`;
}

/** Clona el SVG con dimensiones reales, namespace XML y fondo blanco limpio. */
function prepareExportSvg(svgEl: SVGSVGElement, padding = 28): {
  svgString: string;
  width: number;
  height: number;
} {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;

  let vx = 0;
  let vy = 0;
  let vw = 0;
  let vh = 0;

  const vb = svgEl.getAttribute('viewBox');
  if (vb) {
    const parts = vb.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
      [vx, vy, vw, vh] = parts;
    }
  }
  if (!vw || !vh) {
    const rect = svgEl.getBoundingClientRect();
    vw = Math.max(rect.width, 800);
    vh = Math.max(rect.height, 450);
  }

  const outW = Math.ceil(vw + padding * 2);
  const outH = Math.ceil(vh + padding * 2);

  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('viewBox', `${vx - padding} ${vy - padding} ${outW} ${outH}`);
  clone.setAttribute('width', String(outW));
  clone.setAttribute('height', String(outH));
  clone.removeAttribute('style');

  // Fondo blanco sólido para que la imagen descargada sea legible en cualquier visor
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('x', String(vx - padding));
  bg.setAttribute('y', String(vy - padding));
  bg.setAttribute('width', String(outW));
  bg.setAttribute('height', String(outH));
  bg.setAttribute('fill', '#ffffff');
  clone.insertBefore(bg, clone.firstChild);

  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(clone);
  return { svgString, width: outW, height: outH };
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Descarga el mapa mental en formato vectorial SVG. */
export function downloadSvg(svgEl: SVGSVGElement, title: string): void {
  const { svgString } = prepareExportSvg(svgEl);
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, buildSafeFilename(title, 'svg'));
}

/** Rasteriza el SVG en un canvas 2x con fondo blanco y descarga una imagen PNG nítida. */
export async function downloadSvgAsPng(
  svgEl: SVGSVGElement,
  title: string,
  scale = 2,
): Promise<void> {
  const { svgString, width, height } = prepareExportSvg(svgEl);
  // Limita el tamaño máximo de canvas para evitar errores de memoria en dispositivos móviles
  const maxDim = 4096;
  const effectiveScale = Math.min(scale, maxDim / Math.max(width, height, 1));
  const canvasW = Math.max(1, Math.round(width * effectiveScale));
  const canvasH = Math.max(1, Math.round(height * effectiveScale));

  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;

  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvasW;
        canvas.height = canvasH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo inicializar el lienzo para exportar la imagen.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvasW, canvasH);
        ctx.drawImage(img, 0, 0, canvasW, canvasH);

        canvas.toBlob((blob) => {
          if (blob) {
            triggerDownload(blob, buildSafeFilename(title, 'png'));
            resolve();
          } else {
            reject(new Error('No se pudo generar el archivo PNG.'));
          }
        }, 'image/png');
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('No se pudo convertir el diagrama a imagen PNG.'));
    img.src = dataUrl;
  });
}
