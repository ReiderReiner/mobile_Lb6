/* ЛБ6: мобільний вебзастосунок (PWA) — класифікація рослин (варіант 6) моделлю Edge Impulse у WebAssembly. */
(async () => {
  const $ = (id) => document.getElementById(id);
  const MODEL = new URLSearchParams(location.search).get('model') || 'models/int8/';

  // Service worker — робота офлайн і встановлення на головний екран
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  let installEvt = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('installBtn').hidden = false; });
  $('installBtn').onclick = () => { if (installEvt) { installEvt.prompt(); installEvt = null; $('installBtn').hidden = true; } };

  // Вкладки
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === b.dataset.view));
    if (b.dataset.view !== 'view-camera') stopLive();
  });

  // ---------------------------------------------------------------- модель
  let clf, loadMs;
  try {
    const t0 = performance.now();
    clf = await new EdgeImpulseClassifier(MODEL).init();
    loadMs = performance.now() - t0;
    $('status').textContent = `Модель ${MODEL.includes('int8') ? 'int8' : 'float32'} · ${clf.inputWidth}×${clf.inputHeight} RGB · ` +
      `${loadMs.toFixed(0)} мс` + (clf.wasmBytes ? ` · ${(clf.wasmBytes / 1024).toFixed(0)} KB` : '');
  } catch (e) {
    $('status').innerHTML = `<span class="err">${e.message}</span>`;
    return;
  }
  const W = clf.inputWidth, H = clf.inputHeight;

  function show(prefix, img) {
    ImagePrep.drawPreview($(prefix + 'Preview'), img);
    const r = clf.classifyTimed(ImagePrep.toFeatures(img));
    $(prefix + 'Answer').innerHTML = `<span class="big">${r.top.label}</span>` +
      `<span class="meta">${(r.top.value * 100).toFixed(1)}% впевненості<br>${r.timeMs.toFixed(1)} мс на пристрої</span>`;
    $(prefix + 'Probs').innerHTML = r.results.map(c =>
      `<div class="${c.label === r.top.label ? 'win' : ''}"><span>${c.label}</span>` +
      `<i style="width:${Math.max(1, c.value * 100)}%"></i>${(c.value * 100).toFixed(1)}%</div>`).join('');
    return r;
  }

  // ---------------------------------------------------------------- камера
  const video = $('video');
  let stream = null, liveTimer = null;
  $('camStart').onclick = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
      video.srcObject = stream; await video.play();
      $('camMsg').textContent = 'Наведіть на рослину та натисніть «Знімок» або увімкніть живий режим';
      $('camShot').disabled = false; $('camStart').disabled = true;
    } catch (e) {
      $('camMsg').textContent = 'Немає доступу до камери: ' + e.message + ' (потрібен HTTPS)';
    }
  };
  // Як у Edge Impulse (Fit shortest axis): центральний квадрат кадру → розмір входу моделі (96×96 для MobileNetV2)
  const camClassify = () => { if (video.videoWidth) show('cam', ImagePrep.fitShortestAxis(video, W, H)); };
  $('camShot').onclick = () => { camClassify(); navigator.vibrate?.(15); };
  function stopLive() { clearInterval(liveTimer); liveTimer = null; $('camLive').checked = false; }
  $('camLive').onchange = (e) => {
    if (e.target.checked && stream) liveTimer = setInterval(camClassify, 300);
    else stopLive();
  };

  // ---------------------------------------------------------------- фото з галереї
  $('photoInput').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const view = $('photoView');
    view.src = URL.createObjectURL(file); view.style.display = 'block';
    show('photo', await ImagePrep.fromBlob(file, W, H));
    navigator.vibrate?.(15);
  };

  // ---------------------------------------------------------------- швидкодія
  const info = {
    'Браузер': navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 90),
    'Ядер CPU': navigator.hardwareConcurrency || 'н/д',
    'Пам\'ять (оцінка)': navigator.deviceMemory ? navigator.deviceMemory + ' ГБ' : 'н/д',
    'Екран': `${screen.width}×${screen.height} @${devicePixelRatio}x`,
    'Модель': MODEL,
    'Розмір WASM': clf.wasmBytes ? (clf.wasmBytes / 1024).toFixed(1) + ' KB' : 'н/д',
    'Завантаження моделі': loadMs.toFixed(0) + ' мс',
  };
  $('deviceInfo').innerHTML = Object.entries(info).map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('');

  let lastBench = null;
  $('benchBtn').onclick = async () => {
    $('benchBtn').disabled = true; $('benchOut').innerHTML = '<span>Виконується…</span><b></b>';
    await new Promise(r => setTimeout(r, 50));
    const f = new Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f[y * W + x] = ((x * 4) << 16) | ((y * 4) << 8) | 120;
    for (let i = 0; i < 20; i++) clf.classify(f);                // прогрів (JIT, кеші)
    // Таймер браузера має крок ~0.1 мс, тому міряємо пачками по 50 запусків і ділимо
    const batches = 10, per = 50, times = [];
    for (let b = 0; b < batches; b++) {
      const t0 = performance.now();
      for (let i = 0; i < per; i++) clf.classify(f);
      times.push((performance.now() - t0) / per);
      await new Promise(r => setTimeout(r, 0));                // не блокувати інтерфейс
    }
    times.sort((a, b) => a - b);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    lastBench = { avg, median: times[times.length >> 1], p95: times[Math.floor(times.length * 0.95)],
                  min: times[0], max: times[times.length - 1], fps: 1000 / avg, model: MODEL,
                  date: new Date().toLocaleString('uk-UA') };
    $('benchOut').innerHTML = [
      ['Середній час', lastBench.avg.toFixed(3) + ' мс'], ['Медіана', lastBench.median.toFixed(3) + ' мс'],
      ['p95', lastBench.p95.toFixed(3) + ' мс'], ['Мін / макс (пачки по 50)', `${lastBench.min.toFixed(3)} / ${lastBench.max.toFixed(3)} мс`],
      ['Інференсів/с', lastBench.fps.toFixed(0)],
    ].map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('');
    const hist = JSON.parse(localStorage.getItem('lab6-bench-v6') || '[]');
    hist.unshift(lastBench); localStorage.setItem('lab6-bench-v6', JSON.stringify(hist.slice(0, 10)));
    renderHistory();
    $('benchBtn').disabled = false; $('shareBtn').disabled = false;
  };
  function renderHistory() {
    const hist = JSON.parse(localStorage.getItem('lab6-bench-v6') || '[]');
    $('history').innerHTML = hist.length ? hist.map(h =>
      `<div>${h.date} · ${h.model} · ${h.avg.toFixed(3)} мс (p95 ${h.p95.toFixed(3)}) · ${h.fps.toFixed(0)}/с</div>`).join('')
      : 'Ще немає вимірювань.';
  }
  renderHistory();
  $('shareBtn').onclick = async () => {
    const text = `ЛБ6 (рослини, ${W}×${H}): ${lastBench.avg.toFixed(3)} мс/інференс (p95 ${lastBench.p95.toFixed(3)} мс), ` +
      `${lastBench.fps.toFixed(0)} інференсів/с, модель ${lastBench.model}, ${info['Браузер']}`;
    if (navigator.share) { try { await navigator.share({ text }); } catch {} }
    else { await navigator.clipboard.writeText(text); alert('Скопійовано'); }
  };
})();
