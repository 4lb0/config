(function () {
  'use strict';

  const cfg = window.APP_CONFIG;
  const decoder = window.AuthBackupDecoder;

  if (!cfg || typeof cfg !== 'object' || !cfg.token || !decoder) {
    document.body.innerHTML = '';
    const box = document.createElement('div');
    box.style.cssText = 'max-width:560px;margin:80px auto;padding:24px;font-family:-apple-system,sans-serif;color:#f4f4f8;background:#252736;border:1px solid #3c3f58;border-radius:16px;line-height:1.5';
    const h = document.createElement('h2');
    h.textContent = 'Abrí esta página desde el script';
    h.style.margin = '0 0 8px';
    const p = document.createElement('p');
    p.textContent = 'Ejecutá ./server.py en la terminal y entrá a la URL http://127.0.0.1:… que muestra. Abrir el HTML directo no funciona porque necesita el servidor local y la cámara.';
    p.style.margin = '0';
    box.append(h, p);
    document.body.appendChild(box);
    return;
  }

  const el = {
    video: document.getElementById('video'),
    videoWrap: document.getElementById('videoWrap'),
    cameraSelect: document.getElementById('cameraSelect'),
    imageInput: document.getElementById('imageInput'),
    cameraStatus: document.getElementById('cameraStatus'),
    cameraStatusText: document.getElementById('cameraStatusText'),
    lastCapture: document.getElementById('lastCapture'),
    cameraError: document.getElementById('cameraError'),
    cameraErrorText: document.getElementById('cameraErrorText'),
    retryCameraBtn: document.getElementById('retryCameraBtn'),
    destinationCard: document.getElementById('destinationCard'),
    destLabel: document.getElementById('destLabel'),
    destPath: document.getElementById('destPath'),
    destNote: document.getElementById('destNote'),
    progressBadge: document.getElementById('progressBadge'),
    progressFill: document.getElementById('progressFill'),
    batchList: document.getElementById('batchList'),
    progressNote: document.getElementById('progressNote'),
    accountsCount: document.getElementById('accountsCount'),
    accountFilter: document.getElementById('accountFilter'),
    accountsList: document.getElementById('accountsList'),
    accountsEmpty: document.getElementById('accountsEmpty'),
    finishBtn: document.getElementById('finishBtn'),
    passDialog: document.getElementById('passDialog'),
    passForm: document.getElementById('passForm'),
    passSummary: document.getElementById('passSummary'),
    pass1: document.getElementById('pass1'),
    pass2: document.getElementById('pass2'),
    showPass: document.getElementById('showPass'),
    passError: document.getElementById('passError'),
    passCancel: document.getElementById('passCancel'),
    passSubmit: document.getElementById('passSubmit'),
    resultDialog: document.getElementById('resultDialog'),
    resultSummary: document.getElementById('resultSummary'),
    resultPath: document.getElementById('resultPath'),
    resultStats: document.getElementById('resultStats'),
    resultWarning: document.getElementById('resultWarning'),
    resultCommand: document.getElementById('resultCommand'),
    resultReadmeWarning: document.getElementById('resultReadmeWarning'),
    resultClose: document.getElementById('resultClose'),
  };

  const captured = [];
  const capturedKeys = new Set();
  const accounts = [];
  const accountKeys = new Set();

  const camera = {
    stream: null,
    scanning: false,
    timer: null,
    busy: false,
    generation: 0,
    lastIgnoredText: '',
    lastIgnoredAt: 0,
    lastDupKey: null,
    flashTimer: null,
  };

  const scanCanvas = document.createElement('canvas');
  const scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });
  let saving = false;
  let audioCtx = null;

  function setCameraStatus(text, kind) {
    el.cameraStatus.className = 'video-status' + (kind ? ' ' + kind : '');
    el.cameraStatusText.textContent = text;
  }

  function showCameraError(text) {
    el.cameraErrorText.textContent = text;
    el.cameraError.hidden = false;
  }

  function hideCameraError() {
    el.cameraError.hidden = true;
    el.cameraErrorText.textContent = '';
  }

  function describeCameraError(err) {
    const name = err && err.name ? err.name : '';
    const message = err && err.message ? err.message : String(err || '');
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
      return 'Permiso de cámara denegado. Permití el acceso a la cámara para este sitio (127.0.0.1) desde el candado de la barra de direcciones del navegador y reintentá.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
      return 'No se encontró una cámara disponible en la Mac.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'No se pudo abrir la cámara: puede estar en uso por otra aplicación. Cerrá la otra app y reintentá.';
    }
    return 'No se pudo iniciar la cámara: ' + (message || name || 'error desconocido');
  }

  function beep() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1320, now + 0.09);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.14, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
    } catch (e) {
      // sin audio no pasa nada
    }
  }

  function flashCapture() {
    el.videoWrap.classList.add('captured');
    if (camera.flashTimer) clearTimeout(camera.flashTimer);
    camera.flashTimer = setTimeout(function () {
      el.videoWrap.classList.remove('captured');
      camera.flashTimer = null;
    }, 900);
  }

  function hasZeroBasedBatchIndex() {
    return captured.some(function (c) {
      return c.payload.batch_size > 1 && c.payload.batch_index === 0;
    });
  }

  function describeBatch(payload) {
    if (!payload.batch_size) return 'QR';
    if (payload.batch_size === 1) return 'QR único';
    const ordinal = hasZeroBasedBatchIndex() ? payload.batch_index + 1 : payload.batch_index;
    return 'parte ' + ordinal + ' de ' + payload.batch_size;
  }

  function computeExpected() {
    const groups = new Map();
    let unknown = 0;
    captured.forEach(function (c) {
      const p = c.payload;
      if (p.batch_size > 0) {
        const id = String(p.batch_id || 0);
        let group = groups.get(id);
        if (!group) {
          group = { size: p.batch_size, indices: new Set() };
          groups.set(id, group);
        }
        group.size = Math.max(group.size, p.batch_size);
        group.indices.add(p.batch_index);
      } else {
        unknown += 1;
      }
    });
    let expected = unknown;
    groups.forEach(function (g) {
      expected += Math.max(g.size, g.indices.size);
    });
    if (!captured.length) expected = 0;
    return Math.max(expected, captured.length);
  }

  function accountKey(acc) {
    return [acc.issuer, acc.name, acc.secret, acc.algorithm, acc.digits, acc.type, acc.counter].join('\u0000');
  }

  function handleQrText(text, source) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return;

    if (!/^otpauth-migration:\/\//i.test(trimmed)) {
      const now = Date.now();
      if (trimmed !== camera.lastIgnoredText || now - camera.lastIgnoredAt > 2500) {
        camera.lastIgnoredText = trimmed;
        camera.lastIgnoredAt = now;
        setCameraStatus('QR detectado, pero no es de Google Authenticator.', 'warn');
      }
      return;
    }

    let payload;
    try {
      payload = decoder.decodeMigrationUri(trimmed);
    } catch (err) {
      const now = Date.now();
      if (trimmed !== camera.lastIgnoredText || now - camera.lastIgnoredAt > 2500) {
        camera.lastIgnoredText = trimmed;
        camera.lastIgnoredAt = now;
        setCameraStatus('QR de Google Authenticator inválido: ' + (err.message || 'no se pudo leer'), 'warn');
      }
      return;
    }

    const hasBatchMeta = payload.batch_size > 0 && (payload.batch_id !== 0 || payload.batch_index !== 0 || payload.batch_size > 1);
    const key = hasBatchMeta
      ? 'batch:' + payload.batch_id + ':' + payload.batch_index + ':' + payload.batch_size
      : 'uri:' + payload.uri;

    if (capturedKeys.has(key)) {
      if (camera.lastDupKey !== key) {
        camera.lastDupKey = key;
        setCameraStatus('Este QR ya está capturado. Mostrá el siguiente.', 'ok');
      }
      return;
    }

    capturedKeys.add(key);
    camera.lastDupKey = null;

    let newAccounts = 0;
    payload.accounts.forEach(function (acc) {
      const k = accountKey(acc);
      if (accountKeys.has(k)) return;
      accountKeys.add(k);
      accounts.push(Object.assign({}, acc));
      newAccounts += 1;
    });

    captured.push({ key: key, uri: payload.uri, payload: payload });

    const batchText = describeBatch(payload);
    el.lastCapture.hidden = false;
    el.lastCapture.textContent =
      'QR capturado: ' + payload.accounts.length + ' cuentas (' + batchText + ')' +
      (newAccounts !== payload.accounts.length ? ' · ' + newAccounts + ' nuevas' : '') +
      '. Mostrá el siguiente QR si queda alguno.';
    setCameraStatus('QR capturado ✓ (' + batchText + ', ' + payload.accounts.length + ' cuentas). Mostrá el siguiente.', 'ok');
    beep();
    flashCapture();
    renderAccounts();
    updateUI();
  }

  function renderDestination() {
    const dest = cfg.destination || {};
    el.destinationCard.classList.remove('good', 'warn', 'bad');
    if (!dest.dir) {
      el.destinationCard.classList.add('bad');
      el.destLabel.textContent = '⛔ Sin destino escribible';
      el.destPath.textContent = dest.requested_dir || '—';
      el.destNote.textContent =
        'No se puede escribir en ' + (dest.requested_dir || 'el destino') + '. ' +
        (dest.error || '') + ' ' + (dest.fallback_error || '');
      return;
    }
    if (dest.fallback) {
      el.destinationCard.classList.add('warn');
      el.destLabel.textContent = '⚠ Destino alternativo (no es el USB)';
      el.destPath.textContent = dest.dir;
      el.destNote.textContent =
        'No se pudo escribir en ' + (dest.requested_dir || 'el USB') + ' (' + (dest.error || 'sin permisos') + '). ' +
        'El backup cifrado se guardará acá; después copialo al USB desde Finder.';
    } else {
      el.destinationCard.classList.add('good');
      el.destLabel.textContent = '✓ Destino: USB';
      el.destPath.textContent = dest.dir;
      el.destNote.textContent = 'El archivo cifrado (.gpg) y un LEEME se guardan directo en el USB.';
    }
  }

  function updateUI() {
    const expected = computeExpected();
    const n = captured.length;

    el.progressBadge.classList.remove('good', 'warn');
    if (!expected) {
      el.progressBadge.textContent = n + ' / ?';
    } else {
      el.progressBadge.textContent = n + ' / ' + expected;
      if (n >= expected) el.progressBadge.classList.add('good');
      else el.progressBadge.classList.add('warn');
    }

    const pct = expected ? Math.min(100, (n / expected) * 100) : (n ? 100 : 0);
    el.progressFill.style.width = pct + '%';
    el.progressFill.classList.toggle('complete', !!expected && n >= expected && n > 0);

    el.batchList.textContent = '';
    captured.forEach(function (c) {
      const chip = document.createElement('span');
      chip.className = 'batch-chip';
      chip.textContent = '✓ ' + describeBatch(c.payload) + ' · ' + c.payload.accounts.length + ' cuentas';
      el.batchList.appendChild(chip);
    });

    el.progressNote.classList.remove('warn', 'good');
    if (!n) {
      el.progressNote.textContent = 'Todavía no capturaste ningún QR.';
    } else if (expected && n < expected) {
      const missing = expected - n;
      el.progressNote.classList.add('warn');
      el.progressNote.textContent = 'Faltan ' + missing + ' QR de ' + expected + '. Seguí mostrando los QR en el teléfono.';
    } else {
      el.progressNote.classList.add('good');
      el.progressNote.textContent = 'QR completos: ' + n + (expected > 1 ? ' de ' + expected : '') + '.';
    }

    el.accountsCount.textContent = String(accounts.length);
    el.accountFilter.disabled = accounts.length === 0;
    const hasDestination = !!(cfg.destination && cfg.destination.dir);
    el.finishBtn.disabled = n === 0 || !hasDestination || saving;
  }

  function renderAccounts() {
    const query = (el.accountFilter.value || '').trim().toLowerCase();
    el.accountsList.textContent = '';
    let visible = 0;
    accounts.forEach(function (acc) {
      const titleText = acc.issuer || acc.name || '(sin nombre)';
      const subText = acc.issuer ? (acc.name || '') : '';
      const haystack = (titleText + ' ' + subText + ' ' + acc.issuer + ' ' + acc.name).toLowerCase();
      if (query && haystack.indexOf(query) === -1) return;
      visible += 1;

      const li = document.createElement('li');
      li.className = 'account-item';
      const main = document.createElement('div');
      main.className = 'account-main';
      const title = document.createElement('div');
      title.className = 'account-title';
      title.textContent = titleText;
      title.title = titleText;
      main.appendChild(title);
      if (subText) {
        const sub = document.createElement('div');
        sub.className = 'account-sub';
        sub.textContent = subText;
        sub.title = subText;
        main.appendChild(sub);
      }
      const meta = document.createElement('div');
      meta.className = 'account-meta';
      const tags = [acc.type.toUpperCase(), acc.digits + ' díg', acc.algorithm];
      tags.forEach(function (tagText) {
        const tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = tagText;
        meta.appendChild(tag);
      });
      li.append(main, meta);
      el.accountsList.appendChild(li);
    });

    if (!accounts.length) {
      el.accountsEmpty.hidden = false;
      el.accountsEmpty.textContent = 'Todavía no hay cuentas.';
    } else if (!visible) {
      el.accountsEmpty.hidden = false;
      el.accountsEmpty.textContent = 'Ninguna cuenta coincide con el filtro.';
    } else {
      el.accountsEmpty.hidden = true;
    }
  }

  // -------------------------------------------------------------------------
  // Cámara
  // -------------------------------------------------------------------------

  function stopCamera() {
    camera.generation += 1;
    camera.scanning = false;
    camera.busy = false;
    camera.lastDupKey = null;
    if (camera.timer) {
      clearTimeout(camera.timer);
      camera.timer = null;
    }
    if (camera.stream) {
      camera.stream.getTracks().forEach(function (track) {
        try { track.stop(); } catch (e) {}
      });
      camera.stream = null;
    }
    el.video.srcObject = null;
  }

  function scheduleScan(delay) {
    if (!camera.scanning) return;
    if (camera.timer) clearTimeout(camera.timer);
    camera.timer = setTimeout(scanFrame, delay);
  }

  function scanFrame() {
    camera.timer = null;
    if (!camera.scanning) return;
    if (!camera.busy && el.video.readyState >= 2 && el.video.videoWidth > 0 && typeof jsQR === 'function') {
      camera.busy = true;
      try {
        const w = el.video.videoWidth;
        const h = el.video.videoHeight;
        if (scanCanvas.width !== w) scanCanvas.width = w;
        if (scanCanvas.height !== h) scanCanvas.height = h;
        scanCtx.drawImage(el.video, 0, 0, w, h);
        const imageData = scanCtx.getImageData(0, 0, w, h);
        const result = jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });
        if (result && result.data) {
          handleQrText(result.data, 'camera');
        }
      } catch (e) {
        console.warn('Error escaneando frame:', e);
      }
      camera.busy = false;
    }
    scheduleScan(120);
  }

  async function populateCameraSelect() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    let devices = [];
    try {
      devices = (await navigator.mediaDevices.enumerateDevices()).filter(function (d) {
        return d.kind === 'videoinput';
      });
    } catch (e) {
      return;
    }
    let activeId = '';
    if (camera.stream) {
      const track = camera.stream.getVideoTracks()[0];
      if (track) {
        try { activeId = track.getSettings().deviceId || ''; } catch (e) {}
      }
    }
    el.cameraSelect.textContent = '';
    if (!devices.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Sin cámara';
      el.cameraSelect.appendChild(opt);
      el.cameraSelect.disabled = true;
      return;
    }
    devices.forEach(function (device, i) {
      const opt = document.createElement('option');
      opt.value = device.deviceId;
      opt.textContent = device.label || ('Cámara ' + (i + 1));
      el.cameraSelect.appendChild(opt);
    });
    if (activeId) {
      const exists = devices.some(function (d) { return d.deviceId === activeId; });
      if (exists) el.cameraSelect.value = activeId;
    }
    el.cameraSelect.disabled = devices.length < 2;
  }

  async function startCamera(deviceId) {
    stopCamera();
    hideCameraError();
    setCameraStatus('Pidiendo permiso para la cámara…', '');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraStatus('Cámara no disponible', 'error');
      showCameraError('Este navegador no permite usar la cámara. Probá con Chrome, Firefox o Safari actualizado.');
      return;
    }

    const gen = camera.generation;
    const constraints = {
      audio: false,
      video: {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    };
    if (deviceId) constraints.video.deviceId = { exact: deviceId };

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      if (gen !== camera.generation) return;
      setCameraStatus('No se pudo iniciar la cámara', 'error');
      showCameraError(describeCameraError(err));
      return;
    }
    if (gen !== camera.generation) {
      stream.getTracks().forEach(function (t) { t.stop(); });
      return;
    }

    camera.stream = stream;
    el.video.srcObject = stream;
    try {
      await el.video.play();
    } catch (e) {
      // autoplay muted debería funcionar; si falla, el usuario puede tocar la página
    }
    if (gen !== camera.generation) {
      stopCamera();
      return;
    }
    camera.scanning = true;
    camera.busy = false;
    setCameraStatus('Apuntá la cámara al QR del teléfono', '');
    populateCameraSelect();
    scheduleScan(160);
  }

  // -------------------------------------------------------------------------
  // Imágenes (fallback)
  // -------------------------------------------------------------------------

  function decodeImageFile(file) {
    return new Promise(function (resolve) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        try {
          const maxDim = 2400;
          const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, w, h);
          const data = ctx.getImageData(0, 0, w, h);
          const code = jsQR(data.data, w, h, { inversionAttempts: 'attemptBoth' });
          if (code && code.data) {
            handleQrText(code.data, 'image');
            resolve(true);
          } else {
            resolve(false);
          }
        } catch (e) {
          console.warn('Error leyendo imagen:', e);
          resolve(false);
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        resolve(false);
      };
      img.src = url;
    });
  }

  async function handleImageFiles(files) {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setCameraStatus('Leyendo imagen: ' + file.name + '…', '');
      const found = await decodeImageFile(file);
      if (!found) {
        setCameraStatus('No se encontró un QR legible en ' + file.name + '.', 'warn');
      }
    }
  }

  // -------------------------------------------------------------------------
  // Diálogos
  // -------------------------------------------------------------------------

  function showPassError(message) {
    el.passError.textContent = message;
    el.passError.classList.add('show');
  }

  function hidePassError() {
    el.passError.textContent = '';
    el.passError.classList.remove('show');
  }

  function updatePassVisibility() {
    const type = el.showPass.checked ? 'text' : 'password';
    el.pass1.type = type;
    el.pass2.type = type;
  }

  function setSaving(busy) {
    saving = busy;
    el.pass1.disabled = busy;
    el.pass2.disabled = busy;
    el.showPass.disabled = busy;
    el.passCancel.disabled = busy;
    el.passSubmit.disabled = busy;
    el.passSubmit.textContent = busy ? 'Cifrando backup…' : 'Cifrar y guardar';
    updateUI();
  }

  function openPassDialog() {
    if (!captured.length) return;
    if (!cfg.destination || !cfg.destination.dir) return;
    hidePassError();
    el.pass1.value = '';
    el.pass2.value = '';
    el.showPass.checked = false;
    updatePassVisibility();
    const expected = computeExpected();
    let summary = 'Se van a cifrar ' + accounts.length + ' cuentas de ' + captured.length + ' QR con GPG (AES-256).';
    if (expected && captured.length < expected) {
      summary += ' Atención: faltan ' + (expected - captured.length) + ' QR de ' + expected + '.';
    }
    el.passSummary.textContent = summary;
    el.passDialog.showModal();
    setTimeout(function () { el.pass1.focus(); }, 40);
  }

  function shellQuote(value) {
    return "'" + String(value).replace(/'/g, "'\\''") + "'";
  }

  function formatSize(bytes) {
    if (!Number.isFinite(bytes)) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function addResultStat(text, title) {
    const span = document.createElement('span');
    span.className = 'tag';
    span.textContent = text;
    if (title) span.title = title;
    el.resultStats.appendChild(span);
  }

  function showResult(data) {
    el.resultSummary.textContent =
      'Se cifraron ' + data.accounts + ' cuentas de ' + data.batches + ' QR con GPG (AES-256) y se verificó que el archivo se descifra correctamente.';
    el.resultPath.textContent = data.path;

    el.resultStats.textContent = '';
    addResultStat(data.accounts + ' cuentas');
    addResultStat(data.batches + ' QR');
    addResultStat(formatSize(data.size));
    addResultStat('sha256 ' + String(data.sha256).slice(0, 16) + '…', data.sha256);

    if (data.fallback) {
      el.resultWarning.classList.remove('hidden');
      el.resultWarning.textContent =
        'Se guardó en ' + data.dir + ' porque este proceso no pudo escribir en el USB (' +
        (data.fallback_reason || 'sin permisos') + '). El archivo ya está cifrado: copiá "' +
        data.filename + '" al USB desde Finder y borralo de ' + data.dir + ' cuando quieras.';
    } else {
      el.resultWarning.classList.add('hidden');
      el.resultWarning.textContent = '';
    }

    el.resultCommand.textContent =
      '# SHA-256 esperado: ' + data.sha256 + '\n' +
      'cd ' + shellQuote(data.dir) + '\n' +
      'shasum -a 256 ' + shellQuote(data.filename) + '\n' +
      'gpg --decrypt ' + shellQuote(data.filename) + ' > cuentas.json';

    if (data.readme_warning) {
      el.resultReadmeWarning.classList.remove('hidden');
      el.resultReadmeWarning.textContent = data.readme_warning;
    } else {
      el.resultReadmeWarning.classList.add('hidden');
      el.resultReadmeWarning.textContent = '';
    }

    el.resultDialog.showModal();
    setTimeout(function () { el.resultClose.focus(); }, 40);
  }

  async function submitPassphrase() {
    if (saving) return;
    hidePassError();
    const p1 = el.pass1.value;
    const p2 = el.pass2.value;
    const minLen = cfg.minPassphraseLen || 12;
    if (p1.length < minLen) {
      showPassError('La passphrase tiene que tener al menos ' + minLen + ' caracteres.');
      el.pass1.focus();
      return;
    }
    if (/[\r\n]/.test(p1)) {
      showPassError('La passphrase no puede tener saltos de línea.');
      el.pass1.focus();
      return;
    }
    if (p1 !== p2) {
      showPassError('Las passphrases no coinciden.');
      el.pass2.focus();
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-App-Token': cfg.token,
        },
        body: JSON.stringify({
          payloads: captured.map(function (c) { return c.uri; }),
          passphrase: p1,
        }),
      });
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!res.ok) {
        throw new Error((data && data.error) || ('Error del servidor (HTTP ' + res.status + ')'));
      }
      el.pass1.value = '';
      el.pass2.value = '';
      setSaving(false);
      el.passDialog.close();
      stopCamera();
      setCameraStatus('Backup guardado y verificado. Ya podés expulsar el USB.', 'ok');
      el.finishBtn.disabled = true;
      el.finishBtn.textContent = 'Backup guardado ✓';
      showResult(data);
    } catch (err) {
      setSaving(false);
      showPassError(err && err.message ? err.message : 'No se pudo guardar el backup.');
    }
  }

  // -------------------------------------------------------------------------
  // Eventos
  // -------------------------------------------------------------------------

  el.finishBtn.addEventListener('click', openPassDialog);
  el.accountFilter.addEventListener('input', renderAccounts);
  el.retryCameraBtn.addEventListener('click', function () {
    startCamera(el.cameraSelect.value || undefined);
  });
  el.cameraSelect.addEventListener('change', function () {
    if (el.cameraSelect.value) startCamera(el.cameraSelect.value);
  });
  el.imageInput.addEventListener('change', function () {
    const files = Array.from(el.imageInput.files || []);
    el.imageInput.value = '';
    if (files.length) handleImageFiles(files);
  });
  el.showPass.addEventListener('change', updatePassVisibility);
  el.passCancel.addEventListener('click', function () {
    if (!saving) el.passDialog.close();
  });
  el.passForm.addEventListener('submit', function (e) {
    e.preventDefault();
    submitPassphrase();
  });
  el.passDialog.addEventListener('cancel', function (e) {
    if (saving) e.preventDefault();
  });
  el.resultClose.addEventListener('click', function () {
    el.resultDialog.close();
  });
  window.addEventListener('pagehide', stopCamera);
  document.addEventListener('pointerdown', function () {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
  });

  // -------------------------------------------------------------------------
  // Init
  // -------------------------------------------------------------------------

  renderDestination();
  renderAccounts();
  updateUI();
  startCamera();
})();
