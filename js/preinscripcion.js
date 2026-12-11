// Formulario público de pre-inscripción con foto DNI comprimida y envío seguro a Supabase.
(() => {
  const form = document.getElementById('pre-form');
  if (!form) return;

  const FALLBACK_SEDES = [
    { nombre: 'La Molina', alias: 'El Bosque' },
    { nombre: 'Las Torrecitas', alias: 'Yecilu' }
  ];

  const FALLBACK_GROUPS = [
    { id: '', sede_nombre: 'La Molina', code: 'A', day_pattern: 'LXS', turno: 'tarde', label: 'Lunes y miércoles · 3 a 4 p. m.', saturday_note: 'Sábado: 8 a. m. a 12 p. m. · Partidos de práctica.' },
    { id: '', sede_nombre: 'La Molina', code: 'B', day_pattern: 'LXS', turno: 'tarde', label: 'Lunes y miércoles · 4 a 5 p. m.', saturday_note: 'Sábado: 8 a. m. a 12 p. m. · Partidos de práctica.' },
    { id: '', sede_nombre: 'La Molina', code: 'C', day_pattern: 'LXS', turno: 'tarde', label: 'Lunes y miércoles · 5 a 6 p. m.', saturday_note: 'Sábado: 8 a. m. a 12 p. m. · Partidos de práctica.' },
    { id: '', sede_nombre: 'La Molina', code: 'M1', day_pattern: 'MJS', turno: 'mañana', label: 'Martes y jueves · 8 a 9 a. m.', saturday_note: 'Sábado: 8 a. m. a 12 p. m. · Partidos de práctica.' },
    { id: '', sede_nombre: 'La Molina', code: 'M2', day_pattern: 'MJS', turno: 'mañana', label: 'Martes y jueves · 9 a 10 a. m.', saturday_note: 'Sábado: 8 a. m. a 12 p. m. · Partidos de práctica.' },
    { id: '', sede_nombre: 'La Molina', code: 'T1', day_pattern: 'MJS', turno: 'tarde', label: 'Martes y jueves · 3 a 4 p. m.', saturday_note: 'Sábado: 8 a. m. a 12 p. m. · Partidos de práctica.' },
    { id: '', sede_nombre: 'La Molina', code: 'T2', day_pattern: 'MJS', turno: 'tarde', label: 'Martes y jueves · 4 a 5 p. m.', saturday_note: 'Sábado: 8 a. m. a 12 p. m. · Partidos de práctica.' },
    { id: '', sede_nombre: 'La Molina', code: 'T3', day_pattern: 'MJS', turno: 'tarde', label: 'Martes y jueves · 5 a 6 p. m.', saturday_note: 'Sábado: 8 a. m. a 12 p. m. · Partidos de práctica.' },
    { id: '', sede_nombre: 'Las Torrecitas', code: 'Y1', day_pattern: 'LMV', turno: 'tarde', label: 'Lunes, miércoles y viernes · 5 a 6 p. m.', saturday_note: null },
    { id: '', sede_nombre: 'Las Torrecitas', code: 'Y2', day_pattern: 'LMV', turno: 'tarde', label: 'Lunes, miércoles y viernes · 6 a 7 p. m.', saturday_note: null }
  ];

  const UNI_RULES = {
    completo: { usesName: true, usesNumber: true, requiresSize: true },
    polo: { usesName: true, usesNumber: true, requiresSize: true },
    short: { usesName: false, usesNumber: true, requiresSize: true },
    medias: { usesName: false, usesNumber: false, requiresSize: false }
  };

  let sedes = [...FALLBACK_SEDES];
  let groups = [...FALLBACK_GROUPS];
  let promotions = [];
  let dniPhotoDataUrl = '';
  let voucherPhotoDataUrl = '';
  let saving = false;

  const el = (id) => document.getElementById(id);

  function setError(msg = '') {
    const box = el('pre-error');
    if (!box) return;
    box.textContent = msg;
    box.hidden = !msg;
    if (msg) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[c]));
  }

  function populateDobSelectors() {
    const daySel = el('pre-nac-dia');
    const yearSel = el('pre-nac-anio');
    if (daySel && daySel.options.length <= 1) {
      for (let d = 1; d <= 31; d++) {
        const v = String(d).padStart(2, '0');
        daySel.add(new Option(String(d), v));
      }
    }
    if (yearSel && yearSel.options.length <= 1) {
      const currentYear = new Date().getFullYear();
      const maxYear = Math.min(currentYear - 3, 2023);
      for (let y = maxYear; y >= 2009; y--) {
        yearSel.add(new Option(String(y), String(y)));
      }
    }
  }

  function getBirthIso() {
    const d = el('pre-nac-dia')?.value;
    const m = el('pre-nac-mes')?.value;
    const y = el('pre-nac-anio')?.value;
    if (!d || !m || !y) return '';
    return `${y}-${m}-${d}`;
  }

  function updateBirthInfo() {
    const badge = el('pre-edad-badge');
    const iso = getBirthIso();
    if (!badge) return;
    if (!iso) {
      badge.textContent = 'Selecciona día, mes y año para ubicar su categoría.';
      badge.classList.remove('is-ready');
      return;
    }
    const [year, month, day] = iso.split('-').map(Number);
    const now = new Date();
    let age = now.getFullYear() - year;
    if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) age--;
    badge.textContent = `Edad: ${age} ${age === 1 ? 'año' : 'años'} · Categoría ${year}`;
    badge.classList.add('is-ready');
  }

  async function compressImageToJpegDataUrl(file, maxSide = 1280, maxChars = 320000) {
    if (!file) throw new Error('No se seleccionó ninguna imagen.');
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('No pudimos leer la imagen.'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('El archivo no es una imagen válida.'));
      i.src = dataUrl;
    });

    let scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    let quality = 0.82;

    for (let attempt = 0; attempt < 7; attempt++) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(120, Math.round((img.width || 800) * scale));
      canvas.height = Math.max(120, Math.round((img.height || 600) * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const output = canvas.toDataURL('image/jpeg', quality);
      if (output.length <= maxChars) return output;
      if (quality > 0.52) quality -= 0.12;
      else scale *= 0.8;
    }
    throw new Error('La imagen pesa demasiado. Toma la foto un poco más cerca o con menor resolución.');
  }

  async function handleImagePick(file, target) {
    if (!file) return;
    setError('');
    try {
      const compressed = await compressImageToJpegDataUrl(file);
      const kb = Math.round((compressed.length * 3) / 4 / 1024);
      if (target === 'dni') {
        dniPhotoDataUrl = compressed;
        el('pre-dni-preview').src = compressed;
        el('pre-dni-meta').textContent = `Foto DNI lista (${kb} KB · protegida)`;
        el('pre-dni-preview-wrap').hidden = false;
      } else {
        voucherPhotoDataUrl = compressed;
        el('pre-voucher-preview').src = compressed;
        el('pre-voucher-meta').textContent = `Comprobante listo (${kb} KB)`;
        el('pre-voucher-preview-wrap').hidden = false;
      }
    } catch (err) {
      setError(err?.message || 'No pudimos procesar la imagen seleccionada.');
    }
  }

  function renderSedes() {
    const grid = el('pre-sede-grid');
    if (!grid) return;
    const current = el('pre-sede').value || sedes[0]?.nombre || 'La Molina';
    el('pre-sede').value = current;

    grid.innerHTML = sedes.map(s => {
      const selected = s.nombre === current;
      const title = s.alias ? `${s.nombre} (${s.alias})` : s.nombre;
      return `
        <button type="button" class="pre-choice ${selected ? 'is-selected' : ''}" data-pre-sede="${escapeHtml(s.nombre)}" aria-checked="${selected}">
          <strong>${escapeHtml(title)}</strong>
          <span>Sede activa en Cajamarca</span>
        </button>`;
    }).join('');
    renderGroups();
  }

  function renderGroups() {
    const grid = el('pre-grupos-grid');
    const noteEl = el('pre-grupo-nota');
    if (!grid) return;
    const sede = el('pre-sede').value;
    const available = groups.filter(g => g.sede_nombre === sede);
    const currentCode = el('pre-grupo').value;

    const cards = [
      `<button type="button" class="pre-choice ${!currentCode ? 'is-selected' : ''}" data-pre-grupo="" data-pre-grupo-id="" data-pre-horario="" data-pre-turno="" aria-checked="${!currentCode}">
        <strong>Por definir en cancha</strong>
        <span>Lo coordinamos según evaluación</span>
      </button>`,
      ...available.map(g => {
        const selected = g.code === currentCode;
        return `
          <button type="button" class="pre-choice ${selected ? 'is-selected' : ''}"
            data-pre-grupo="${escapeHtml(g.code)}"
            data-pre-grupo-id="${escapeHtml(g.id || '')}"
            data-pre-horario="${escapeHtml(g.day_pattern || '')}"
            data-pre-turno="${escapeHtml(g.turno || '')}"
            aria-checked="${selected}">
            <strong>Grupo ${escapeHtml(g.code)}</strong>
            <span>${escapeHtml(g.label || '')}</span>
          </button>`;
      })
    ];
    grid.innerHTML = cards.join('');

    const satNote = available.find(g => g.saturday_note)?.saturday_note || '';
    if (noteEl) {
      noteEl.textContent = satNote;
      noteEl.hidden = !satNote;
    }
  }

  function renderPromotions() {
    const wrap = el('pre-promo-wrap');
    const select = el('pre-promocion');
    if (!wrap || !select) return;
    if (!promotions.length) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    select.replaceChildren(new Option('Mensualidad regular (matrícula + mes)', ''));
    promotions.forEach(p => {
      select.add(new Option(`${p.label} — S/ ${Number(p.amount).toFixed(0)}`, p.id));
    });
  }

  function updateUniformSection() {
    const wants = el('pre-uni-quiere').value === 'si';
    const box = el('pre-uniform-box');
    if (box) box.hidden = !wants;

    document.querySelectorAll('[data-pre-uni-quiere]').forEach(btn => {
      const sel = btn.dataset.preUniQuiere === (wants ? 'si' : 'no');
      btn.classList.toggle('is-selected', sel);
      btn.setAttribute('aria-checked', String(sel));
    });

    const type = el('pre-uni-type').value || 'completo';
    const rules = UNI_RULES[type] || UNI_RULES.completo;
    el('pre-uni-nombre').disabled = !rules.usesName;
    el('pre-uni-numero').disabled = !rules.usesNumber;

    const firstName = (el('pre-nombres')?.value || '').trim().split(/\s+/)[0]?.toUpperCase() || '';
    if (wants && rules.usesName && firstName && !el('pre-uni-nombre').value.trim()) {
      el('pre-uni-nombre').value = firstName;
    }
  }

  async function loadCatalogo() {
    if (!window.supabaseClient) return;
    try {
      const { data, error } = await window.supabaseClient.rpc('public_catalogo_inscripcion');
      if (error || !data) return;
      if (Array.isArray(data.sedes) && data.sedes.length) sedes = data.sedes;
      if (Array.isArray(data.groups) && data.groups.length) groups = data.groups;
      if (Array.isArray(data.promotions)) promotions = data.promotions;
      renderSedes();
      renderPromotions();
    } catch {
      /* Fallback local ya renderizado */
    }
  }

  function showSuccess(code, summaryData) {
    form.hidden = true;
    el('pre-success').hidden = false;
    el('pre-success-code').textContent = code || 'PRE-ENVIADO';

    const items = [
      ['Jugador', summaryData.fullName],
      ['DNI / Nacimiento', `${summaryData.dni || 'Sin DNI'} · ${summaryData.birthLabel || 'Sin fecha'}`],
      ['Apoderado', `${summaryData.parentName} (${summaryData.parentPhone})`],
      ['Sede y grupo', summaryData.grupo ? `${summaryData.sedeLabel} · Grupo ${summaryData.grupo}` : summaryData.sedeLabel],
      ['Uniforme', summaryData.uniformLabel],
      ['Verificación DNI', 'Foto adjuntada de forma segura']
    ];
    el('pre-success-summary').innerHTML = items.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('');

    const waText = [
      `Hola, acabo de enviar la pre-inscripción *${code}* en *JR Stars*.`,
      `• *Jugador:* ${summaryData.fullName}`,
      `• *Sede:* ${summaryData.sedeLabel}${summaryData.grupo ? ` (Grupo ${summaryData.grupo})` : ''}`,
      `Quedo atento para confirmar la matrícula.`
    ].join('\n');
    el('pre-success-wa').href = `https://api.whatsapp.com/send?phone=51955515693&text=${encodeURIComponent(waText)}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function submitForm(event) {
    event.preventDefault();
    if (saving) return;
    setError('');

    const firstNames = el('pre-nombres').value.trim();
    const lastNames = el('pre-apellidos').value.trim();
    const dni = el('pre-dni').value.replace(/\D/g, '').trim();
    const birthIso = getBirthIso();
    const parentName = el('pre-apoderado').value.trim();
    const parentPhone = el('pre-telefono').value.trim();
    const phoneDigits = parentPhone.replace(/\D/g, '');
    const consent = el('pre-consent').checked;

    if (!firstNames || !lastNames) return setError('Escribe los nombres y apellidos completos del jugador.');
    if (dni && dni.length !== 8) return setError('El DNI del niño debe tener exactamente 8 dígitos.');
    if (!birthIso) return setError('Selecciona la fecha de nacimiento completa del jugador.');
    if (!dniPhotoDataUrl) return setError('Adjunta la foto frontal del DNI del niño para poder verificar sus datos.');
    if (!parentName) return setError('Escribe el nombre del padre, madre o apoderado.');
    if (phoneDigits.length < 9) return setError('Ingresa un número de WhatsApp válido (mínimo 9 dígitos).');

    const wantsUniform = el('pre-uni-quiere').value === 'si';
    const uniType = el('pre-uni-type').value || 'completo';
    const uniColor = el('pre-uni-color').value || 'salmon_granate';
    const uniSize = el('pre-uni-size').value || '';
    const uniName = el('pre-uni-nombre').value.trim().toUpperCase();
    const uniNumRaw = el('pre-uni-numero').value.trim();
    const uniNum = uniNumRaw === '' ? null : Number(uniNumRaw);
    const rules = UNI_RULES[uniType] || UNI_RULES.completo;

    if (wantsUniform) {
      if (rules.requiresSize && !uniSize) return setError('Selecciona la talla del uniforme antes de enviar.');
      if (rules.usesName && !uniName) return setError('Indica el nombre que irá en el polo.');
      if (rules.usesNumber && (!Number.isInteger(uniNum) || uniNum < 0 || uniNum > 99)) {
        return setError('Escribe un número de dorsal válido entre 0 y 99.');
      }
    }
    if (!consent) return setError('Marca la casilla de autorización del apoderado para enviar la solicitud.');

    const payload = {
      first_names: firstNames,
      last_names: lastNames,
      dni: dni || null,
      fecha_nacimiento: birthIso,
      categoria: birthIso.slice(0, 4),
      parent_name: parentName,
      parent_phone: parentPhone,
      parent_phone_secondary: el('pre-telefono-alt').value.trim() || null,
      notes: el('pre-observacion').value.trim() || null,
      sede: el('pre-sede').value || null,
      training_group_id: el('pre-grupo-id').value || null,
      horario: el('pre-horario').value || null,
      turno: el('pre-turno').value || null,
      grupo: el('pre-grupo').value || null,
      promotion_id: el('pre-promocion').value || null,
      uniform_wants: wantsUniform,
      uniform_type: uniType,
      uniform_color: uniColor,
      uniform_size: uniSize || null,
      uniform_dorsal_name: rules.usesName ? uniName : null,
      uniform_dorsal_number: rules.usesNumber ? uniNum : null,
      consent: true
    };

    const btn = el('pre-submit');
    saving = true;
    btn.disabled = true;
    btn.textContent = 'Enviando solicitud…';

    try {
      const { data, error } = await window.supabaseClient.rpc('enviar_preinscripcion', {
        p_data: payload,
        p_dni_foto: dniPhotoDataUrl,
        p_voucher_foto: voucherPhotoDataUrl || null
      });
      if (error || !data?.ok) throw error || new Error('No se pudo registrar la pre-inscripción.');

      const sedeObj = sedes.find(s => s.nombre === payload.sede);
      const sedeLabel = sedeObj?.alias ? `${sedeObj.nombre} (${sedeObj.alias})` : (payload.sede || 'Por definir');
      const [yy, mm, dd] = birthIso.split('-');
      showSuccess(data.codigo, {
        fullName: `${firstNames} ${lastNames}`,
        dni,
        birthLabel: `${dd}/${mm}/${yy}`,
        parentName,
        parentPhone,
        sedeLabel,
        grupo: payload.grupo,
        uniformLabel: wantsUniform
          ? `${uniType} · Talla ${uniSize || '-'} · ${uniColor === 'ambos' ? 'Ambos modelos' : uniColor === 'rojo_azul' ? 'Rojo y azul' : 'Salmón y granate'}`
          : 'Sin uniforme'
      });
    } catch (err) {
      setError(err?.message || 'Ocurrió un problema al enviar. Verifica tu conexión e intenta otra vez.');
    } finally {
      saving = false;
      btn.disabled = false;
      btn.textContent = 'Enviar pre-inscripción';
    }
  }

  // Eventos iniciales
  populateDobSelectors();
  renderSedes();
  updateUniformSection();

  ['pre-nac-dia', 'pre-nac-mes', 'pre-nac-anio'].forEach(id => {
    el(id)?.addEventListener('change', updateBirthInfo);
  });

  el('pre-dni-cam-btn')?.addEventListener('click', () => el('pre-dni-cam-input')?.click());
  el('pre-dni-file-btn')?.addEventListener('click', () => el('pre-dni-file-input')?.click());
  el('pre-dni-cam-input')?.addEventListener('change', e => handleImagePick(e.target.files?.[0], 'dni'));
  el('pre-dni-file-input')?.addEventListener('change', e => handleImagePick(e.target.files?.[0], 'dni'));
  el('pre-dni-clear')?.addEventListener('click', () => {
    dniPhotoDataUrl = '';
    el('pre-dni-cam-input').value = '';
    el('pre-dni-file-input').value = '';
    el('pre-dni-preview-wrap').hidden = true;
  });

  el('pre-voucher-btn')?.addEventListener('click', () => el('pre-voucher-input')?.click());
  el('pre-voucher-input')?.addEventListener('change', e => handleImagePick(e.target.files?.[0], 'voucher'));
  el('pre-voucher-clear')?.addEventListener('click', () => {
    voucherPhotoDataUrl = '';
    el('pre-voucher-input').value = '';
    el('pre-voucher-preview-wrap').hidden = true;
  });

  el('pre-sede-grid')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-pre-sede]');
    if (!btn) return;
    el('pre-sede').value = btn.dataset.preSede;
    el('pre-grupo').value = '';
    el('pre-grupo-id').value = '';
    el('pre-horario').value = '';
    el('pre-turno').value = '';
    renderSedes();
  });

  el('pre-grupos-grid')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-pre-grupo]');
    if (!btn) return;
    el('pre-grupo').value = btn.dataset.preGrupo || '';
    el('pre-grupo-id').value = btn.dataset.preGrupoId || '';
    el('pre-horario').value = btn.dataset.preHorario || '';
    el('pre-turno').value = btn.dataset.preTurno || '';
    renderGroups();
  });

  el('pre-promocion')?.addEventListener('change', e => {
    const promo = promotions.find(p => p.id === e.target.value);
    const det = el('pre-promocion-detalle');
    if (det) {
      det.textContent = promo
        ? `${promo.label} (S/ ${Number(promo.amount).toFixed(2)}). Puedes elegir abajo talla y dorsal para el uniforme incluido.`
        : '';
    }
    if (promo?.uniform_variants?.length) {
      el('pre-uni-quiere').value = 'si';
      if (promo.uniform_variants.length >= 2) el('pre-uni-color').value = 'ambos';
      else if (promo.uniform_variants[0] === 'rojo_azul') el('pre-uni-color').value = 'rojo_azul';
      document.querySelectorAll('[data-pre-uni-color]').forEach(b => {
        const s = b.dataset.preUniColor === el('pre-uni-color').value;
        b.classList.toggle('is-selected', s);
        b.setAttribute('aria-checked', String(s));
      });
      updateUniformSection();
    }
  });

  document.querySelectorAll('[data-pre-uni-quiere]').forEach(btn => {
    btn.addEventListener('click', () => {
      el('pre-uni-quiere').value = btn.dataset.preUniQuiere;
      updateUniformSection();
    });
  });

  document.querySelectorAll('[data-pre-uni-color]').forEach(btn => {
    btn.addEventListener('click', () => {
      el('pre-uni-color').value = btn.dataset.preUniColor;
      document.querySelectorAll('[data-pre-uni-color]').forEach(b => {
        const s = b === btn;
        b.classList.toggle('is-selected', s);
        b.setAttribute('aria-checked', String(s));
      });
    });
  });

  document.querySelectorAll('[data-pre-uni-size]').forEach(btn => {
    btn.addEventListener('click', () => {
      el('pre-uni-size').value = btn.dataset.preUniSize;
      document.querySelectorAll('[data-pre-uni-size]').forEach(b => b.classList.toggle('is-selected', b === btn));
    });
  });

  document.querySelectorAll('[data-pre-uni-type]').forEach(btn => {
    btn.addEventListener('click', () => {
      el('pre-uni-type').value = btn.dataset.preUniType;
      document.querySelectorAll('[data-pre-uni-type]').forEach(b => {
        const s = b === btn;
        b.classList.toggle('is-selected', s);
        b.setAttribute('aria-checked', String(s));
      });
      updateUniformSection();
    });
  });

  el('pre-success-new')?.addEventListener('click', () => {
    form.reset();
    dniPhotoDataUrl = '';
    voucherPhotoDataUrl = '';
    el('pre-dni-preview-wrap').hidden = true;
    el('pre-voucher-preview-wrap').hidden = true;
    el('pre-uni-quiere').value = 'no';
    el('pre-uni-size').value = '';
    document.querySelectorAll('[data-pre-uni-size]').forEach(b => b.classList.remove('is-selected'));
    updateBirthInfo();
    updateUniformSection();
    el('pre-success').hidden = true;
    form.hidden = false;
  });

  form.addEventListener('submit', submitForm);
  loadCatalogo();
})();
