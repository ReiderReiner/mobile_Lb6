/*
 * Обгортка над WebAssembly-експортом Edge Impulse (edge-impulse-standalone.js + .wasm).
 * Підтримує обидва варіанти збірки Emscripten:
 *   • класичний — глобальний об'єкт Module з onRuntimeInitialized;
 *   • модульний (MODULARIZE) — Module є фабрикою, що повертає Promise.
 * Інтерфейс повторює run-impulse.js з експорту Edge Impulse.
 */
class EdgeImpulseClassifier {
  constructor(baseUrl) {
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
    this.module = null;
    this.properties = null;
    this.wasmBytes = null;
  }

  async init() {
    const base = this.baseUrl;
    const locateFile = (path) => base + path;
    const ready = new Promise((resolve, reject) => {
      // Класична збірка підхопить цей об'єкт: var Module = typeof Module != 'undefined' ? Module : {}
      window.Module = {
        locateFile,
        onRuntimeInitialized() { resolve(window.Module); },
        onAbort(e) { reject(new Error('WASM abort: ' + e)); },
      };
      const s = document.createElement('script');
      s.src = base + 'edge-impulse-standalone.js';
      s.onerror = () => reject(new Error(
        `Не знайдено ${s.src}. Розпакуйте експорт WebAssembly з Edge Impulse у цю папку.`));
      s.onload = () => {
        // Модульна збірка: Module — фабрика
        if (typeof window.Module === 'function') {
          window.Module({ locateFile }).then(resolve, reject);
        }
      };
      document.head.appendChild(s);
    });
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Модель не завантажилась за 30 с')), 30000));
    this.module = await Promise.race([ready, timeout]);
    if (typeof this.module.init === 'function') this.module.init();
    this.properties = this.module.get_properties ? this.module.get_properties() : {};
    this.wasmBytes = await this._fileSize(base + 'edge-impulse-standalone.wasm');
    return this;
  }

  async _fileSize(url) {
    try {
      const r = await fetch(url, { method: 'HEAD' });
      const len = r.headers.get('content-length');
      if (len) return Number(len);
      const b = await (await fetch(url)).arrayBuffer();
      return b.byteLength;
    } catch { return null; }
  }

  get inputWidth() { return this.properties.image_input_width || 64; }
  get inputHeight() { return this.properties.image_input_height || 64; }

  /** rawData — масив ознак (для зображень: 0xRRGGBB на піксель). */
  classify(rawData, debug = false) {
    const M = this.module;
    const typed = new Float32Array(rawData);
    const numBytes = typed.length * typed.BYTES_PER_ELEMENT;
    const ptr = M._malloc(numBytes);
    const heap = new Uint8Array(M.HEAPU8.buffer, ptr, numBytes);
    heap.set(new Uint8Array(typed.buffer));
    let ret;
    try {
      ret = M.run_classifier(heap.byteOffset, rawData.length, debug);
    } finally {
      M._free(ptr);
    }
    if (ret.result !== 0) throw new Error('Помилка класифікації, код ' + ret.result);
    const out = { anomaly: ret.anomaly, results: [] };
    if (typeof ret.size === 'function') {
      for (let i = 0; i < ret.size(); i++) {
        const c = ret.get(i);
        out.results.push({ label: String(c.label), value: c.value });
        if (c.delete) c.delete();
      }
    } else if (Array.isArray(ret.results)) {
      out.results = ret.results.map(c => ({ label: String(c.label), value: c.value }));
    }
    if (ret.delete) ret.delete();
    return out;
  }

  /** Класифікація з вимірюванням часу (мс). */
  classifyTimed(rawData) {
    const t0 = performance.now();
    const r = this.classify(rawData);
    r.timeMs = performance.now() - t0;
    r.top = r.results.reduce((a, b) => (b.value > a.value ? b : a), { label: '?', value: -1 });
    return r;
  }
}

window.EdgeImpulseClassifier = EdgeImpulseClassifier;
