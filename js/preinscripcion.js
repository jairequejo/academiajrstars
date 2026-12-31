// Formulario público de pre-inscripción en 4 pasos con borrador seguro, foto DNI comprimida y envío a Supabase.
(() => {
  const form = document.getElementById('pre-form');
  if (!form) return;

  const DRAFT_KEY = 'jr_preinscripcion_draft_v1';
  const TOTAL_STEPS = 4;
  const STEP_META = {
    1: { title: 'Datos del jugador', nextLabel: 'Continuar a Apoderado →' },
    2: { title: 'Padre o apoderado', nextLabel: 'Continuar a Horario →' },
    3: { title: 'Sede, horario y uniforme', nextLabel: 'Continuar a Foto del DNI →' },
    4: { title: 'Foto del DNI y envío', nextLabel: '' }
  };

  const FALLBACK_SEDES = [
    { nombre: 'La Molina', alias: 'El Bosque' },
    { nombre: 'Las Torrecitas', alias: 'Yecilu' }
  ];

  const FALLBACK_GROUPS = [
    { id: '', sede_nombre: 'La Molina', code: 'M1', day_pattern: 'MJS', turno: 'mañana', label: 'Martes y jueves · 8 a 9 a. m.', saturday_note: 'Sábado: partidos de práctica por año de nacimiento.' },
    { id: '', sede_nombre: 'La Molina', code: 'M2', day_pattern: 'MJS', turno: 'mañana', label: 'Martes y jueves · 9 a 10 a. m.', saturday_note: 'Sábado: partidos de práctica por año de nacimiento.' },
    { id: '', sede_nombre: 'La Molina', code: 'T4', day_pattern: 'Lu-Mi', turno: 'tarde', label: 'Lunes y miércoles · 3 a 4 p. m.', saturday_note: null },
    { id: '', sede_nombre: 'La Molina', code: 'T1', day_pattern: 'MJS', turno: 'tarde', label: 'Martes y jueves · 3 a 4 p. m.', saturday_note: 'Sábado: partidos de práctica por año de nacimiento.' },
    { id: '', sede_nombre: 'La Molina', code: 'T5', day_pattern: 'Lu-Mi', turno: 'tarde', label: 'Lunes y miércoles · 4 a 5 p. m.', saturday_note: null },
    { id: '', sede_nombre: 'La Molina', code: 'T2', day_pattern: 'MJS', turno: 'tarde', label: 'Martes y jueves · 4 a 5 p. m.', saturday_note: 'Sábado: partidos de práctica por año de nacimiento.' },
    { id: '', sede_nombre: 'La Molina', code: 'T3', day_pattern: 'Ma-Ju', turno: 'tarde', label: 'Martes y jueves · 5 a 6 p. m.', saturday_note: null },
    { id: '', sede_nombre: 'Las Torrecitas', code: 'Y1', day_pattern: 'LMV', turno: 'tarde', label: 'Lunes, miércoles y viernes · 5 a 6 p. m.', saturday_note: null },
    { id: '', sede_nombre: 'Las Torrecitas', code: 'Y2', day_pattern: 'LMV', turno: 'tarde', label: 'Lunes, miércoles y viernes · 6 a 7 p. m.', saturday_note: null }
  ];

  const UNI_RULES = {
    completo: { usesName: true, usesNumber: true, requiresSize: true, label: 'Completo' },
    polo: { usesName: true, usesNumber: true, requiresSize: true, label: 'Solo polo' },
    short: { usesName: false, usesNumber: true, requiresSize: true, label: 'Solo short' },
    medias: { usesName: false, usesNumber: false, requiresSize: false, label: 'Medias' }
  };

  let sedes = [...FALLBACK_SEDES];
  let groups = [...FALLBACK_GROUPS];
  let promotions = [];
  let pendingPromoId = '';
  let dniPhotoDataUrl = '';
  let voucherPhotoDataUrl = '';
  let saving = false;
  let currentStep = 1;
  let maxUnlockedStep = 1;
  let wizardActive = false;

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

  // Ajusta el máximo de días válidos según el mes y año elegidos.
  function syncDayOptions() {
    const daySel = el('pre-nac-dia');
    const monthVal = Number(el('pre-nac-mes')?.value || 0);
    const yearVal = Number(el('pre-nac-anio')?.value || 2020);
    if (!daySel) return;
    const maxDays = monthVal ? new Date(yearVal, monthVal, 0).getDate() : 31;
    const prev = daySel.value;
    daySel.replaceChildren(new Option('Día', ''));
    for (let d = 1; d <= maxDays; d++) {
      const v = String(d).padStart(2, '0');
      daySel.add(new Option(String(d), v));
    }
    if (prev && Number(prev) <= maxDays) daySel.value = prev;
  }

  function getBirthIso() {
    const d = el('pre-nac-dia')?.value;
    const m = el('pre-nac-mes')?.value;
    const y = el('pre-nac-anio')?.value;
    if (!d || !m || !y) return '';
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    const check = new Date(year, month - 1, day);
    if (check.getFullYear() !== year || check.getMonth() + 1 !== month || check.getDate() !== day) {
      return '';
    }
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
        const det = el('pre-voucher-details');
        if (det) det.open = true;
      }
    } catch (err) {
      setError(err?.message || 'No pudimos procesar la imagen seleccionada.');
    }
  }

  function renderSedes() {
    const grid = el('pre-sede-grid');
    if (!grid) return;
    const saved = el('pre-sede').value;
    const current = sedes.some(s => s.nombre === saved) ? saved : (sedes[0]?.nombre || 'La Molina');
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

    // Si hay grupo elegido con fallback local sin UUID, actualizar su UUID cuando cargue el catálogo.
    if (currentCode) {
      const matched = available.find(g => g.code === currentCode);
      if (matched) {
        if (matched.id) el('pre-grupo-id').value = matched.id;
        el('pre-horario').value = matched.day_pattern || el('pre-horario').value;
        el('pre-turno').value = matched.turno || el('pre-turno').value;
      }
    }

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
    const desired = pendingPromoId || select.value || '';
    wrap.hidden = false;
    select.replaceChildren(new Option('Mensualidad regular (matrícula + mes)', ''));
    promotions.forEach(p => {
      select.add(new Option(`${p.label} — S/ ${Number(p.amount).toFixed(0)}`, p.id));
    });
    if (desired && promotions.some(p => p.id === desired)) {
      select.value = desired;
      updatePromoDetail(desired);
    }
    pendingPromoId = '';
  }

  function updatePromoDetail(promoId) {
    const promo = promotions.find(p => p.id === promoId);
    const det = el('pre-promocion-detalle');
    if (!det) return;
    det.textContent = promo
      ? `${promo.label} (S/ ${Number(promo.amount).toFixed(2)}).${promo.uniform_variants?.length ? ' Puedes elegir abajo talla y dorsal para el uniforme incluido.' : ''}`
      : '';
  }

  function syncUniformControls() {
    const wants = el('pre-uni-quiere').value === 'si';
    const box = el('pre-uniform-box');
    if (box) box.hidden = !wants;

    document.querySelectorAll('[data-pre-uni-quiere]').forEach(btn => {
      const sel = btn.dataset.preUniQuiere === (wants ? 'si' : 'no');
      btn.classList.toggle('is-selected', sel);
      btn.setAttribute('aria-checked', String(sel));
    });

    const color = el('pre-uni-color').value || 'salmon_granate';
    document.querySelectorAll('[data-pre-uni-color]').forEach(btn => {
      const sel = btn.dataset.preUniColor === color;
      btn.classList.toggle('is-selected', sel);
      btn.setAttribute('aria-checked', String(sel));
    });

    const size = el('pre-uni-size').value || '';
    document.querySelectorAll('[data-pre-uni-size]').forEach(btn => {
      btn.classList.toggle('is-selected', btn.dataset.preUniSize === size);
    });

    const type = el('pre-uni-type').value || 'completo';
    document.querySelectorAll('[data-pre-uni-type]').forEach(btn => {
      const sel = btn.dataset.preUniType === type;
      btn.classList.toggle('is-selected', sel);
      btn.setAttribute('aria-checked', String(sel));
    });

    const rules = UNI_RULES[type] || UNI_RULES.completo;
    el('pre-uni-nombre').disabled = !rules.usesName;
    el('pre-uni-numero').disabled = !rules.usesNumber;

    const firstName = (el('pre-nombres')?.value || '').trim().split(/\s+/)[0]?.toUpperCase() || '';
    if (wants && rules.usesName && firstName && !el('pre-uni-nombre').value.trim()) {
      el('pre-uni-nombre').value = firstName;
    }
  }

  function validateStep(step) {
    setError('');
    if (step === 1) {
      const firstNames = el('pre-nombres').value.trim();
      const lastNames = el('pre-apellidos').value.trim();
      const dni = el('pre-dni').value.replace(/\D/g, '').trim();
      const birthIso = getBirthIso();
      if (!firstNames) {
        setError('Escribe los nombres del jugador.');
        el('pre-nombres')?.focus();
        return false;
      }
      if (!lastNames) {
        setError('Escribe los apellidos del jugador.');
        el('pre-apellidos')?.focus();
        return false;
      }
      if (!birthIso) {
        setError('Selecciona la fecha de nacimiento completa del jugador.');
        if (!el('pre-nac-dia')?.value) el('pre-nac-dia')?.focus();
        else if (!el('pre-nac-mes')?.value) el('pre-nac-mes')?.focus();
        else el('pre-nac-anio')?.focus();
        return false;
      }
      if (dni && dni.length !== 8) {
        setError('El DNI del niño debe tener exactamente 8 dígitos.');
        el('pre-dni')?.focus();
        return false;
      }
      return true;
    }

    if (step === 2) {
      const parentName = el('pre-apoderado').value.trim();
      const parentPhone = el('pre-telefono').value.trim();
      const phoneDigits = parentPhone.replace(/\D/g, '');
      if (!parentName) {
        setError('Escribe el nombre del padre, madre o apoderado.');
        el('pre-apoderado')?.focus();
        return false;
      }
      if (phoneDigits.length < 9) {
        setError('Ingresa un número de WhatsApp válido (mínimo 9 dígitos).');
        el('pre-telefono')?.focus();
        return false;
      }
      return true;
    }

    if (step === 3) {
      const wantsUniform = el('pre-uni-quiere').value === 'si';
      if (!wantsUniform) return true;
      const uniType = el('pre-uni-type').value || 'completo';
      const uniSize = el('pre-uni-size').value || '';
      const uniName = el('pre-uni-nombre').value.trim().toUpperCase();
      const uniNumRaw = el('pre-uni-numero').value.trim();
      const uniNum = uniNumRaw === '' ? null : Number(uniNumRaw);
      const rules = UNI_RULES[uniType] || UNI_RULES.completo;

      if (rules.requiresSize && !uniSize) {
        setError('Selecciona la talla del uniforme antes de continuar.');
        return false;
      }
      if (rules.usesName && !uniName) {
        setError('Indica el nombre que irá en el polo.');
        el('pre-uni-nombre')?.focus();
        return false;
      }
      if (rules.usesNumber && (!Number.isInteger(uniNum) || uniNum < 0 || uniNum > 99)) {
        setError('Escribe un número de dorsal válido entre 0 y 99.');
        el('pre-uni-numero')?.focus();
        return false;
      }
      return true;
    }

    if (step === 4) {
      if (!dniPhotoDataUrl) {
        setError('Adjunta la foto frontal del DNI del niño para poder verificar sus datos.');
        el('pre-dni-cam-btn')?.focus();
        return false;
      }
      if (!el('pre-consent')?.checked) {
        setError('Marca la casilla de autorización del apoderado para enviar la solicitud.');
        el('pre-consent')?.focus();
        return false;
      }
      return true;
    }

    return true;
  }

  function renderReviewSummary() {
    const box = el('pre-review-box');
    if (!box) return;
    const firstNames = el('pre-nombres').value.trim();
    const lastNames = el('pre-apellidos').value.trim();
    const dni = el('pre-dni').value.replace(/\D/g, '').trim();
    const birthIso = getBirthIso();
    const [yy, mm, dd] = birthIso ? birthIso.split('-') : ['', '', ''];
    const birthLabel = birthIso ? `${dd}/${mm}/${yy} (Cat. ${yy})` : 'Sin fecha';

    const parentName = el('pre-apoderado').value.trim();
    const parentPhone = el('pre-telefono').value.trim();

    const sedeVal = el('pre-sede').value || 'La Molina';
    const sedeObj = sedes.find(s => s.nombre === sedeVal);
    const sedeLabel = sedeObj?.alias ? `${sedeObj.nombre} (${sedeObj.alias})` : sedeVal;
    const grupoCode = el('pre-grupo').value || '';
    const scheduleLabel = grupoCode ? `${sedeLabel} · Grupo ${grupoCode}` : `${sedeLabel} · Por definir en cancha`;

    const wantsUniform = el('pre-uni-quiere').value === 'si';
    const uniType = el('pre-uni-type').value || 'completo';
    const uniColor = el('pre-uni-color').value || 'salmon_granate';
    const uniSize = el('pre-uni-size').value || '';
    const uniName = el('pre-uni-nombre').value.trim().toUpperCase();
    const uniNum = el('pre-uni-numero').value.trim();
    const rules = UNI_RULES[uniType] || UNI_RULES.completo;
    const colorLabel = uniColor === 'ambos' ? 'Ambos' : uniColor === 'rojo_azul' ? 'Rojo y azul' : 'Salmón y granate';
    const uniformParts = [rules.label || uniType, colorLabel];
    if (rules.requiresSize && uniSize) uniformParts.push(`Talla ${uniSize}`);
    if (rules.usesName && uniName) uniformParts.push(uniName);
    if (rules.usesNumber && uniNum !== '') uniformParts.push(`#${uniNum}`);
    const uniformLabel = wantsUniform ? uniformParts.join(' · ') : 'Sin uniforme';

    const rows = [
      { label: 'Jugador', value: `${firstNames} ${lastNames} · ${dni ? `DNI ${dni}` : 'DNI pendiente'} · ${birthLabel}`, step: 1 },
      { label: 'Apoderado', value: `${parentName} · WhatsApp ${parentPhone}`, step: 2 },
      { label: 'Sede y horario', value: `${scheduleLabel} · ${uniformLabel}`, step: 3 }
    ];

    box.innerHTML = `
      <p class="pre-review-title">Resumen de tu solicitud</p>
      <div class="pre-review-list">
        ${rows.map(r => `
          <div class="pre-review-row">
            <div class="pre-review-row-info">
              <span>${escapeHtml(r.label)}</span>
              <strong>${escapeHtml(r.value)}</strong>
            </div>
            <button type="button" class="pre-review-edit" data-pre-edit-step="${r.step}">Editar</button>
          </div>
        `).join('')}
      </div>
    `;
  }

  function updateWelcomeButtons() {
    const startBtn = el('pre-start-btn');
    const resetBtn = el('pre-reset-draft-btn');
    let hasDraft = false;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        hasDraft = Boolean(parsed && (parsed.first_names || parsed.parent_name));
      }
    } catch {
      hasDraft = false;
    }
    if (startBtn) {
      startBtn.innerHTML = hasDraft
        ? 'Continuar pre-inscripción <span aria-hidden="true">→</span>'
        : 'Empezar pre-inscripción <span aria-hidden="true">→</span>';
    }
    if (resetBtn) resetBtn.hidden = !hasDraft;
  }

  // Guarda únicamente campos de texto/selección; nunca guarda fotos de DNI ni vouchers.
  function saveDraft() {
    const draft = {
      step: currentStep,
      maxUnlockedStep,
      first_names: el('pre-nombres')?.value || '',
      last_names: el('pre-apellidos')?.value || '',
      dni: el('pre-dni')?.value || '',
      nac_dia: el('pre-nac-dia')?.value || '',
      nac_mes: el('pre-nac-mes')?.value || '',
      nac_anio: el('pre-nac-anio')?.value || '',
      parent_name: el('pre-apoderado')?.value || '',
      parent_phone: el('pre-telefono')?.value || '',
      parent_phone_secondary: el('pre-telefono-alt')?.value || '',
      notes: el('pre-observacion')?.value || '',
      sede: el('pre-sede')?.value || '',
      grupo: el('pre-grupo')?.value || '',
      grupo_id: el('pre-grupo-id')?.value || '',
      horario: el('pre-horario')?.value || '',
      turno: el('pre-turno')?.value || '',
      promotion_id: el('pre-promocion')?.value || pendingPromoId || '',
      uni_quiere: el('pre-uni-quiere')?.value || 'no',
      uni_color: el('pre-uni-color')?.value || 'salmon_granate',
      uni_type: el('pre-uni-type')?.value || 'completo',
      uni_size: el('pre-uni-size')?.value || '',
      uni_nombre: el('pre-uni-nombre')?.value || '',
      uni_numero: el('pre-uni-numero')?.value || ''
    };
    try {
      if (!draft.first_names && !draft.parent_name && !draft.last_names) return;
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      updateWelcomeButtons();
    } catch {
      /* Ignorar cuotas de almacenamiento */
    }
  }

  function clearDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* Ignorar */
    }
    updateWelcomeButtons();
  }

  function restoreDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (!d || typeof d !== 'object') return;

      if (d.first_names) el('pre-nombres').value = d.first_names;
      if (d.last_names) el('pre-apellidos').value = d.last_names;
      if (d.dni) el('pre-dni').value = d.dni;
      if (d.nac_anio) el('pre-nac-anio').value = d.nac_anio;
      if (d.nac_mes) el('pre-nac-mes').value = d.nac_mes;
      syncDayOptions();
      if (d.nac_dia) el('pre-nac-dia').value = d.nac_dia;
      updateBirthInfo();

      if (d.parent_name) el('pre-apoderado').value = d.parent_name;
      if (d.parent_phone) el('pre-telefono').value = d.parent_phone;
      if (d.parent_phone_secondary) el('pre-telefono-alt').value = d.parent_phone_secondary;
      if (d.notes) el('pre-observacion').value = d.notes;
      if (d.parent_phone_secondary || d.notes) {
        const extra = el('pre-apoderado-extra');
        if (extra) extra.open = true;
      }

      if (d.sede) el('pre-sede').value = d.sede;
      if (d.grupo) el('pre-grupo').value = d.grupo;
      if (d.grupo_id) el('pre-grupo-id').value = d.grupo_id;
      if (d.horario) el('pre-horario').value = d.horario;
      if (d.turno) el('pre-turno').value = d.turno;
      if (d.promotion_id) pendingPromoId = d.promotion_id;

      if (d.uni_quiere) el('pre-uni-quiere').value = d.uni_quiere;
      if (d.uni_color) el('pre-uni-color').value = d.uni_color;
      if (d.uni_type) el('pre-uni-type').value = d.uni_type;
      if (d.uni_size) el('pre-uni-size').value = d.uni_size;
      if (d.uni_nombre) el('pre-uni-nombre').value = d.uni_nombre;
      if (d.uni_numero !== undefined && d.uni_numero !== null) el('pre-uni-numero').value = d.uni_numero;

      const unlocked = Math.min(TOTAL_STEPS, Math.max(1, Number(d.maxUnlockedStep) || 1));
      const savedStep = Math.min(unlocked, Math.max(1, Number(d.step) || 1));
      maxUnlockedStep = unlocked;
      currentStep = savedStep;
      updateWelcomeButtons();
    } catch {
      clearDraft();
    }
  }

  function resetAllFields() {
    clearDraft();
    form.reset();
    dniPhotoDataUrl = '';
    voucherPhotoDataUrl = '';
    pendingPromoId = '';
    currentStep = 1;
    maxUnlockedStep = 1;
    el('pre-dni-preview-wrap').hidden = true;
    el('pre-voucher-preview-wrap').hidden = true;
    const extra = el('pre-apoderado-extra');
    if (extra) extra.open = false;
    const voucherDet = el('pre-voucher-details');
    if (voucherDet) voucherDet.open = false;
    el('pre-sede').value = sedes[0]?.nombre || 'La Molina';
    el('pre-grupo').value = '';
    el('pre-grupo-id').value = '';
    el('pre-horario').value = '';
    el('pre-turno').value = '';
    el('pre-uni-quiere').value = 'no';
    el('pre-uni-color').value = 'salmon_granate';
    el('pre-uni-type').value = 'completo';
    el('pre-uni-size').value = '';
    syncDayOptions();
    updateBirthInfo();
    renderSedes();
    renderPromotions();
    syncUniformControls();
    updateWelcomeButtons();
  }

  function goToStep(step, { scroll = true } = {}) {
    const target = Math.min(TOTAL_STEPS, Math.max(1, Number(step) || 1));
    currentStep = target;
    if (target > maxUnlockedStep) maxUnlockedStep = target;
    setError('');

    document.querySelectorAll('.pre-step-pane').forEach(pane => {
      const paneStep = Number(pane.dataset.preStep);
      pane.hidden = paneStep !== target;
    });

    const meta = STEP_META[target] || STEP_META[1];
    el('pre-progress-step').textContent = `Paso ${target} de ${TOTAL_STEPS}`;
    const progressTitle = el('pre-progress-title');
    if (progressTitle) progressTitle.textContent = meta.title;
    const progressFill = el('pre-progress-fill');
    if (progressFill) progressFill.style.width = `${(target / TOTAL_STEPS) * 100}%`;

    document.querySelectorAll('[data-pre-goto]').forEach(pill => {
      const pStep = Number(pill.dataset.preGoto);
      pill.classList.toggle('is-active', pStep === target);
      pill.classList.toggle('is-done', pStep < target);
      pill.disabled = pStep > maxUnlockedStep;
      pill.setAttribute('aria-selected', String(pStep === target));
    });

    const backText = target === 1 ? '← Inicio' : '← Atrás';
    const prevBtn = el('pre-prev-btn');
    const topBackBtn = el('pre-top-back');
    const nextBtn = el('pre-next-btn');
    const submitBtn = el('pre-submit');

    if (prevBtn) prevBtn.textContent = backText;
    if (topBackBtn) topBackBtn.textContent = backText;
    if (nextBtn) {
      nextBtn.hidden = target === TOTAL_STEPS;
      if (meta.nextLabel) nextBtn.textContent = meta.nextLabel;
    }
    if (submitBtn) submitBtn.hidden = target !== TOTAL_STEPS;

    if (target === TOTAL_STEPS) {
      renderReviewSummary();
    }

    if (wizardActive) saveDraft();
    if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openWizard(step = currentStep) {
    wizardActive = true;
    document.body.classList.remove('pre-mode-welcome');
    el('pre-welcome').hidden = true;
    el('pre-success').hidden = true;
    el('pre-wizard').hidden = false;
    form.hidden = false;
    goToStep(step, { scroll: true });
  }

  function showWelcome() {
    wizardActive = false;
    setError('');
    document.body.classList.add('pre-mode-welcome');
    el('pre-wizard').hidden = true;
    el('pre-success').hidden = true;
    el('pre-welcome').hidden = false;
    updateWelcomeButtons();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function loadCatalogo() {
    if (!window.supabaseClient) return;
    try {
      const { data, error } = await window.supabaseClient.rpc('public_catalogo_inscripcion');
      if (error || !data) return;
      if (Array.isArray(data.sedes) && data.sedes.length) sedes = data.sedes;
      if (Array.isArray(data.groups) && data.groups.length) {
        groups = data.groups;
        // Un borrador viejo puede traer un grupo que ya cambió de nombre o se cerró.
        const code = el('pre-grupo').value;
        if (code && !groups.some(g => g.code === code && g.sede_nombre === el('pre-sede').value)) {
          ['pre-grupo', 'pre-grupo-id', 'pre-horario', 'pre-turno'].forEach(id => { el(id).value = ''; });
        }
      }
      if (Array.isArray(data.promotions)) promotions = data.promotions;
      renderSedes();
      renderPromotions();
    } catch {
      /* Fallback local ya renderizado */
    }
  }

  function showSuccess(code, summaryData) {
    wizardActive = false;
    clearDraft();
    document.body.classList.remove('pre-mode-welcome');
    el('pre-wizard').hidden = true;
    el('pre-welcome').hidden = true;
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

    for (let s = 1; s <= TOTAL_STEPS; s++) {
      if (!validateStep(s)) {
        if (s !== currentStep) goToStep(s, { scroll: true });
        return;
      }
    }

    const firstNames = el('pre-nombres').value.trim();
    const lastNames = el('pre-apellidos').value.trim();
    const dni = el('pre-dni').value.replace(/\D/g, '').trim();
    const birthIso = getBirthIso();
    const parentName = el('pre-apoderado').value.trim();
    const parentPhone = el('pre-telefono').value.trim();

    const wantsUniform = el('pre-uni-quiere').value === 'si';
    const uniType = el('pre-uni-type').value || 'completo';
    const uniColor = el('pre-uni-color').value || 'salmon_granate';
    const uniSize = el('pre-uni-size').value || '';
    const uniName = el('pre-uni-nombre').value.trim().toUpperCase();
    const uniNumRaw = el('pre-uni-numero').value.trim();
    const uniNum = uniNumRaw === '' ? null : Number(uniNumRaw);
    const rules = UNI_RULES[uniType] || UNI_RULES.completo;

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
          ? `${rules.label || uniType} · Talla ${uniSize || '-'} · ${uniColor === 'ambos' ? 'Ambos modelos' : uniColor === 'rojo_azul' ? 'Rojo y azul' : 'Salmón y granate'}`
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

  // Inicialización
  document.body.classList.add('pre-mode-welcome');
  populateDobSelectors();
  restoreDraft();
  renderSedes();
  syncUniformControls();

  el('pre-start-btn')?.addEventListener('click', () => openWizard(currentStep));
  el('pre-reset-draft-btn')?.addEventListener('click', () => {
    resetAllFields();
    openWizard(1);
  });

  const handleBack = () => {
    if (currentStep <= 1) showWelcome();
    else goToStep(currentStep - 1, { scroll: true });
  };
  el('pre-prev-btn')?.addEventListener('click', handleBack);
  el('pre-top-back')?.addEventListener('click', handleBack);

  el('pre-next-btn')?.addEventListener('click', () => {
    if (!validateStep(currentStep)) return;
    if (currentStep < TOTAL_STEPS) goToStep(currentStep + 1, { scroll: true });
  });

  document.querySelectorAll('[data-pre-goto]').forEach(pill => {
    pill.addEventListener('click', () => {
      const target = Number(pill.dataset.preGoto);
      if (!target || target > maxUnlockedStep || target === currentStep) return;
      if (target > currentStep) {
        for (let s = currentStep; s < target; s++) {
          if (!validateStep(s)) return;
        }
      }
      goToStep(target, { scroll: true });
    });
  });

  el('pre-review-box')?.addEventListener('click', e => {
    const editBtn = e.target.closest('[data-pre-edit-step]');
    if (!editBtn) return;
    const step = Number(editBtn.dataset.preEditStep);
    if (step) goToStep(step, { scroll: true });
  });

  ['pre-nac-mes', 'pre-nac-anio'].forEach(id => {
    el(id)?.addEventListener('change', () => {
      syncDayOptions();
      updateBirthInfo();
      saveDraft();
    });
  });
  el('pre-nac-dia')?.addEventListener('change', () => {
    updateBirthInfo();
    saveDraft();
  });

  form.addEventListener('input', () => saveDraft());
  form.addEventListener('change', () => saveDraft());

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
    saveDraft();
  });

  el('pre-grupos-grid')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-pre-grupo]');
    if (!btn) return;
    el('pre-grupo').value = btn.dataset.preGrupo || '';
    el('pre-grupo-id').value = btn.dataset.preGrupoId || '';
    el('pre-horario').value = btn.dataset.preHorario || '';
    el('pre-turno').value = btn.dataset.preTurno || '';
    renderGroups();
    saveDraft();
  });

  el('pre-promocion')?.addEventListener('change', e => {
    const promo = promotions.find(p => p.id === e.target.value);
    updatePromoDetail(e.target.value);
    if (promo?.uniform_variants?.length) {
      el('pre-uni-quiere').value = 'si';
      if (promo.uniform_variants.length >= 2) el('pre-uni-color').value = 'ambos';
      else if (promo.uniform_variants[0] === 'rojo_azul') el('pre-uni-color').value = 'rojo_azul';
      else el('pre-uni-color').value = 'salmon_granate';
      syncUniformControls();
    }
    saveDraft();
  });

  document.querySelectorAll('[data-pre-uni-quiere]').forEach(btn => {
    btn.addEventListener('click', () => {
      el('pre-uni-quiere').value = btn.dataset.preUniQuiere;
      syncUniformControls();
      saveDraft();
    });
  });

  document.querySelectorAll('[data-pre-uni-color]').forEach(btn => {
    btn.addEventListener('click', () => {
      el('pre-uni-color').value = btn.dataset.preUniColor;
      syncUniformControls();
      saveDraft();
    });
  });

  document.querySelectorAll('[data-pre-uni-size]').forEach(btn => {
    btn.addEventListener('click', () => {
      el('pre-uni-size').value = btn.dataset.preUniSize;
      syncUniformControls();
      saveDraft();
    });
  });

  document.querySelectorAll('[data-pre-uni-type]').forEach(btn => {
    btn.addEventListener('click', () => {
      el('pre-uni-type').value = btn.dataset.preUniType;
      syncUniformControls();
      saveDraft();
    });
  });

  el('pre-success-new')?.addEventListener('click', () => {
    resetAllFields();
    openWizard(1);
  });

  form.addEventListener('submit', submitForm);
  loadCatalogo();
})();
