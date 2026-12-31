// Lector de QR y medallones NFC, el mismo para administración y entrenadores.
// jrEscaner.crear({ visor, nfc, activo, alLeer, avisar }) → { iniciar, detener, apagarNfc }
(() => {
  const LADO = 'jr_camara_lado';
  const REPETIR = 3000; // el mismo código se ignora hasta que se aleje este tiempo
  const TOPE = 15000;   // una respuesta que no llega no deja el lector trabado
  const PREFIJOS = ['', 'http://www.', 'https://www.', 'http://', 'https://'];
  const ico = d => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
  const I = {
    camara: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    luz: '<path d="M13 2 5 14h6l-1 8 8-12h-6z"/>',
    girar: '<path d="M4 11a8 8 0 0 1 14-4l2 2M20 4v5h-5M20 13a8 8 0 0 1-14 4l-2-2M4 20v-5h5"/>',
    apagar: '<path d="M12 3v9M6.5 6.5a8 8 0 1 0 11 0"/>'
  };

  // ── Medallón: Chrome ya entrega el texto limpio; se aceptan también datos con la cabecera NDEF.
  function textoDe(registro) {
    const d = registro?.data;
    if (!d) return '';
    try {
      let b = new Uint8Array(d.buffer || d, d.byteOffset || 0, d.byteLength), prefijo = '';
      if (registro.recordType === 'url' && b[0] < 5) { prefijo = PREFIJOS[b[0]]; b = b.slice(1); }
      else if (registro.recordType === 'text' && b[0] > 0 && b[0] < 9 && /^[a-z-]+$/i.test(new TextDecoder().decode(b.slice(1, 1 + b[0])))) b = b.slice(1 + b[0]);
      return prefijo + new TextDecoder(registro.encoding || 'utf-8').decode(b);
    } catch { return ''; }
  }

  // Lo que sirve de una lectura: el código del enlace del alumno o el texto tal cual.
  function codigoDe(texto) {
    const limpio = String(texto || '').replace(/[\x00-\x1F\x7F-\x9F]/g, '').trim();
    if (!limpio) return '';
    const m = limpio.match(/[?&](?:code|dni)=([^&#]+)/i);
    if (m) { try { return decodeURIComponent(m[1].replace(/\+/g, '%20')).trim(); } catch { return m[1].trim(); } }
    return /^https?:\/\//i.test(limpio) ? '' : limpio;
  }

  function codigoDeMedallon(mensaje) {
    for (const r of mensaje?.records || []) {
      if (r.recordType === 'smart-poster' && r.toRecords) {
        try { const c = codigoDeMedallon({ records: r.toRecords() }); if (c) return c; } catch {}
      } else { const c = codigoDe(textoDe(r)); if (c) return c; }
    }
    return '';
  }

  // ── Sonido y vibración: se entiende sin mirar la pantalla.
  let audio = null;
  function vibrar(tipo) {
    try { navigator.vibrate?.({ ok: 80, ojo: [60, 70, 60], no: [220, 90, 220] }[tipo]); } catch {}
  }
  function sonar(tipo) {
    vibrar(tipo);
    try {
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const notas = { ok: [[660, 0, .1], [880, .1, .28]], ojo: [[440, 0, .14], [440, .2, .14]], no: [[260, 0, .45]] }[tipo];
      notas.forEach(([hz, en, dura]) => {
        const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + en;
        o.frequency.value = hz; o.type = tipo === 'no' ? 'sawtooth' : 'sine';
        g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + dura);
        o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dura);
      });
    } catch {}
  }

  const conTiempo = (promesa, ms = 12000) => Promise.race([promesa, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
  const fallaDeRed = e => /timeout|failed to fetch|network|load failed/i.test(e?.message || '');

  // ── Lectura del cuadro: el lector propio del equipo si existe; si no, la librería.
  let detector;
  async function prepararDetector() {
    if (detector !== undefined) return;
    detector = null;
    try {
      if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) detector = new BarcodeDetector({ formats: ['qr_code'] });
    } catch { detector = null; }
  }
  let libreria = null, fallos = 0;
  const lienzo = document.createElement('canvas');
  async function leerCuadro(video, visor) {
    if (detector) {
      try { const r = await detector.detect(video); fallos = 0; return r[0]?.rawValue || ''; }
      catch { if (++fallos > 4) detector = null; return ''; }
    }
    if (typeof Html5Qrcode !== 'function') return '';
    if (!libreria) {
      const caja = document.createElement('div');
      caja.id = 'jr-escaner-libreria';
      caja.setAttribute('aria-hidden', 'true');
      caja.style.cssText = 'position:fixed;left:-9999px;top:0;width:300px;height:300px;overflow:hidden';
      document.body.append(caja);
      libreria = new Html5Qrcode(caja.id, { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false });
    }
    // Solo la parte del video que se ve en pantalla.
    const w = video.videoWidth, h = video.videoHeight, r = visor.clientWidth / visor.clientHeight || 1;
    const cw = Math.min(w, h * r), ch = cw / r, k = Math.min(1, 800 / Math.max(cw, ch));
    lienzo.width = cw * k; lienzo.height = ch * k;
    lienzo.getContext('2d', { alpha: false }).drawImage(video, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, lienzo.width, lienzo.height);
    const foto = await new Promise(si => lienzo.toBlob(si, 'image/jpeg', .85));
    if (!foto) return '';
    try { return (await libreria.scanFileV2(new File([foto], 'c.jpg', { type: 'image/jpeg' }), false)).decodedText || ''; } catch { return ''; }
  }

  function crear({ visor, nfc, activo = () => true, alLeer, avisar = () => {}, lado: ladoInicial = 'environment', claveLado = LADO, conTeclado = true }) {
    const escribe = conTeclado ? ' Escribe el código.' : '';
    visor.classList.add('visor');
    visor.innerHTML = `<video playsinline muted aria-label="Cámara"></video><div class="visor-marco" aria-hidden="true"><i></i></div>
      <div class="visor-estado" role="status"><p></p><button type="button" class="visor-encender">${ico(I.camara)}<span></span></button></div>
      <div class="visor-botones">
        <button type="button" data-v="luz" aria-pressed="false" aria-label="Linterna" hidden>${ico(I.luz)}</button>
        <button type="button" data-v="girar" aria-label="Cambiar de cámara" hidden>${ico(I.girar)}</button>
        <button type="button" data-v="apagar" aria-label="Apagar cámara">${ico(I.apagar)}</button></div>`;
    const video = visor.querySelector('video'), estado = visor.querySelector('.visor-estado');
    const boton = v => visor.querySelector(`[data-v="${v}"]`);
    let abierto = false, apagada = false, flujo = null, turno = 0, camaraId = null, despierto = null;

    function mostrar(modo, texto = '', accion = '') {
      visor.dataset.estado = modo; // leyendo | abriendo | parada
      estado.querySelector('p').textContent = texto;
      estado.querySelector('button').hidden = !accion;
      estado.querySelector('button span').textContent = accion;
    }

    // ── Una sola puerta para cámara, medallón y lector USB.
    let ocupado = false, ultimo = '', visto = 0;
    async function recibir(texto, origen) {
      const codigo = codigoDe(texto), ahora = Date.now();
      if (!codigo) { if (texto && !ocupado && ahora - visto > REPETIR) { visto = ahora; ultimo = ''; avisar('Ese código no es de un alumno.'); } return; }
      if (codigo === ultimo && ahora - visto < REPETIR) { visto = ahora; return; }
      if (ocupado || !activo(origen)) return;
      ocupado = true; ultimo = codigo; visto = ahora;
      visor.classList.add('leido');
      const tope = setTimeout(() => { ocupado = false; }, TOPE);
      try { await alLeer(codigo, origen); }
      catch (e) { console.error(e); }
      finally { clearTimeout(tope); ocupado = false; visto = Date.now(); visor.classList.remove('leido'); }
    }

    // ── Cámara
    function soltar() {
      turno++;
      flujo?.getTracks().forEach(t => { t.onended = null; t.stop(); });
      flujo = null; video.srcObject = null;
      despierto?.release?.().catch(() => {}); despierto = null;
    }

    async function encender() {
      if (!abierto || apagada || document.hidden) return;
      soltar();
      const mio = turno;
      mostrar('abriendo', 'Abriendo la cámara…');
      if (!navigator.mediaDevices?.getUserMedia) return mostrar('parada', 'Este equipo no permite usar la cámara.' + escribe);
      try {
        const lado = localStorage.getItem(claveLado) || ladoInicial;
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1280 }, height: { ideal: 960 }, ...(camaraId ? { deviceId: { exact: camaraId } } : { facingMode: { ideal: lado } }) } });
        if (mio !== turno) { s.getTracks().forEach(t => t.stop()); return; }
        flujo = s;
        const pista = s.getVideoTracks()[0], puede = pista.getCapabilities?.() || {};
        pista.onended = () => { soltar(); mostrar('parada', 'Se cortó la cámara.', 'Encender cámara'); };
        if (puede.focusMode?.includes('continuous')) pista.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        video.srcObject = s;
        await video.play();
        const camaras = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
        await prepararDetector();
        if (mio !== turno) return;
        visor.classList.toggle('espejo', pista.getSettings?.().facingMode === 'user');
        boton('luz').hidden = !puede.torch; boton('luz').setAttribute('aria-pressed', 'false');
        boton('girar').hidden = camaras.length < 2;
        mostrar('leyendo');
        try { navigator.wakeLock?.request('screen').then(w => { if (mio === turno) despierto = w; else w.release(); }, () => {}); } catch {}
        mirar(mio);
      } catch (e) {
        if (mio !== turno) return;
        soltar();
        if (camaraId) { camaraId = null; return encender(); }
        const que = { NotAllowedError: 'La cámara está bloqueada. Permítela en los ajustes del navegador.', NotFoundError: 'No se encontró una cámara.' + escribe, NotReadableError: 'Otra aplicación está usando la cámara. Ciérrala.' };
        mostrar('parada', que[e.name] || 'No se pudo abrir la cámara.', 'Reintentar');
      }
    }

    async function mirar(mio) {
      while (mio === turno) {
        if (video.readyState >= 2 && !ocupado) {
          const t = await leerCuadro(video, visor);
          if (mio !== turno) return;
          if (t) recibir(t, 'qr');
        }
        await new Promise(si => setTimeout(si, 90));
      }
    }

    visor.addEventListener('click', async ev => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.classList.contains('visor-encender')) { apagada = false; encender(); return; }
      const pista = flujo?.getVideoTracks()[0];
      if (b.dataset.v === 'apagar') { apagada = true; soltar(); mostrar('parada', 'Cámara apagada', 'Encender cámara'); }
      if (b.dataset.v === 'luz' && pista) {
        const si = b.getAttribute('aria-pressed') !== 'true';
        try { await pista.applyConstraints({ advanced: [{ torch: si }] }); b.setAttribute('aria-pressed', String(si)); } catch { avisar('No se pudo prender la linterna.'); }
      }
      if (b.dataset.v === 'girar' && pista) {
        const ajuste = pista.getSettings?.() || {};
        if (ajuste.facingMode) { camaraId = null; localStorage.setItem(claveLado, ajuste.facingMode === 'user' ? 'environment' : 'user'); }
        else {
          const lista = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
          camaraId = lista[(lista.findIndex(d => d.deviceId === ajuste.deviceId) + 1) % lista.length]?.deviceId || null;
        }
        encender();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (!abierto || apagada) return;
      if (document.hidden) soltar(); else encender();
    });

    // ── Medallón NFC: una sola escucha, que sí se apaga.
    let corte = null, abriendoNfc = false;
    function pintarNfc(modo, texto) {
      if (!nfc) return;
      nfc.dataset.estado = modo; // activo | activar | sin
      nfc.querySelector('span').textContent = texto;
    }
    async function encenderNfc(tocado = false) {
      if (!('NDEFReader' in window)) {
        pintarNfc('sin', 'Sin NFC');
        if (tocado) avisar('Este equipo no lee medallones. Usa la cámara, el código o un lector USB.');
        return;
      }
      if (corte || abriendoNfc) { if (tocado && corte) avisar('Listo: acerca el medallón a la parte de atrás del equipo.'); return; }
      abriendoNfc = true;
      const control = new AbortController();
      try {
        const lector = new NDEFReader();
        lector.onreading = ({ message, serialNumber }) => {
          if (control.signal.aborted) return;
          const codigo = codigoDeMedallon(message) || String(serialNumber || '').trim();
          if (codigo) recibir(codigo, 'nfc'); else avisar('Ese medallón está vacío.');
        };
        lector.onreadingerror = () => { if (!control.signal.aborted) { sonar('no'); avisar('No se leyó. Deja el medallón quieto un momento.'); } };
        await lector.scan({ signal: control.signal });
        if (!abierto) { control.abort(); return; }
        corte = control;
        pintarNfc('activo', 'NFC activo');
      } catch (e) {
        const que = {
          NotAllowedError: ['Activar NFC', 'Falta el permiso de NFC. Permítelo en los ajustes del navegador.'],
          NotReadableError: ['NFC apagado', 'Enciende el NFC en los ajustes del equipo y toca aquí otra vez.'],
          NotSupportedError: ['Sin NFC', 'Este equipo no lee medallones. Usa la cámara, el código o un lector USB.']
        }[e.name] || ['Activar NFC', 'No se pudo activar el NFC. Inténtalo otra vez.'];
        pintarNfc(e.name === 'NotSupportedError' ? 'sin' : 'activar', que[0]);
        if (tocado) avisar(que[1]);
      } finally { abriendoNfc = false; }
    }
    function apagarNfc() { corte?.abort(); corte = null; }
    nfc?.addEventListener('click', () => encenderNfc(true));

    // ── Lector USB: escribe como un teclado, muy rápido, y termina en Enter.
    let tecleado = '', ultimaTecla = 0;
    document.addEventListener('keydown', ev => {
      if (!abierto || ev.ctrlKey || ev.altKey || ev.metaKey || ev.target.closest?.('input,textarea,select,[contenteditable]')) return;
      const ahora = performance.now();
      if (ahora - ultimaTecla > 80) tecleado = '';
      ultimaTecla = ahora;
      if (ev.key === 'Enter') { if (tecleado.length >= 4) { ev.preventDefault(); recibir(tecleado, 'nfc'); } tecleado = ''; }
      else if (ev.key.length === 1) tecleado += ev.key;
    }, true);

    return {
      iniciar() { if (abierto) return; abierto = true; if (apagada) mostrar('parada', 'Cámara apagada', 'Encender cámara'); else encender(); encenderNfc(); },
      detener({ dejarNfc = false } = {}) { abierto = false; soltar(); if (!dejarNfc) apagarNfc(); },
      escribir(texto) { ultimo = ''; return recibir(texto, 'manual'); }
    };
  }

  window.jrEscaner = { crear, sonar, vibrar, conTiempo, fallaDeRed, codigoDe, codigoDeMedallon };
})();
