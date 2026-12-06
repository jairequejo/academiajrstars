// Foto carné opcional: encuadre local y acceso de administrador al guardar.
(() => {
  const panel = document.getElementById('inscripcion-foto');
  if (!panel) return;
  const byId = (id) => document.getElementById(id);
  const consent = byId('foto-consent');
  const tools = byId('foto-tools');
  const stage = byId('foto-stage');
  const canvas = byId('foto-canvas');
  const context = canvas.getContext('2d');
  const video = byId('foto-video');
  const status = byId('foto-status');
  const input = byId('foto-archivo');
  const captureInput = byId('foto-captura-nativa');
  const adjust = byId('foto-adjust');
  const zoom = byId('foto-zoom'),
    offsetX = byId('foto-x'),
    offsetY = byId('foto-y');
  const camera = byId('foto-camera'),
    shutter = byId('foto-shutter');
  const use = byId('foto-use'),
    remove = byId('foto-remove');
  const retry = byId('foto-retry'),
    download = byId('foto-download');
  const successStatus = byId('inscripcion-success-photo');
  let source = null,
    stream = null,
    selected = '',
    version = 0,
    lastStudentId = null;
  let consentAt = null;
  let loading = false,
    cameraPending = false,
    writing = false;
  const say = (message) => {
    status.textContent = message;
  };
  function stopCamera() {
    version++;
    loading = false;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    video.hidden = true;
    shutter.hidden = true;
    cameraPending = false;
    camera.disabled = false;
  }
  function draw() {
    if (!source) return;
    const width = source.naturalWidth || source.width;
    const height = source.naturalHeight || source.height;
    const scale = Math.max(canvas.width / width, canvas.height / height) * Number(zoom.value);
    const cropWidth = width * scale,
      cropHeight = height * scale;
    const left = (-(cropWidth - canvas.width) * (Number(offsetX.value) + 100)) / 200;
    const top = (-(cropHeight - canvas.height) * (Number(offsetY.value) + 100)) / 200;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, left, top, cropWidth, cropHeight);
  }
  function invalidate() {
    selected = '';
    use.textContent = 'Usar esta foto';
    stage.classList.remove('is-approved');
    byId('foto-summary').textContent = 'Foto carné (opcional)';
  }
  function controls() {
    stage.hidden = !source && !stream;
    adjust.hidden = !source || !!stream;
    use.hidden = !source || !!stream;
    remove.hidden = !source;
  }
  async function loadImage(file) {
    if (!file || !consent.checked) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 15 * 1024 * 1024) {
      say('Elige una imagen JPG, PNG o WebP de hasta 15 MB.');
      return;
    }
    stopCamera();
    const token = version;
    const objectUrl = URL.createObjectURL(file);
    loading = true;
    say('Preparando la imagen…');
    try {
      const image = new Image();
      image.src = objectUrl;
      await image.decode();
      if (token !== version || !consent.checked) return;
      if (image.naturalWidth < 120 || image.naturalHeight < 160) throw new Error('small');
      source = image;
      zoom.value = '1';
      offsetX.value = '0';
      offsetY.value = '0';
      invalidate();
      draw();
      controls();
      say('Encaja la cabeza y los hombros en la guía. Luego pulsa «Usar esta foto».');
    } catch {
      if (token === version)
        say('No pudimos abrir esta imagen. Prueba otra foto más grande en JPG o PNG.');
    } finally {
      URL.revokeObjectURL(objectUrl);
      if (token === version) loading = false;
    }
  }
  camera.addEventListener('click', async () => {
    if (!consent.checked || cameraPending) return;
    stopCamera();
    const token = version;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      captureInput.click();
      return;
    }
    cameraPending = true;
    camera.disabled = true;
    say('Permite el acceso a la cámara para tomar la foto.');
    try {
      const acquired = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 1706 },
        },
      });
      if (
        token !== version ||
        !consent.checked ||
        !panel.open ||
        !byId('inscripcion-dialog').open
      ) {
        acquired.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = acquired;
      video.srcObject = acquired;
      video.hidden = false;
      await video.play();
      if (token !== version) return;
      shutter.hidden = false;
      shutter.disabled = false;
      controls();
      say('Coloca el rostro dentro del óvalo y los hombros entre las guías.');
    } catch (error) {
      if (token !== version) return;
      stopCamera();
      controls();
      byId('foto-native').hidden = false;
      say(
        error.name === 'NotAllowedError'
          ? 'La cámara está bloqueada. Puedes permitirla en tu navegador o elegir una foto.'
          : 'No se pudo abrir la cámara. Puedes elegir una foto o intentar con la cámara del celular.',
      );
    } finally {
      if (token === version) {
        cameraPending = false;
        camera.disabled = false;
      }
    }
  });
  byId('foto-native').addEventListener('click', () => {
    if (consent.checked) captureInput.click();
  });
  byId('foto-choose').addEventListener('click', () => {
    if (consent.checked) input.click();
  });
  [input, captureInput].forEach((field) =>
    field.addEventListener('change', async () => {
      await loadImage(field.files?.[0]);
      field.value = '';
    }),
  );
  shutter.addEventListener('click', () => {
    if (!video.videoWidth || !video.videoHeight) {
      say('Espera a que la cámara esté lista.');
      return;
    }
    const shot = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    shot.width = Math.round(video.videoWidth * scale);
    shot.height = Math.round(video.videoHeight * scale);
    shot.getContext('2d').drawImage(video, 0, 0, shot.width, shot.height);
    stopCamera();
    source = shot;
    zoom.value = '1';
    offsetX.value = '0';
    offsetY.value = '0';
    invalidate();
    draw();
    controls();
    say('Revisa el encuadre y pulsa «Usar esta foto». Puedes volver a tomarla.');
  });
  [zoom, offsetX, offsetY].forEach((slider) =>
    slider.addEventListener('input', () => {
      invalidate();
      draw();
      say('Encuadre ajustado. Pulsa «Usar esta foto» para confirmarlo.');
    }),
  );
  use.addEventListener('click', () => {
    if (!source || !consent.checked) return;
    draw();
    selected = canvas.toDataURL('image/jpeg', 0.82);
    if (selected.length > 250000) selected = canvas.toDataURL('image/jpeg', 0.6);
    if (selected.length > 250000) {
      selected = '';
      say('La foto pesa demasiado. Elige otra con un fondo más sencillo.');
      return;
    }
    consentAt = new Date().toISOString();
    stage.classList.add('is-approved');
    use.textContent = 'Foto lista ✓';
    byId('foto-summary').textContent = 'Foto carné · lista para guardar';
    say('Foto lista. Se guardará con la ficha al finalizar la inscripción.');
  });
  function clearImage() {
    stopCamera();
    source = null;
    selected = '';
    consentAt = null;
    loading = false;
    context.clearRect(0, 0, canvas.width, canvas.height);
    invalidate();
    controls();
    say('Puedes registrar al alumno sin foto.');
  }
  remove.addEventListener('click', clearImage);
  consent.addEventListener('change', () => {
    tools.hidden = !consent.checked;
    if (!consent.checked) clearImage();
  });
  panel.addEventListener('toggle', () => {
    if (!panel.open) {
      stopCamera();
      controls();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopCamera();
      controls();
    }
  });
  window.addEventListener('pagehide', stopCamera);
  byId('inscripcion-dialog').addEventListener('close', () => {
    stopCamera();
    controls();
  });
  async function save(studentId) {
    stopCamera();
    if (!selected) return { status: 'none', message: 'Inscripción guardada sin foto.' };
    lastStudentId = studentId;
    if (!studentId)
      return {
        status: 'pending',
        message: 'Alumno registrado. No se pudo asociar la foto: descárgala antes de salir.',
      };
    try {
      const { error } = await window.supabaseClient.rpc('admin_guardar_foto_alumno', {
        p_student_id: studentId,
        p_foto: selected,
        p_consent_at: consentAt,
      });
      if (error) throw error;
      return { status: 'saved', message: 'Foto guardada en la ficha del alumno.' };
    } catch {
      return {
        status: 'pending',
        message:
          'El alumno ya está registrado, pero la foto no se guardó. Reintenta o descárgala antes de salir. No vuelvas a inscribirlo.',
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
  window.inscripcionFoto = {
    save,
    showResult,
    hasPhoto: () => !!source || !!selected || cameraPending || loading,
    validate() {
      if ((source && !selected) || loading || cameraPending) {
        panel.open = true;
        say('Confirma con «Usar esta foto» o pulsa «Quitar foto» para continuar sin ella.');
        status.focus();
        return false;
      }
      return true;
    },
    stop() {
      stopCamera();
      controls();
    },
    reset() {
      clearImage();
      consent.checked = false;
      tools.hidden = true;
      panel.open = false;
      byId('foto-native').hidden = true;
      lastStudentId = null;
      successStatus.hidden = true;
      retry.hidden = true;
      download.hidden = true;
    },
  };
})();
