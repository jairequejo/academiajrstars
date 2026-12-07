// Foto carné opcional: autorización previa en Paso 1 y vista de cámara en pantalla completa sin scroll.
(() => {
  const panel = document.getElementById('inscripcion-foto');
  if (!panel) return;

  const byId = (id) => document.getElementById(id);
  const dialog = byId('inscripcion-dialog');
  const fotoSheet = byId('foto-sheet');
  const openSheetBtn = byId('foto-open-sheet');
  const closeSheetBtn = byId('foto-sheet-close');
  const quickRemoveBtn = byId('foto-quick-remove');
  const miniPreview = byId('foto-mini-preview');
  const miniPlaceholder = byId('foto-mini-placeholder');
  const launcherHint = byId('foto-launcher-hint');
  const consent = byId('foto-consent');
  const consentBox = byId('foto-consent-box');
  const badge = byId('foto-badge');
  const stage = byId('foto-stage');
  const stageHint = byId('foto-stage-hint');
  const idlePlaceholder = byId('foto-idle-placeholder');
  const editBar = byId('foto-edit-bar');
  const canvas = byId('foto-canvas');
  const context = canvas.getContext('2d');
  const video = byId('foto-video');
  const status = byId('foto-status');
  const input = byId('foto-archivo');
  const captureInput = byId('foto-captura-nativa');
  const idleControls = byId('foto-idle-controls');
  const liveControls = byId('foto-live-controls');
  const reviewActions = byId('foto-review-actions');
  const zoomOut = byId('foto-zoom-out');
  const zoomIn = byId('foto-zoom-in');
  const resetCropBtn = byId('foto-reset-crop');
  const editToggle = byId('foto-edit-toggle');
  const camera = byId('foto-camera');
  const shutter = byId('foto-shutter');
  const flipBtn = byId('foto-flip');
  const use = byId('foto-use');
  const retake = byId('foto-retake');
  const retry = byId('foto-retry');
  const download = byId('foto-download');
  const successStatus = byId('inscripcion-success-photo');

  let source = null;
  let stream = null;
  let selected = '';
  let version = 0;
  let lastStudentId = null;
  let consentAt = null;
  let loading = false;
  let cameraPending = false;
  let writing = false;
  let facingMode = 'environment';
  let statusOverride = '';

  // Estado del recorte táctil: activo al pulsar "Ajustar" en revisión.
  let zoomVal = 1;
  let panX = 0;
  let panY = 0;
  let editing = false;

  const pointers = new Map();
  let singleStart = null;
  let pinchStart = null;

  const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

  function setFullscreenLock(active) {
    const lock = Boolean(active);
    dialog?.classList.toggle('is-foto-fullscreen', lock);
    document.documentElement.classList.toggle('is-foto-fullscreen-lock', lock);
  }

  function say(message) {
    status.textContent = message;
    if (fotoSheet && !fotoSheet.hidden) {
      statusOverride = message;
      if (stageHint) stageHint.textContent = message;
    }
  }

  function setBadge(text, state = '') {
    if (!badge) return;
    badge.textContent = text;
    badge.className = `inscripcion-photo-badge${state ? ` is-${state}` : ''}`;
  }

  function syncConsentUi() {
    const allowed = Boolean(consent?.checked);
    if (openSheetBtn) {
      openSheetBtn.disabled = !allowed;
      openSheetBtn.textContent = selected ? 'Cambiar foto' : 'Tomar foto';
    }
    if (launcherHint) {
      if (!allowed) {
        launcherHint.textContent = 'Marca la autorización del apoderado para activar la cámara.';
      } else if (selected) {
        launcherHint.textContent = 'Foto carné confirmada. Se guardará al inscribir.';
      } else {
        launcherHint.textContent = 'Listo. Toca «Tomar foto» para abrir la cámara en pantalla completa.';
      }
    }
  }

  function requireConsent() {
    if (consent.checked) return true;
    consentBox?.classList.remove('is-attention');
    void consentBox?.offsetWidth;
    consentBox?.classList.add('is-attention');
    window.clearTimeout(consentBox?._attTimer);
    if (consentBox) {
      consentBox._attTimer = window.setTimeout(() => consentBox.classList.remove('is-attention'), 1800);
    }
    syncConsentUi();
    say('Primero marca la autorización del apoderado para activar la cámara.');
    consent.focus();
    return false;
  }

  function setEditing(active) {
    editing = Boolean(active && source && !stream);
    pointers.clear();
    singleStart = null;
    pinchStart = null;
    stage.classList.toggle('is-editing', editing);
    if (editBar) editBar.hidden = !editing;
    if (editToggle) {
      editToggle.classList.toggle('is-active', editing);
      editToggle.setAttribute('aria-pressed', String(editing));
      editToggle.textContent = editing ? 'Listo' : 'Ajustar';
    }
    statusOverride = '';
    controls();
  }

  function resetCropState() {
    zoomVal = 1;
    panX = 0;
    panY = 0;
  }

  function stopCamera() {
    version++;
    loading = false;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    video.hidden = true;
    video.classList.remove('is-mirrored');
    if (shutter) shutter.disabled = false;
    cameraPending = false;
    if (camera) camera.disabled = false;
  }

  function draw() {
    if (!source) return;
    const width = source.naturalWidth || source.width;
    const height = source.naturalHeight || source.height;
    const scale = Math.max(canvas.width / width, canvas.height / height) * zoomVal;
    const cropWidth = width * scale;
    const cropHeight = height * scale;
    const left = (-(cropWidth - canvas.width) * (panX + 100)) / 200;
    const top = (-(cropHeight - canvas.height) * (panY + 100)) / 200;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, left, top, cropWidth, cropHeight);
  }

  function syncLauncher() {
    if (selected) {
      if (miniPreview) {
        miniPreview.src = selected;
        miniPreview.hidden = false;
      }
      if (miniPlaceholder) miniPlaceholder.hidden = true;
      if (quickRemoveBtn) quickRemoveBtn.hidden = false;
    } else {
      if (miniPreview) {
        miniPreview.removeAttribute('src');
        miniPreview.hidden = true;
      }
      if (miniPlaceholder) miniPlaceholder.hidden = false;
      if (quickRemoveBtn) quickRemoveBtn.hidden = true;
    }
    syncConsentUi();
  }

  function openSheet() {
    if (!requireConsent() || !fotoSheet) return;
    statusOverride = '';
    fotoSheet.hidden = false;
    setFullscreenLock(true);
    if (source && !stream) draw();
    controls();
    setTimeout(() => {
      const target = stream ? shutter : (source ? use : camera);
      target?.focus({ preventScroll: true });
    }, 30);
  }

  function closeSheet({ keepConfirmed = true } = {}) {
    setEditing(false);
    stopCamera();
    statusOverride = '';
    if (fotoSheet) fotoSheet.hidden = true;
    setFullscreenLock(false);
    if (!keepConfirmed || !selected) {
      source = null;
      context.clearRect(0, 0, canvas.width, canvas.height);
      if (!keepConfirmed) selected = '';
      invalidate();
    } else {
      controls();
      syncLauncher();
    }
    openSheetBtn?.focus({ preventScroll: true });
  }

  function invalidate() {
    selected = '';
    if (use) use.textContent = 'Confirmar foto ✓';
    stage.classList.remove('is-approved');
    panel.classList.remove('is-approved');
    if (stream) {
      setBadge('Cámara activa', 'live');
    } else if (source) {
      setBadge('Por confirmar', 'pending');
    } else {
      setBadge('Opcional');
    }
    syncLauncher();
  }

  function controls() {
    const hasStream = !!stream;
    const hasSource = !!source && !hasStream;
    const mode = hasStream ? 'live' : (hasSource ? (editing ? 'adjust' : 'review') : 'idle');

    if (fotoSheet) fotoSheet.dataset.fotoMode = mode;
    stage.hidden = false;
    if (idlePlaceholder) idlePlaceholder.hidden = hasStream || hasSource;
    canvas.hidden = !hasSource;
    video.hidden = !hasStream;

    if (idleControls) idleControls.hidden = hasStream || hasSource;
    if (liveControls) liveControls.hidden = !hasStream;
    if (reviewActions) reviewActions.hidden = !hasSource;
    if (flipBtn) flipBtn.hidden = hasSource;
    if (retake) retake.hidden = !hasSource;
    if (use) use.hidden = !hasSource;
    if (editToggle) editToggle.hidden = !hasSource;
    if (editBar) editBar.hidden = !(hasSource && editing);

    if (stageHint) {
      if (statusOverride) {
        stageHint.textContent = statusOverride;
      } else if (mode === 'live') {
        stageHint.textContent = 'Encuadra el rostro en el óvalo';
      } else if (mode === 'adjust') {
        stageHint.textContent = 'Arrastra o pellizca para encuadrar';
      } else if (mode === 'review') {
        stageHint.textContent = '¿Quedó bien? Confirma o ajusta';
      } else {
        stageHint.textContent = facingMode === 'user'
          ? 'Cámara frontal · Pulsa Activar cámara'
          : 'Pulsa Activar cámara';
      }
      stageHint.hidden = false;
    }
  }

  async function openLiveCamera() {
    if (!requireConsent() || cameraPending) return;
    setEditing(false);
    stopCamera();
    statusOverride = '';
    const token = version;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      captureInput.click();
      return;
    }
    cameraPending = true;
    camera.disabled = true;
    say('Permite el acceso a la cámara…');
    try {
      const acquired = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 1706 },
        },
      });
      if (token !== version || !consent.checked || !dialog?.open) {
        acquired.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = acquired;
      video.srcObject = acquired;
      video.hidden = false;
      video.classList.toggle('is-mirrored', facingMode === 'user');
      await video.play();
      if (token !== version) return;
      if (shutter) shutter.disabled = false;
      statusOverride = '';
      invalidate();
      controls();
      status.textContent = 'Cámara activa. Encuadra el rostro en el óvalo y pulsa el botón para tomar la foto.';
    } catch (error) {
      if (token !== version) return;
      stopCamera();
      controls();
      byId('foto-native').hidden = false;
      say(
        error.name === 'NotAllowedError'
          ? 'Permiso bloqueado. Habilita la cámara o usa Galería.'
          : 'No se pudo abrir la cámara aquí. Usa Galería o Cámara móvil.',
      );
    } finally {
      if (token === version) {
        cameraPending = false;
        camera.disabled = false;
      }
    }
  }

  async function loadImage(file) {
    if (!file || !requireConsent()) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 15 * 1024 * 1024) {
      say('Elige una imagen JPG, PNG o WebP de hasta 15 MB.');
      return;
    }
    setEditing(false);
    stopCamera();
    statusOverride = '';
    const token = version;
    const objectUrl = URL.createObjectURL(file);
    loading = true;
    say('Preparando imagen…');
    try {
      const image = new Image();
      image.src = objectUrl;
      await image.decode();
      if (token !== version || !consent.checked) return;
      if (image.naturalWidth < 120 || image.naturalHeight < 160) throw new Error('small');
      source = image;
      resetCropState();
      statusOverride = '';
      invalidate();
      draw();
      controls();
      status.textContent = 'Foto lista para revisar. Pulsa Ajustar o Confirmar foto.';
    } catch {
      if (token === version) {
        say('No pudimos abrir esa imagen. Prueba otra en JPG o PNG.');
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
      if (token === version) loading = false;
    }
  }

  camera.addEventListener('click', openLiveCamera);

  flipBtn?.addEventListener('click', () => {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    if (stream) {
      openLiveCamera();
    } else {
      statusOverride = '';
      controls();
      status.textContent = facingMode === 'user' ? 'Cámara frontal seleccionada.' : 'Cámara trasera seleccionada.';
    }
  });

  retake?.addEventListener('click', () => {
    statusOverride = '';
    openLiveCamera();
  });

  byId('foto-native').addEventListener('click', () => {
    if (requireConsent()) captureInput.click();
  });

  byId('foto-choose').addEventListener('click', () => {
    if (requireConsent()) input.click();
  });

  [input, captureInput].forEach((field) =>
    field.addEventListener('change', async () => {
      await loadImage(field.files?.[0]);
      field.value = '';
    }),
  );

  shutter.addEventListener('click', () => {
    if (!video.videoWidth || !video.videoHeight) {
      say('Espera un segundo a que la cámara enfoque…');
      return;
    }
    const shot = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    shot.width = Math.round(video.videoWidth * scale);
    shot.height = Math.round(video.videoHeight * scale);
    const shotCtx = shot.getContext('2d');
    if (facingMode === 'user') {
      shotCtx.translate(shot.width, 0);
      shotCtx.scale(-1, 1);
    }
    shotCtx.drawImage(video, 0, 0, shot.width, shot.height);
    stopCamera();
    source = shot;
    resetCropState();
    statusOverride = '';
    setEditing(false);
    invalidate();
    draw();
    controls();
    status.textContent = 'Foto capturada. Pulsa Ajustar o Confirmar foto.';
  });

  editToggle?.addEventListener('click', () => {
    if (!source || stream) return;
    if (selected) {
      invalidate();
    }
    setEditing(!editing);
    status.textContent = editing
      ? 'Modo ajuste activado: mueve con 1 dedo o pellizca con 2.'
      : 'Encuadre listo. Pulsa Confirmar foto.';
  });

  const stepZoom = (delta) => {
    if (!source || !editing) return;
    zoomVal = clamp(Number((zoomVal + delta).toFixed(2)), 1, 3);
    invalidate();
    draw();
    controls();
  };

  zoomOut?.addEventListener('click', () => stepZoom(-0.2));
  zoomIn?.addEventListener('click', () => stepZoom(0.2));
  resetCropBtn?.addEventListener('click', () => {
    if (!source || !editing) return;
    resetCropState();
    invalidate();
    draw();
    controls();
    status.textContent = 'Foto centrada en el marco carné.';
  });

  // Gestos multi-touch (1 dedo arrastra, 2 dedos pellizcan para hacer zoom) activos SOLO en modo Ajustar
  const getDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  canvas.addEventListener('pointerdown', (event) => {
    if (!editing || !source || stream) return;
    event.preventDefault();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture?.(event.pointerId);

    if (pointers.size === 1) {
      singleStart = {
        x: event.clientX,
        y: event.clientY,
        panX,
        panY,
      };
      pinchStart = null;
    } else if (pointers.size === 2) {
      const [p1, p2] = [...pointers.values()];
      pinchStart = {
        dist: Math.max(10, getDistance(p1, p2)),
        zoom: zoomVal,
      };
      singleStart = null;
    }
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!editing || !source || stream || !pointers.has(event.pointerId)) return;
    event.preventDefault();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size >= 2 && pinchStart) {
      const [p1, p2] = [...pointers.values()];
      const dist = getDistance(p1, p2);
      zoomVal = clamp(Number((pinchStart.zoom * (dist / pinchStart.dist)).toFixed(2)), 1, 3);
      invalidate();
      draw();
      return;
    }

    if (pointers.size === 1 && singleStart) {
      const rect = canvas.getBoundingClientRect();
      const factor = 180 / Math.max(160, rect.width || 280);
      const dx = event.clientX - singleStart.x;
      const dy = event.clientY - singleStart.y;
      panX = clamp(Math.round(singleStart.panX - dx * factor), -100, 100);
      panY = clamp(Math.round(singleStart.panY - dy * factor), -100, 100);
      invalidate();
      draw();
    }
  });

  const endPointer = (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    if (pointers.size === 1 && editing) {
      const [rem] = [...pointers.values()];
      singleStart = { x: rem.x, y: rem.y, panX, panY };
      pinchStart = null;
    } else {
      singleStart = null;
      pinchStart = null;
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener(
    'wheel',
    (event) => {
      if (!editing || !source || stream) return;
      event.preventDefault();
      stepZoom(event.deltaY < 0 ? 0.15 : -0.15);
    },
    { passive: false },
  );

  use.addEventListener('click', () => {
    if (!source || !requireConsent()) return;
    setEditing(false);
    draw();
    selected = canvas.toDataURL('image/jpeg', 0.82);
    if (selected.length > 250000) selected = canvas.toDataURL('image/jpeg', 0.6);
    if (selected.length > 250000) {
      selected = '';
      say('La foto pesa demasiado. Prueba acercar un poco más.');
      return;
    }
    consentAt = new Date().toISOString();
    stage.classList.add('is-approved');
    panel.classList.add('is-approved');
    setBadge('Foto lista ✓', 'ok');
    syncLauncher();
    if (fotoSheet) fotoSheet.hidden = true;
    setFullscreenLock(false);
    openSheetBtn?.focus({ preventScroll: true });
    status.textContent = 'Foto carné confirmada. Se guardará al inscribir.';
  });

  function clearImage() {
    setEditing(false);
    stopCamera();
    source = null;
    selected = '';
    consentAt = null;
    loading = false;
    statusOverride = '';
    resetCropState();
    context.clearRect(0, 0, canvas.width, canvas.height);
    invalidate();
    controls();
    status.textContent = 'Puedes registrar al alumno sin foto.';
  }

  openSheetBtn?.addEventListener('click', openSheet);
  closeSheetBtn?.addEventListener('click', () => closeSheet({ keepConfirmed: true }));
  quickRemoveBtn?.addEventListener('click', clearImage);

  consent.addEventListener('change', () => {
    consentBox?.classList.remove('is-attention');
    if (consent.checked) {
      syncConsentUi();
      status.textContent = 'Autorización marcada. Ya puedes abrir la cámara con marco.';
    } else {
      clearImage();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      setEditing(false);
      stopCamera();
      controls();
    }
  });
  window.addEventListener('pagehide', () => {
    stopCamera();
    setFullscreenLock(false);
  });
  dialog?.addEventListener('close', () => {
    setEditing(false);
    stopCamera();
    if (fotoSheet) fotoSheet.hidden = true;
    setFullscreenLock(false);
    controls();
  });

  async function save(studentId) {
    setEditing(false);
    stopCamera();
    if (!selected) return { status: 'none', message: 'Inscripción guardada sin foto.' };
    lastStudentId = studentId;
    if (!studentId) {
      return {
        status: 'pending',
        message: 'Alumno registrado. No se pudo asociar la foto: descárgala antes de salir.',
      };
    }
    try {
      const { error } = await window.supabaseClient.rpc('admin_guardar_foto_alumno', {
        p_student_id: studentId,
        p_foto: selected,
        p_consent_at: consentAt,
      });
      if (error) throw error;
      if (window._alumnosFotosMap instanceof Map) {
        window._alumnosFotosMap.set(studentId, selected);
      }
      return { status: 'saved', message: 'Foto carné guardada en la ficha del alumno.' };
    } catch {
      return {
        status: 'pending',
        message:
          'El alumno ya está registrado, pero la foto no se guardó en la nube. Reintenta o descárgala antes de salir (no vuelvas a inscribirlo).',
      };
    }
  }

  function showResult(result) {
    successStatus.textContent = result.message;
    successStatus.hidden = false;
    retry.hidden = result.status !== 'pending';
    download.hidden = !selected;
  }

  retry.addEventListener('click', async () => {
    if (writing) return;
    writing = true;
    retry.disabled = true;
    successStatus.textContent = 'Guardando la foto…';
    try {
      showResult(await save(lastStudentId));
    } finally {
      writing = false;
      retry.disabled = false;
    }
  });

  download.addEventListener('click', () => {
    if (!selected) return;
    const link = document.createElement('a');
    const bytes = Uint8Array.from(atob(selected.split(',')[1]), (char) => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    link.href = url;
    link.download = 'foto-carnet-jr-stars.jpg';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });

  // Sincronización inicial
  syncLauncher();

  window.inscripcionFoto = {
    save,
    showResult,
    openSheet,
    closeSheet,
    isSheetOpen: () => Boolean(fotoSheet && !fotoSheet.hidden),
    getPhotoDataUrl: () => selected,
    hasPhoto: () => !!source || !!selected || cameraPending || loading,
    validate() {
      if ((source && !selected) || loading || cameraPending) {
        openSheet();
        say('Confirma la foto o toca X para volver.');
        return false;
      }
      return true;
    },
    stop() {
      setEditing(false);
      stopCamera();
      setFullscreenLock(false);
      controls();
    },
    reset() {
      clearImage();
      consent.checked = false;
      consentBox?.classList.remove('is-attention');
      byId('foto-native').hidden = true;
      if (fotoSheet) fotoSheet.hidden = true;
      setFullscreenLock(false);
      lastStudentId = null;
      successStatus.hidden = true;
      retry.hidden = true;
      download.hidden = true;
      syncLauncher();
    },
  };
})();
