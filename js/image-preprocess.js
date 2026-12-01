/*
 * Підготовка зображень для моделі Edge Impulse (варіант 6: фото 64×64 RGB; вхід моделі — 64×64 для власної CNN або 96×96 для MobileNetV2).
 * Повторює налаштування блоку Image data в Edge Impulse:
 *   Resize mode = Fit shortest axis → коротша сторона масштабується до розміру входу,
 *   довша обрізається по центру; ознаки — по одному числу 0xRRGGBB на піксель.
 */
const ImagePrep = (() => {
  const work = document.createElement('canvas');
  const wctx = work.getContext('2d', { willReadFrequently: true });

  /** Будь-яке джерело (img, ImageBitmap, video, canvas) → ImageData w×h (центральний квадрат). */
  function fitShortestAxis(source, w, h, srcW, srcH) {
    srcW = srcW || source.videoWidth || source.naturalWidth || source.width;
    srcH = srcH || source.videoHeight || source.naturalHeight || source.height;
    const scale = Math.max(w / srcW, h / srcH);
    const cw = w / scale, ch = h / scale;               // розмір вирізаної області у пікселях джерела
    const sx = (srcW - cw) / 2, sy = (srcH - ch) / 2;
    work.width = w; work.height = h;
    wctx.imageSmoothingEnabled = true;
    wctx.imageSmoothingQuality = 'high';
    wctx.drawImage(source, sx, sy, cw, ch, 0, 0, w, h);
    return wctx.getImageData(0, 0, w, h);
  }

  /** ImageData → ознаки Edge Impulse (0xRRGGBB на піксель). */
  function toFeatures(imageData) {
    const { data } = imageData;
    const n = data.length / 4;
    const f = new Array(n);
    for (let i = 0; i < n; i++) f[i] = (data[i * 4] << 16) | (data[i * 4 + 1] << 8) | data[i * 4 + 2];
    return f;
  }

  /** Малює ImageData у canvas будь-якого розміру (попередній перегляд «що бачить модель»). */
  function drawPreview(canvas, imageData) {
    const tmp = document.createElement('canvas');
    tmp.width = imageData.width; tmp.height = imageData.height;
    tmp.getContext('2d').putImageData(imageData, 0, 0);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);
  }

  /** Файл/Blob → ImageData w×h. */
  async function fromBlob(blob, w, h) {
    const bmp = await createImageBitmap(blob);
    const d = fitShortestAxis(bmp, w, h, bmp.width, bmp.height);
    bmp.close && bmp.close();
    return d;
  }

  return { fitShortestAxis, toFeatures, drawPreview, fromBlob };
})();

window.ImagePrep = ImagePrep;
