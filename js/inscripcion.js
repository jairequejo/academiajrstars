// Interfaz de inscripción paso a paso: sincronizada con crearAlumno() y amigable para adultos mayores.
(() => {
  const dialog = document.getElementById('inscripcion-dialog');
  const form = document.getElementById('inscripcion-form');
  const launchers = [...document.querySelectorAll('[data-open-inscripcion]')];
  if (!dialog || !form || !launchers.length) return;

  const DRAFT_KEY = 'jr_inscripcion_draft_v1';
  const UNIFORM_PRECIO = { completo: 60, polo: 40, short: 20, medias: 10 };
  const UNIFORM_LABEL = { completo: 'Completo', polo: 'Polo', short: 'Short', medias: 'Medias' };
  const UNIFORM_COLOR_LABEL = {
    salmon_granate: 'Salmón y granate',
    rojo_azul: 'Rojo y azul',
    ambos: 'Ambos (Salmón + Rojo)'
  };
  const UNIFORM_NECESITA = {
    completo: { nombre: true, numero: true },
    polo: { nombre: true, numero: true },
    short: { nombre: false, numero: true },
    medias: { nombre: false, numero: false }
  };
  const DRAFT_FIELD_IDS = [
    'a-nombres', 'a-apellidos', 'a-dni', 'a-fecha-nacimiento',
    'a-apoderado', 'a-telefono', 'a-telefono-alternativo', 'a-observacion',
    'a-sede', 'a-categoria', 'a-horario', 'a-turno', 'a-grupo',
    'a-pago-mat', 'a-uniforme-quiere', 'a-uniforme-tipo', 'a-uniforme-color',
    'a-uniforme-talla', 'a-uniforme-nombre', 'a-uniforme-numero', 'a-pago-uni',
    'a-pago-primer', 'a-pago-mes', 'a-fecha-inicio', 'a-metodo', 'a-promocion',
    'a-pagado-hoy', 'a-deuda-nota'
  ];

  const panels = [...form.querySelectorAll('[data-inscripcion-step]')];
  const indicators = [...form.querySelectorAll('.inscripcion-progress li')];
  const stepButtons = [...form.querySelectorAll('[data-step-jump]')];
  const previous = document.getElementById('inscripcion-anterior');
  const next = document.getElementById('inscripcion-siguiente');
  const submit = document.getElementById('inscripcion-crear');
  const close = document.getElementById('inscripcion-cerrar');
  const closeCompact = document.getElementById('inscripcion-cerrar-compact');
  const message = document.getElementById('inscripcion-message');
  const content = form.querySelector('.inscripcion-content');

  const draftBanner = document.getElementById('inscripcion-draft-banner');
  const prefillBanner = document.getElementById('inscripcion-prefill-banner');
  const prefillText = document.getElementById('inscripcion-prefill-text');
  const clearDraftBtn = document.getElementById('inscripcion-clear-draft');
  const closeConfirm = document.getElementById('inscripcion-close-confirm');
  const confirmStayBtn = document.getElementById('inscripcion-confirm-stay');
  const confirmSaveCloseBtn = document.getElementById('inscripcion-confirm-save-close');
  const confirmDiscardBtn = document.getElementById('inscripcion-confirm-discard');

  const successSection = document.getElementById('inscripcion-success');
  const successNameEl = document.getElementById('inscripcion-success-name');
  const successPaymentEl = document.getElementById('inscripcion-success-payment');
  const successWaEl = document.getElementById('inscripcion-success-wa');
  const successNoPhoneEl = document.getElementById('inscripcion-success-no-phone');
  const successAnotherBtn = document.getElementById('inscripcion-success-another');
  const successListBtn = document.getElementById('inscripcion-success-list');
  const boletaWrapEl = document.getElementById('inscripcion-boleta-wrap');
  const boletaPreviewEl = document.getElementById('inscripcion-boleta-preview');
  const boletaHintEl = document.getElementById('inscripcion-boleta-hint');
  const boletaShareBtn = document.getElementById('inscripcion-boleta-share');
  const boletaCopyImgBtn = document.getElementById('inscripcion-boleta-copy-img');
  const boletaCopyTextBtn = document.getElementById('inscripcion-boleta-copy-text');
  const boletaDownloadBtn = document.getElementById('inscripcion-boleta-download');

  const birthInput = document.getElementById('a-fecha-nacimiento');
  const birthDay = document.getElementById('a-nac-dia');
  const birthMonth = document.getElementById('a-nac-mes');
  const birthYear = document.getElementById('a-nac-anio');
  const birthHint = document.getElementById('inscripcion-edad');
  const dobPicker = document.getElementById('dob-picker');
  const dobPanel = document.getElementById('dob-panel');
  const dobGrid = document.getElementById('dob-grid');
  const dobTitle = document.getElementById('dob-panel-title');
  const dobClearBtn = document.getElementById('dob-clear');
  const dobDoneBtn = document.getElementById('dob-done');
  const dobTriggers = [...document.querySelectorAll('[data-dob-tab]')];
  const categoriaSelect = document.getElementById('a-categoria');
  const categoriaAutoCard = document.getElementById('categoria-auto-card');
  const categoriaAutoTitle = document.getElementById('categoria-auto-title');
  const categoriaAutoMeta = document.getElementById('categoria-auto-meta');
  const categoriaChangeBtn = document.getElementById('categoria-change-btn');
  const categoriaChipGrid = document.getElementById('categoria-chip-grid');

  const MONTH_SHORT = {
    '01': 'Ene', '02': 'Feb', '03': 'Mar', '04': 'Abr',
    '05': 'May', '06': 'Jun', '07': 'Jul', '08': 'Ago',
    '09': 'Sep', '10': 'Oct', '11': 'Nov', '12': 'Dic'
  };
  const MONTH_LIST = [
    ['01', 'Ene', 'Enero'], ['02', 'Feb', 'Febrero'], ['03', 'Mar', 'Marzo'],
    ['04', 'Abr', 'Abril'], ['05', 'May', 'Mayo'], ['06', 'Jun', 'Junio'],
    ['07', 'Jul', 'Julio'], ['08', 'Ago', 'Agosto'], ['09', 'Sep', 'Septiembre'],
    ['10', 'Oct', 'Octubre'], ['11', 'Nov', 'Noviembre'], ['12', 'Dic', 'Diciembre']
  ];
  let activeDobTab = null;

  const fechaInicioInput = document.getElementById('a-fecha-inicio');
  const pagoPrimerMesInput = document.getElementById('a-pago-primer');
  const pagoMesFijoInput = document.getElementById('a-pago-mes');
  const pagoMatInput = document.getElementById('a-pago-mat');
  const uniformeQuiere = document.getElementById('a-uniforme-quiere');
  const uniformeDetalle = document.getElementById('inscripcion-uniforme-detalle');
  const uniformeTipo = document.getElementById('a-uniforme-tipo');
  const uniformeColor = document.getElementById('a-uniforme-color');
  const uniformeTalla = document.getElementById('a-uniforme-talla');
  const uniformeNombre = document.getElementById('a-uniforme-nombre');
  const uniformeNumero = document.getElementById('a-uniforme-numero');
  const uniformeNombreWrap = document.getElementById('inscripcion-uniforme-nombre-wrap');
  const uniformeNumeroWrap = document.getElementById('inscripcion-uniforme-numero-wrap');
  const uniformePago = document.getElementById('a-pago-uni');

  const promoDorsalBox = document.getElementById('inscripcion-promo-dorsal-box');
  const gotoUniformeBtn = document.getElementById('inscripcion-goto-uniforme');
  const promoTalla = document.getElementById('a-promo-talla');
  const promoDorsalNombre = document.getElementById('a-promo-dorsal-nombre');
  const promoDorsalNumero = document.getElementById('a-promo-dorsal-numero');

  const pagadoHoyInput = document.getElementById('a-pagado-hoy');
  const paidPresetBtns = [...form.querySelectorAll('[data-paid-preset]')];
  const balanceBox = document.getElementById('inscripcion-balance-box');
  const resumenPagadoHoyEl = document.getElementById('inscripcion-resumen-pagado-hoy');
  const saldoPendienteEl = document.getElementById('inscripcion-saldo-pendiente');
  const saldoHintEl = document.getElementById('inscripcion-saldo-hint');
  const deudaNotaWrap = document.getElementById('inscripcion-deuda-nota-wrap');
  const deudaNotaInput = document.getElementById('a-deuda-nota');

  let step = 0;
  let maxReachedStep = 0;
  let categoriaPickerOpen = false;
  let saving = false;
  let uniformePagoManual = false;
  let pagadoHoyManual = false;
  let lastExpectedTotal = 120;
  let lastLauncher = launchers[0];
  let keyboardScrollTimer = null;

  function isTextInput(el) {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA') return !el.readOnly && !el.disabled;
    if (el.tagName !== 'INPUT') return false;
    const type = (el.type || 'text').toLowerCase();
    return !['checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'hidden', 'range', 'color'].includes(type);
  }

  function syncScrollCollapse() {
    if (!content) return;
    if (window.innerWidth > 640 || !dialog.open) {
      dialog.classList.remove('is-scrolled');
      return;
    }
    const scrollTop = content.scrollTop;
    const isCollapsed = dialog.classList.contains('is-scrolled');
    const scrollableDistance = content.scrollHeight - content.clientHeight;
    if (!isCollapsed && scrollTop > 44 && scrollableDistance > 100) {
      dialog.classList.add('is-scrolled');
    } else if (isCollapsed && scrollTop <= 8) {
      dialog.classList.remove('is-scrolled');
    }
  }

  function syncMobileViewport() {
    if (window.innerWidth > 640) {
      dialog.style.removeProperty('--inscripcion-vh');
      dialog.classList.remove('is-keyboard-open', 'is-scrolled');
      document.body.classList.remove('is-keyboard-open');
      return;
    }

    const vvHeight = window.visualViewport ? Math.round(window.visualViewport.height) : window.innerHeight;
    if (dialog.open && vvHeight > 0) {
      dialog.style.setProperty('--inscripcion-vh', `${vvHeight}px`);
    }

    const activeIsText = isTextInput(document.activeElement);
    const heightShrunk = window.visualViewport
      ? (window.innerHeight - window.visualViewport.height > 120)
      : false;
    const keyboardOpen = activeIsText || heightShrunk;

    document.body.classList.toggle('is-keyboard-open', keyboardOpen);
    dialog.classList.toggle('is-keyboard-open', dialog.open && keyboardOpen);
  }

  function getTodayLocalIso() {
    const now = new Date();
    const offset = now.getTimezoneOffset();
    return new Date(now.getTime() - offset * 60 * 1000).toISOString().split('T')[0];
  }

  function populateBirthSelectors() {
    const currentYear = new Date().getFullYear();
    if (birthDay && birthDay.options.length <= 1) {
      for (let d = 1; d <= 31; d++) {
        const val = String(d).padStart(2, '0');
        birthDay.add(new Option(String(d), val));
      }
    }
    if (birthYear && birthYear.options.length <= 1) {
      const maxYear = Math.min(currentYear - 2, 2024);
      for (let y = maxYear; y >= 2008; y--) {
        birthYear.add(new Option(String(y), String(y)));
      }
    }
    if (birthInput) {
      birthInput.max = getTodayLocalIso();
    }
  }

  function birthDetails() {
    if (!birthInput?.value) return null;
    const parts = birthInput.value.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
    const [year, month, day] = parts;
    const now = new Date();
    let age = now.getFullYear() - year;
    if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) {
      age--;
    }
    if (age < 0 || age > 99) return null;
    const date = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
    return { year, month, day, date, ageNum: age, age: age === 1 ? '1 año' : `${age} años` };
  }

  function updateCategoriaUi() {
    if (!categoriaSelect) return;
    const birth = birthDetails();
    const yearRaw = birthYear?.value || (birthInput?.value ? birthInput.value.slice(0, 4) : '');
    const catVal = categoriaSelect.value || '';

    if (categoriaAutoTitle) {
      categoriaAutoTitle.textContent = catVal ? `Categoría ${catVal}` : 'Por asignar';
    }
    if (categoriaAutoMeta) {
      if (birth) {
        categoriaAutoMeta.textContent = (catVal && yearRaw && catVal !== yearRaw)
          ? `Nació el ${birth.date} (${birth.age}) · Cambiada manualmente`
          : `Nació el ${birth.date} · ${birth.age}`;
      } else if (yearRaw) {
        categoriaAutoMeta.textContent = `Año de nacimiento: ${yearRaw}`;
      } else if (catVal) {
        categoriaAutoMeta.textContent = 'Elegida manualmente (sin fecha de nacimiento)';
      } else {
        categoriaAutoMeta.textContent = 'Sin fecha de nacimiento registrada';
      }
    }
    categoriaAutoCard?.classList.toggle('is-detected', Boolean(catVal));
    if (categoriaChipGrid) {
      categoriaChipGrid.hidden = !categoriaPickerOpen;
    }
    if (categoriaChangeBtn) {
      categoriaChangeBtn.textContent = categoriaPickerOpen ? 'Ocultar' : (catVal ? 'Cambiar' : 'Elegir');
      categoriaChangeBtn.setAttribute('aria-expanded', String(categoriaPickerOpen));
    }
    window.inscripcionCatalogo?.sugerir?.();
  }

  function autoSelectCategoriaFromYear(yearNum) {
    if (!categoriaSelect || !Number.isFinite(yearNum)) return;
    if (yearNum >= 2011 && yearNum <= 2023) {
      const yearStr = String(yearNum);
      if ([...categoriaSelect.options].some(opt => opt.value === yearStr)) {
        categoriaSelect.value = yearStr;
        syncChoiceCards('a-categoria');
      }
    }
    updateCategoriaUi();
  }

  function updateDobDisplays() {
    if (!dobPicker) return;
    const vals = {
      day: birthDay?.value ? String(Number(birthDay.value)) : '',
      month: birthMonth?.value ? (MONTH_SHORT[birthMonth.value] || birthMonth.value) : '',
      year: birthYear?.value || ''
    };
    dobTriggers.forEach((btn) => {
      const tab = btn.dataset.dobTab;
      const display = btn.querySelector('[data-dob-display]');
      const valText = vals[tab] || '';
      if (display) display.textContent = valText || 'Elegir';
      btn.classList.toggle('is-filled', Boolean(valText));
    });
  }

  function closeDobPanel() {
    activeDobTab = null;
    if (dobPanel) dobPanel.hidden = true;
    dobTriggers.forEach((btn) => {
      btn.classList.remove('is-active');
      btn.setAttribute('aria-expanded', 'false');
    });
  }

  function renderDobGrid(tab) {
    if (!dobGrid || !dobTitle) return;
    dobGrid.replaceChildren();
    dobGrid.className = 'dob-grid';

    if (tab === 'day') {
      dobTitle.textContent = 'Elige el día';
      dobGrid.classList.add('dob-grid--days');
      const m = Number(birthMonth?.value);
      const y = Number(birthYear?.value);
      const maxDays = (m && y) ? new Date(y, m, 0).getDate() : (m ? new Date(2024, m, 0).getDate() : 31);
      const current = birthDay?.value || '';
      for (let d = 1; d <= maxDays; d++) {
        const val = String(d).padStart(2, '0');
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'dob-chip' + (val === current ? ' is-selected' : '');
        chip.setAttribute('role', 'option');
        chip.setAttribute('aria-selected', String(val === current));
        chip.textContent = String(d);
        chip.addEventListener('click', () => selectDobValue('day', val));
        dobGrid.appendChild(chip);
      }
    } else if (tab === 'month') {
      dobTitle.textContent = 'Elige el mes';
      dobGrid.classList.add('dob-grid--months');
      const current = birthMonth?.value || '';
      MONTH_LIST.forEach(([val, shortLabel, fullLabel]) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'dob-chip' + (val === current ? ' is-selected' : '');
        chip.setAttribute('role', 'option');
        chip.setAttribute('aria-selected', String(val === current));
        chip.setAttribute('aria-label', fullLabel);
        chip.textContent = shortLabel;
        chip.addEventListener('click', () => selectDobValue('month', val));
        dobGrid.appendChild(chip);
      });
    } else if (tab === 'year') {
      dobTitle.textContent = 'Elige el año';
      dobGrid.classList.add('dob-grid--years');
      const current = birthYear?.value || '';
      const years = [...(birthYear?.options || [])].map(o => o.value).filter(Boolean);
      years.forEach((y) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'dob-chip' + (y === current ? ' is-selected' : '');
        chip.setAttribute('role', 'option');
        chip.setAttribute('aria-selected', String(y === current));
        chip.textContent = y;
        chip.addEventListener('click', () => selectDobValue('year', y));
        dobGrid.appendChild(chip);
      });
    }
  }

  function openDobTab(tab) {
    if (!dobPanel) return;
    if (activeDobTab === tab && !dobPanel.hidden) {
      closeDobPanel();
      return;
    }
    activeDobTab = tab;
    dobTriggers.forEach((btn) => {
      const isActive = btn.dataset.dobTab === tab;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-expanded', String(isActive));
    });
    renderDobGrid(tab);
    dobPanel.hidden = false;
    scrollIntoContentView(dobPanel);
  }

  function scrollIntoContentView(el) {
    if (!el || !content || el.hidden) return;
    window.requestAnimationFrame(() => {
      const contentRect = content.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      if (elRect.bottom > contentRect.bottom - 12) {
        const delta = Math.min(elRect.top - contentRect.top - 12, elRect.bottom - contentRect.bottom + 18);
        if (delta > 0) content.scrollBy({ top: delta, behavior: 'smooth' });
      } else if (elRect.top < contentRect.top + 8) {
        content.scrollBy({ top: elRect.top - contentRect.top - 12, behavior: 'smooth' });
      }
    });
  }

  function selectDobValue(tab, value) {
    if (tab === 'day' && birthDay) birthDay.value = value;
    if (tab === 'month' && birthMonth) birthMonth.value = value;
    if (tab === 'year' && birthYear) birthYear.value = value;

    syncBirthInputFromSelectors();
    updateDobDisplays();
    saveDraft();

    if (tab === 'day') {
      if (!birthMonth?.value) openDobTab('month');
      else if (!birthYear?.value) openDobTab('year');
      else closeDobPanel();
    } else if (tab === 'month') {
      if (!birthDay?.value) openDobTab('day');
      else if (!birthYear?.value) openDobTab('year');
      else closeDobPanel();
    } else if (tab === 'year') {
      if (!birthMonth?.value) openDobTab('month');
      else if (!birthDay?.value) openDobTab('day');
      else closeDobPanel();
    }
  }

  function updateBirthHint() {
    if (!birthHint) return;
    const birth = birthDetails();
    if (birth) {
      const catText = (birth.year >= 2011 && birth.year <= 2023)
        ? ` · Categoría: ${birth.year}`
        : '';
      birthHint.textContent = `Edad: ${birth.age}${catText}`;
      birthHint.classList.add('has-age');
    } else {
      birthHint.textContent = 'Selecciona día, mes y año para ver la edad.';
      birthHint.classList.remove('has-age');
    }
  }

  function syncBirthInputFromSelectors() {
    if (!birthDay || !birthMonth || !birthYear || !birthInput) return;
    const dStr = birthDay.value;
    const mStr = birthMonth.value;
    const yStr = birthYear.value;

    if (mStr && yStr) {
      const maxDays = new Date(Number(yStr), Number(mStr), 0).getDate();
      if (dStr && Number(dStr) > maxDays) {
        birthDay.value = String(maxDays).padStart(2, '0');
      }
    }

    if (birthDay.value && mStr && yStr) {
      birthInput.value = `${yStr}-${mStr}-${birthDay.value}`;
      autoSelectCategoriaFromYear(Number(yStr));
    } else {
      birthInput.value = '';
    }
    updateBirthHint();
    updateDobDisplays();
    updateCategoriaUi();
  }

  function syncBirthSelectorsFromInput({ preserveCategoria = false } = {}) {
    if (!birthInput || !birthDay || !birthMonth || !birthYear) return;
    const val = birthInput.value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
      const [y, m, d] = val.split('-');
      if (![...birthYear.options].some(opt => opt.value === y)) {
        birthYear.add(new Option(y, y));
      }
      birthYear.value = y;
      birthMonth.value = m;
      birthDay.value = d;
      if (!preserveCategoria) {
        autoSelectCategoriaFromYear(Number(y));
      }
    } else {
      birthYear.value = '';
      birthMonth.value = '';
      birthDay.value = '';
    }
    updateBirthHint();
    updateDobDisplays();
    updateCategoriaUi();
  }

  function syncChoiceCards(selectId) {
    const select = document.getElementById(selectId);
    const group = form.querySelector(`[data-sync-select="${selectId}"]`);
    if (!select || !group) return;
    const current = select.value;
    group.querySelectorAll('.inscripcion-choice-card').forEach(card => {
      const selected = card.dataset.choiceValue === current;
      card.classList.toggle('is-selected', selected);
      card.setAttribute('aria-checked', String(selected));
    });
  }

  function syncAllChoiceCards() {
    form.querySelectorAll('[data-sync-select]').forEach(group => {
      syncChoiceCards(group.dataset.syncSelect);
    });
  }

  function syncQuickAmountButtons() {
    form.querySelectorAll('[data-quick-target]').forEach(btn => {
      const target = document.getElementById(btn.dataset.quickTarget);
      if (!target) return;
      const targetVal = Number.parseFloat(target.value);
      const btnVal = Number.parseFloat(btn.dataset.quickValue);
      const active = Number.isFinite(targetVal) && Number.isFinite(btnVal) && Math.abs(targetVal - btnVal) < 0.01;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function recalculatePrimerMes() {
    if (!fechaInicioInput || !pagoPrimerMesInput || !pagoMesFijoInput) return;
    if (!fechaInicioInput.value) return;
    if (window.inscripcionCatalogo?.getPromotion()) {
      window.inscripcionCatalogo.applyPromotion();
      updateTotalSummary();
      return;
    }
    const baseDate = new Date(fechaInicioInput.value + 'T12:00:00Z');
    if (Number.isNaN(baseDate.getTime())) return;
    const month = baseDate.getMonth();
    const year = baseDate.getFullYear();
    const lastDay = new Date(year, month + 1, 0).getDate();
    const currentDay = baseDate.getDate();
    const remainingDays = Math.max(1, lastDay - currentDay + 1);

    const parsedTarifa = Number.parseFloat(pagoMesFijoInput.value);
    const tarifaFija = Number.isFinite(parsedTarifa) ? Math.max(0, parsedTarifa) : 80.00;
    const costo = (tarifaFija / lastDay) * remainingDays;
    pagoPrimerMesInput.value = costo.toFixed(2);
    updateTotalSummary();
  }

  function getSuggestedUniformPrice() {
    const tipo = uniformeTipo?.value || 'completo';
    const base = UNIFORM_PRECIO[tipo] ?? 60;
    const multiplier = (uniformeColor?.value === 'ambos') ? 2 : 1;
    return base * multiplier;
  }

  function syncUniformSuggestedPrice({ force = false } = {}) {
    if (!uniformePago || window.inscripcionCatalogo?.getPromotion?.()) return;
    if (force || !uniformePagoManual) {
      uniformePago.value = getSuggestedUniformPrice().toFixed(2);
    }
  }

  function syncUniformColorForPromotion() {
    const promo = window.inscripcionCatalogo?.getPromotion?.() || null;
    const colorButtons = form.querySelectorAll('[data-sync-select="a-uniforme-color"] button');
    if (promo && Array.isArray(promo.uniform_variants) && promo.uniform_variants.length > 0) {
      if (uniformeColor) {
        uniformeColor.value = promo.uniform_variants.length >= 2
          ? 'ambos'
          : (promo.uniform_variants[0] || 'rojo_azul');
      }
      colorButtons.forEach((b) => { b.disabled = true; });
    } else {
      colorButtons.forEach((b) => { b.disabled = false; });
    }
    syncChoiceCards('a-uniforme-color');
  }

  function syncPromoDorsalValues() {
    if (promoTalla && uniformeTalla && document.activeElement !== promoTalla) {
      promoTalla.value = uniformeTalla.value || '';
    }
    if (promoDorsalNombre && uniformeNombre && document.activeElement !== promoDorsalNombre) {
      promoDorsalNombre.value = uniformeNombre.value || '';
    }
    if (promoDorsalNumero && uniformeNumero && document.activeElement !== promoDorsalNumero) {
      promoDorsalNumero.value = uniformeNumero.value || '';
    }
  }

  function updatePromoDorsalBoxVisibility({ keepOpenIfVisible = false } = {}) {
    if (!promoDorsalBox) return;
    const promo = window.inscripcionCatalogo?.getPromotion?.() || null;
    const hasPromoUniform = Boolean(promo && Array.isArray(promo.uniform_variants) && promo.uniform_variants.length > 0);
    if (!hasPromoUniform) {
      promoDorsalBox.hidden = true;
      return;
    }
    if (keepOpenIfVisible && !promoDorsalBox.hidden) return;
    const missingTalla = !(uniformeTalla?.value || '').trim();
    const missingNombre = !(uniformeNombre?.value || '').trim();
    const missingNumero = !(uniformeNumero?.value || '').trim();
    promoDorsalBox.hidden = !(missingTalla || missingNombre || missingNumero);
  }

  function updateUniformeUI() {
    const quiere = uniformeQuiere?.value === 'si';
    if (uniformeDetalle) uniformeDetalle.hidden = !quiere;
    if (uniformeTalla) uniformeTalla.required = quiere;

    const tipo = uniformeTipo?.value || 'completo';
    const necesita = UNIFORM_NECESITA[tipo] || { nombre: false, numero: false };
    if (uniformeNombre) uniformeNombre.required = quiere && necesita.nombre;
    if (uniformeNumero) uniformeNumero.required = quiere && necesita.numero;
    if (uniformeNombreWrap) uniformeNombreWrap.hidden = !necesita.nombre;
    if (uniformeNumeroWrap) uniformeNumeroWrap.hidden = !necesita.numero;

    syncChoiceCards('a-uniforme-quiere');
    syncChoiceCards('a-uniforme-tipo');
    syncChoiceCards('a-uniforme-color');
    syncChoiceCards('a-uniforme-talla');
    syncPromoDorsalValues();
    updateTotalSummary();
    if (quiere && step === 3 && dialog.open) {
      scrollIntoContentView(uniformeDetalle);
    }
  }

  function parseAmount(el) {
    const num = Number.parseFloat(el?.value);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }

  function getExpectedTotal() {
    const mat = parseAmount(pagoMatInput);
    const mes = parseAmount(pagoPrimerMesInput);
    const uni = (uniformeQuiere?.value === 'si') ? parseAmount(uniformePago) : 0;
    return Math.round((mat + mes + uni) * 100) / 100;
  }

  function syncPaidPresetButtons(total, pagadoHoy) {
    const half = Math.round((total / 2) * 100) / 100;
    paidPresetBtns.forEach((btn) => {
      const preset = btn.dataset.paidPreset;
      let active = false;
      if (preset === 'full') active = Math.abs(pagadoHoy - total) < 0.01;
      else if (preset === 'half') active = total > 0 && Math.abs(pagadoHoy - half) < 0.01 && Math.abs(pagadoHoy - total) >= 0.01;
      else if (preset === 'zero') active = total > 0 && Math.abs(pagadoHoy) < 0.01;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function updateBalanceDisplay(total = getExpectedTotal()) {
    if (!pagadoHoyInput) return;
    const raw = String(pagadoHoyInput.value ?? '').trim();
    const parsed = raw === '' ? 0 : Number.parseFloat(raw);
    const pagadoHoy = Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100) / 100) : 0;
    const saldoPendiente = Math.max(0, Math.round((total - pagadoHoy) * 100) / 100);
    const exceedsTotal = Number.isFinite(parsed) && (parsed - total > 0.009);

    if (resumenPagadoHoyEl) resumenPagadoHoyEl.textContent = `S/ ${pagadoHoy.toFixed(2)}`;
    if (saldoPendienteEl) saldoPendienteEl.textContent = `S/ ${saldoPendiente.toFixed(2)}`;
    if (saldoHintEl) {
      if (exceedsTotal) {
        saldoHintEl.textContent = `El pago recibido hoy no puede superar el total (S/ ${total.toFixed(2)}).`;
      } else if (total === 0) {
        saldoHintEl.textContent = 'Inscripción sin costo inicial.';
      } else if (saldoPendiente > 0) {
        saldoHintEl.textContent = 'Este saldo quedará registrado como deuda pendiente en Cobranzas.';
      } else {
        saldoHintEl.textContent = 'Pago completo al día, sin saldo pendiente.';
      }
    }
    if (balanceBox) {
      balanceBox.classList.toggle('has-debt', saldoPendiente > 0 && !exceedsTotal);
      balanceBox.classList.toggle('is-paid-full', saldoPendiente === 0 && !exceedsTotal);
      balanceBox.classList.toggle('has-error', exceedsTotal);
    }
    if (deudaNotaWrap) {
      deudaNotaWrap.hidden = saldoPendiente <= 0;
    }
    syncPaidPresetButtons(total, pagadoHoy);
  }

  function updateTotalSummary({ syncPaid = true } = {}) {
    const mat = parseAmount(pagoMatInput);
    const mes = parseAmount(pagoPrimerMesInput);
    const uni = (uniformeQuiere?.value === 'si') ? parseAmount(uniformePago) : 0;
    const total = Math.round((mat + mes + uni) * 100) / 100;

    const matEl = document.getElementById('inscripcion-total-mat');
    const mesEl = document.getElementById('inscripcion-total-mes');
    const uniEl = document.getElementById('inscripcion-total-uni');
    const hoyEl = document.getElementById('inscripcion-total-hoy');

    if (matEl) matEl.textContent = `S/ ${mat.toFixed(2)}`;
    if (mesEl) mesEl.textContent = `S/ ${mes.toFixed(2)}`;
    if (uniEl) uniEl.textContent = `S/ ${uni.toFixed(2)}`;
    if (hoyEl) hoyEl.textContent = `S/ ${total.toFixed(2)}`;

    if (syncPaid && pagadoHoyInput && document.activeElement !== pagadoHoyInput) {
      const currentPaid = Number.parseFloat(pagadoHoyInput.value);
      const matchesPreviousTotal = Number.isFinite(currentPaid) && Math.abs(currentPaid - lastExpectedTotal) < 0.01;
      if (!pagadoHoyManual || matchesPreviousTotal) {
        pagadoHoyInput.value = total.toFixed(2);
        pagadoHoyManual = false;
        setFieldError(pagadoHoyInput, '');
      }
    }
    lastExpectedTotal = total;
    updateBalanceDisplay(total);
  }

  function setMessage(text = '') {
    if (!message) return;
    message.textContent = text;
    message.hidden = !text;
    if (text) {
      message.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function setFieldError(field, errorText = '') {
    if (!field) return;
    const errEl = document.getElementById(`err-${field.id}`);
    if (errorText) {
      field.setAttribute('aria-invalid', 'true');
      if (errEl) {
        errEl.textContent = errorText;
        errEl.hidden = false;
      }
    } else {
      field.removeAttribute('aria-invalid');
      if (errEl) {
        errEl.textContent = '';
        errEl.hidden = true;
      }
    }
  }

  function clearAllErrors() {
    form.querySelectorAll('input, select, textarea').forEach(el => setFieldError(el, ''));
    setMessage('');
  }

  function isHiddenWithinPanel(field, panel) {
    let el = field;
    while (el && el !== panel) {
      if (el.hidden) return true;
      el = el.parentElement;
    }
    return false;
  }

  function getFieldError(field, panel = null) {
    if (!field) return '';
    if (panel ? isHiddenWithinPanel(field, panel) : field.closest('[hidden]')) return '';
    const val = String(field.value ?? '').trim();

    if (field.id === 'a-nombres') {
      if (!val) return 'Escribe el nombre del niño para poder registrarlo.';
      return '';
    }
    if (field.id === 'a-dni') {
      if (val && !/^\d{8}$/.test(val)) return 'El DNI debe tener exactamente 8 números (o déjalo vacío).';
      return '';
    }
    if (field.id === 'a-telefono' || field.id === 'a-telefono-alternativo') {
      const digits = val.replace(/\D/g, '');
      if (val && (digits.length < 7 || digits.length > 15)) {
        return 'Ingresa un teléfono válido de 7 a 15 dígitos (o déjalo vacío).';
      }
      return '';
    }
    if (field.id === 'a-uniforme-talla') {
      if ((uniformeQuiere?.value === 'si') && !val) return 'Elige la talla del uniforme.';
      return '';
    }
    if (field.id === 'a-uniforme-nombre') {
      if (field.required && !val) return 'Escribe el nombre que irá en el polo.';
      return '';
    }
    if (field.id === 'a-uniforme-numero') {
      if (field.required && !val) return 'Escribe el número del dorsal (0 a 99).';
      if (val) {
        const n = Number(val);
        if (!Number.isInteger(n) || n < 0 || n > 99) return 'El número del dorsal debe estar entre 0 y 99.';
      }
      return '';
    }
    if (field.id === 'a-promo-talla') {
      if (window.inscripcionCatalogo?.getPromotion?.()?.uniform_variants?.length && !val) {
        return 'Elige la talla del uniforme incluido en la promoción.';
      }
      return '';
    }
    if (field.id === 'a-promo-dorsal-nombre') {
      if (window.inscripcionCatalogo?.getPromotion?.()?.uniform_variants?.length && !val) {
        return 'Escribe el nombre que irá en el polo.';
      }
      return '';
    }
    if (field.id === 'a-promo-dorsal-numero') {
      const hasPromoUni = Boolean(window.inscripcionCatalogo?.getPromotion?.()?.uniform_variants?.length);
      if (hasPromoUni && !val) return 'Escribe el número del dorsal (0 a 99).';
      if (val) {
        const n = Number(val);
        if (!Number.isInteger(n) || n < 0 || n > 99) return 'El número del dorsal debe estar entre 0 y 99.';
      }
      return '';
    }
    if (field.id === 'a-pagado-hoy') {
      if (val === '') return 'Ingresa cuánto paga hoy (puede ser 0 si queda pendiente).';
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0) return 'El pago recibido hoy no puede ser negativo.';
      const totalHoy = getExpectedTotal();
      if (n - totalHoy > 0.009) {
        return `El pago recibido hoy no puede superar el total (S/ ${totalHoy.toFixed(2)}).`;
      }
      return '';
    }
    if (['a-pago-mat', 'a-pago-uni', 'a-pago-primer', 'a-pago-mes'].includes(field.id)) {
      if (val === '' && field.required) return 'Ingresa un monto (puede ser 0 si es becado).';
      if (val !== '') {
        const n = Number(val);
        if (!Number.isFinite(n) || n < 0) return 'El monto no puede ser negativo.';
      }
      return '';
    }
    if (field.id === 'a-fecha-inicio' && !val) {
      return 'Elige la fecha de inicio.';
    }
    return '';
  }

  function summary() {
    const value = (id) => (document.getElementById(id)?.value || '').trim();
    const choice = (id) => {
      const select = document.getElementById(id);
      return select && select.value ? select.selectedOptions[0].textContent.trim() : '';
    };
    const fullName = [value('a-nombres'), value('a-apellidos')].filter(Boolean).join(' ');
    document.getElementById('inscripcion-resumen-alumno').textContent =
      [fullName || 'Sin nombre', value('a-dni') && 'DNI ' + value('a-dni')].filter(Boolean).join(' · ');
    document.getElementById('inscripcion-resumen-foto').textContent = window.inscripcionFoto?.hasPhoto() ? 'Lista para guardar' : 'Sin foto (opcional)';
    const birth = birthDetails();
    document.getElementById('inscripcion-resumen-nacimiento').textContent =
      birth ? `${birth.date} · ${birth.age}` : 'Sin completar';
    document.getElementById('inscripcion-resumen-apoderado').textContent =
      [value('a-apoderado'), value('a-telefono'), value('a-telefono-alternativo') && 'Alt. ' + value('a-telefono-alternativo')].filter(Boolean).join(' · ') || 'Sin completar';
    document.getElementById('inscripcion-resumen-observacion').textContent = value('a-observacion') || 'Sin completar';
    document.getElementById('inscripcion-resumen-deporte').textContent = [
      choice('a-sede'),
      choice('a-categoria') && 'Categoría ' + choice('a-categoria'),
      choice('a-horario'),
      choice('a-turno'),
      choice('a-grupo')
    ].filter(Boolean).join(' · ') || 'Por asignar';
    const quiere = uniformeQuiere?.value === 'si';
    const tallaVal = (uniformeTalla?.value || '').trim();
    const colorLabel = UNIFORM_COLOR_LABEL[uniformeColor?.value || 'salmon_granate'] || '';
    const promo = window.inscripcionCatalogo?.getPromotion?.();
    if (promo) {
      const hasUni = Array.isArray(promo.uniform_variants) && promo.uniform_variants.length > 0;
      const singlePromoColor = hasUni ? (UNIFORM_COLOR_LABEL[promo.uniform_variants[0]] || 'Rojo y azul') : '';
      document.getElementById('inscripcion-resumen-uniforme').textContent = hasUni
        ? [
            promo.uniform_variants.length >= 2 ? 'Rojo completo + Salmón completo (incluidos)' : `${singlePromoColor} completo (incluido)`,
            tallaVal && `Talla ${tallaVal}`,
            uniformeNumero?.value && `#${uniformeNumero.value}`,
            uniformeNombre?.value?.trim()
          ].filter(Boolean).join(' · ')
        : 'Sin uniforme';
    } else {
      document.getElementById('inscripcion-resumen-uniforme').textContent = quiere
        ? [
            UNIFORM_LABEL[uniformeTipo?.value] || 'Uniforme',
            colorLabel,
            tallaVal && `Talla ${tallaVal}`,
            uniformeNumero?.value && '#' + uniformeNumero.value,
            uniformeNombre?.value?.trim()
          ].filter(Boolean).join(' · ')
        : 'No';
    }
    updateTotalSummary();
  }

  function computeMaxUnlockedStep() {
    let maxWithData = 0;
    const step1Ids = ['a-apoderado', 'a-telefono', 'a-telefono-alternativo', 'a-observacion'];
    const step2Ids = ['a-sede', 'a-horario', 'a-turno', 'a-grupo'];
    if (step1Ids.some(id => (document.getElementById(id)?.value || '').trim() !== '')) {
      maxWithData = Math.max(maxWithData, 1);
    }
    if (step2Ids.some(id => (document.getElementById(id)?.value || '').trim() !== '')) {
      maxWithData = Math.max(maxWithData, 2);
    }
    if ((uniformeQuiere?.value || 'no') === 'si') {
      maxWithData = Math.max(maxWithData, 3);
    }
    return Math.min(panels.length - 1, Math.max(step, maxReachedStep, maxWithData));
  }

  function renderStep(focus = true) {
    closeDobPanel();
    dialog.classList.remove('is-scrolled');
    if (step !== 0) window.inscripcionFoto?.stop();
    if (step === 2) categoriaPickerOpen = false;
    updateCategoriaUi();
    panels.forEach((panel, index) => { panel.hidden = index !== step; });
    const maxUnlocked = computeMaxUnlockedStep();
    indicators.forEach((indicator, index) => {
      const btn = indicator.querySelector('.inscripcion-step-btn');
      if (index === step) {
        indicator.setAttribute('aria-current', 'step');
      } else {
        indicator.removeAttribute('aria-current');
      }
      indicator.classList.toggle('is-complete', index < step);
      indicator.classList.toggle('is-reachable', index > step && index <= maxUnlocked);
      if (btn) {
        btn.disabled = index > maxUnlocked;
        btn.setAttribute('aria-disabled', String(index > maxUnlocked));
      }
    });
    if (previous) previous.hidden = step === 0;
    if (next) next.hidden = step === panels.length - 1;
    if (submit) submit.hidden = step !== panels.length - 1;
    const countEl = document.getElementById('inscripcion-step-count');
    if (countEl) countEl.textContent = `Paso ${step + 1} de ${panels.length}`;
    if (step === panels.length - 1) {
      syncUniformColorForPromotion();
      syncPromoDorsalValues();
      updatePromoDorsalBoxVisibility();
      summary();
    }
    if (content) content.scrollTop = 0;
    if (focus) {
      const titleEl = panels[step]?.querySelector('.inscripcion-step-title');
      titleEl?.focus({ preventScroll: true });
    }
  }

  function validateStep(index) {
    const panel = panels[index];
    const fields = [...panel.querySelectorAll('input, select, textarea')];
    for (const field of fields) {
      const errText = getFieldError(field, panel);
      if (errText) {
        step = index;
        renderStep(false);
        setFieldError(field, errText);
        setMessage(`Revisa el campo marcado: ${errText}`);
        const visualTarget = field.classList.contains('inscripcion-sr-control')
          ? (field.closest('.form-group') || field)
          : field;
        visualTarget.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (field.classList.contains('inscripcion-sr-control')) {
          const firstCard = panel.querySelector(`[data-sync-select="${field.id}"] .inscripcion-choice-card:not(:disabled)`);
          (firstCard || field).focus();
        } else {
          field.focus();
        }
        return false;
      }
      setFieldError(field, '');
    }
    return true;
  }

  function hasUnsavedData() {
    const nonEmptyIds = [
      'a-nombres', 'a-apellidos', 'a-dni', 'a-fecha-nacimiento',
      'a-apoderado', 'a-telefono', 'a-telefono-alternativo', 'a-observacion',
      'a-sede', 'a-categoria', 'a-horario', 'a-turno', 'a-grupo',
      'a-uniforme-talla', 'a-uniforme-nombre', 'a-uniforme-numero',
      'a-promocion', 'a-deuda-nota'
    ];
    if (window.inscripcionFoto?.hasPhoto()) return true;
    if (nonEmptyIds.some(id => (document.getElementById(id)?.value || '').trim() !== '')) return true;
    if ((uniformeQuiere?.value || 'no') === 'si') return true;
    if ((uniformeColor?.value || 'salmon_granate') !== 'salmon_granate') return true;
    if (pagadoHoyManual) return true;
    if ((document.getElementById('a-pago-mat')?.value || '40.00') !== '40.00') return true;
    if ((document.getElementById('a-pago-mes')?.value || '80.00') !== '80.00') return true;
    if ((document.getElementById('a-metodo')?.value || 'Efectivo') !== 'Efectivo') return true;
    return false;
  }

  function saveDraft() {
    try {
      if (!hasUnsavedData()) {
        localStorage.removeItem(DRAFT_KEY);
        if (draftBanner) draftBanner.hidden = true;
        return;
      }
      const data = { step, maxStep: Math.max(step, maxReachedStep) };
      DRAFT_FIELD_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) data[id] = el.value;
      });
      localStorage.setItem(DRAFT_KEY, JSON.stringify(data));
    } catch {
      // Ignorar errores de almacenamiento privado.
    }
  }

  function clearDraftStorage() {
    try { localStorage.removeItem(DRAFT_KEY); } catch {}
    if (draftBanner) draftBanner.hidden = true;
  }

  function applyDefaultValues({ keepPhoto = false } = {}) {
    closeDobPanel();
    window._activePreinscripcionId = null;
    if (prefillBanner) prefillBanner.hidden = true;
    if (!keepPhoto) window.inscripcionFoto?.reset();
    form.reset();
    uniformePagoManual = false;
    pagadoHoyManual = false;
    if (pagoMatInput) pagoMatInput.value = '40.00';
    if (pagoMesFijoInput) pagoMesFijoInput.value = '80.00';
    if (uniformeQuiere) uniformeQuiere.value = 'no';
    if (uniformeTipo) uniformeTipo.value = 'completo';
    if (uniformeColor) uniformeColor.value = 'salmon_granate';
    if (uniformeTalla) uniformeTalla.value = '';
    if (uniformePago) uniformePago.value = '60.00';
    if (deudaNotaInput) deudaNotaInput.value = '';
    if (promoTalla) promoTalla.value = '';
    if (promoDorsalNombre) promoDorsalNombre.value = '';
    if (promoDorsalNumero) promoDorsalNumero.value = '';
    if (promoDorsalBox) promoDorsalBox.hidden = true;
    if (fechaInicioInput) { fechaInicioInput.value = getTodayLocalIso(); delete fechaInicioInput.dataset.elegida; }
    window.inscripcionCatalogo?.reset();
    const metodoEl = document.getElementById('a-metodo');
    if (metodoEl) metodoEl.value = 'Efectivo';

    categoriaPickerOpen = false;
    syncBirthSelectorsFromInput();
    syncUniformColorForPromotion();
    syncAllChoiceCards();
    updateCategoriaUi();
    updateUniformeUI();
    recalculatePrimerMes();
    syncQuickAmountButtons();
    lastExpectedTotal = getExpectedTotal();
    updateTotalSummary({ syncPaid: true });
    clearAllErrors();
  }

  function restoreDraftIfPresent() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) {
        applyDefaultValues();
        if (draftBanner) draftBanner.hidden = true;
        step = 0;
        return;
      }
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') {
        applyDefaultValues();
        if (draftBanner) draftBanner.hidden = true;
        step = 0;
        return;
      }

      applyDefaultValues();
      DRAFT_FIELD_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (el && Object.prototype.hasOwnProperty.call(data, id) && data[id] !== undefined) {
          if (id === 'a-sede' && window.adminSedes?.setValue) {
            window.adminSedes.setValue('a-sede', data[id]);
          } else {
            el.value = data[id];
          }
        }
      });

      const promo = window.inscripcionCatalogo?.getPromotion?.();
      uniformePagoManual = Boolean(
        uniformeQuiere?.value === 'si' &&
        !promo &&
        uniformePago &&
        Math.abs(parseAmount(uniformePago) - getSuggestedUniformPrice()) >= 0.01
      );

      const restoredTotal = getExpectedTotal();
      if (pagadoHoyInput && Object.prototype.hasOwnProperty.call(data, 'a-pagado-hoy')) {
        const restoredPaid = Number.parseFloat(data['a-pagado-hoy']);
        pagadoHoyManual = !(Number.isFinite(restoredPaid) && Math.abs(restoredPaid - restoredTotal) < 0.01);
      } else {
        pagadoHoyManual = false;
      }
      lastExpectedTotal = restoredTotal;

      syncBirthSelectorsFromInput({ preserveCategoria: Boolean(data['a-categoria']) });
      syncUniformColorForPromotion();
      syncAllChoiceCards();
      updateCategoriaUi();
      updateUniformeUI();
      syncQuickAmountButtons();
      updateTotalSummary({ syncPaid: !pagadoHoyManual });
      syncPromoDorsalValues();
      updatePromoDorsalBoxVisibility();

      if (hasUnsavedData()) {
        if (draftBanner) draftBanner.hidden = false;
        const savedStep = Number(data.step);
        const savedMax = Number(data.maxStep);
        step = Number.isInteger(savedStep) && savedStep >= 0 && savedStep < panels.length ? savedStep : 0;
        maxReachedStep = Number.isInteger(savedMax) && savedMax >= step && savedMax < panels.length ? savedMax : step;
      } else {
        clearDraftStorage();
        step = 0;
        maxReachedStep = 0;
      }
    } catch {
      applyDefaultValues();
      clearDraftStorage();
      step = 0;
      maxReachedStep = 0;
    }
  }

  function clearBoletaUi() {
    window.inscripcionBoleta?.clear();
    if (boletaWrapEl) boletaWrapEl.hidden = true;
    if (boletaPreviewEl) boletaPreviewEl.removeAttribute('src');
    if (boletaHintEl) boletaHintEl.hidden = true;
    if (boletaShareBtn) boletaShareBtn.hidden = true;
    if (boletaCopyImgBtn) boletaCopyImgBtn.hidden = true;
    if (boletaCopyTextBtn) boletaCopyTextBtn.hidden = true;
    if (boletaDownloadBtn) boletaDownloadBtn.hidden = true;
  }

  function showFormView() {
    clearBoletaUi();
    if (successSection) successSection.hidden = true;
    form.hidden = false;
    if (closeConfirm) closeConfirm.hidden = true;
  }

  function showSuccessView(result) {
    form.hidden = true;
    dialog.classList.remove('is-scrolled');
    if (draftBanner) draftBanner.hidden = true;
    if (closeConfirm) closeConfirm.hidden = true;
    if (!successSection) return;

    const totalEsperado = Number(result?.totalEsperado ?? result?.totalPagado ?? 0);
    const pagadoHoy = Number(result?.pagadoHoy ?? result?.totalPagado ?? 0);
    const saldoPendiente = Math.max(0, Number(result?.saldoPendiente ?? (totalEsperado - pagadoHoy)));
    const metodo = result?.metodo || 'Efectivo';
    if (successNameEl) successNameEl.textContent = result?.nombre || 'Alumno registrado';
    if (successPaymentEl) {
      if (saldoPendiente > 0) {
        successPaymentEl.textContent =
          `Total: S/ ${totalEsperado.toFixed(2)} · Pagado hoy: S/ ${pagadoHoy.toFixed(2)} (${metodo}) · Saldo pendiente: S/ ${saldoPendiente.toFixed(2)}`;
      } else if (pagadoHoy > 0) {
        successPaymentEl.textContent = `Pago registrado: S/ ${pagadoHoy.toFixed(2)} (${metodo})`;
      } else {
        successPaymentEl.textContent = 'Inscripción guardada sin cobro inicial.';
      }
    }

    const hasShareMessage = Boolean(result?.whatsappText || result?.portalUrl);
    if (boletaCopyTextBtn) boletaCopyTextBtn.hidden = !hasShareMessage;

    if (successWaEl && successNoPhoneEl) {
      if (result?.whatsappUrl) {
        successWaEl.href = result.whatsappUrl;
        successWaEl.hidden = false;
        successNoPhoneEl.hidden = true;
        if (boletaHintEl) {
          boletaHintEl.textContent = 'El botón azul copia la imagen al portapapeles y abre el chat listo para pegar (Ctrl+V). En celular también puedes usar el botón verde.';
          boletaHintEl.hidden = false;
        }
      } else {
        successWaEl.href = '#';
        successWaEl.hidden = true;
        successNoPhoneEl.hidden = false;
        if (boletaHintEl) boletaHintEl.hidden = true;
      }
    }

    if (window.inscripcionBoleta?.generate) {
      window.inscripcionBoleta.generate(result).then((boleta) => {
        if (!boleta?.dataUrl || successSection.hidden) return;
        if (boleta.shareText && successWaEl && result?.whatsappUrl) {
          try {
            const waUrl = new URL(result.whatsappUrl);
            waUrl.searchParams.set('text', boleta.shareText);
            successWaEl.href = waUrl.href;
          } catch {}
        }
        if (boletaPreviewEl) boletaPreviewEl.src = boleta.dataUrl;
        if (boletaWrapEl) boletaWrapEl.hidden = false;
        if (boletaDownloadBtn) boletaDownloadBtn.hidden = false;
        if (boletaCopyImgBtn) boletaCopyImgBtn.hidden = false;
        const canShare = window.inscripcionBoleta.canShareFile();
        if (boletaShareBtn) {
          boletaShareBtn.hidden = !canShare;
        }
        const waLabel = successWaEl?.querySelector('span');
        if (waLabel) {
          waLabel.textContent = 'Abrir chat del apoderado (copia imagen + texto)';
        }
      }).catch((err) => {
        console.warn('No se pudo generar vista previa de boleta:', err);
      });
    }

    successSection.hidden = false;
    successWaEl && !successWaEl.hidden
      ? successWaEl.focus({ preventScroll: true })
      : successAnotherBtn?.focus({ preventScroll: true });
  }

  function openInscripcionDialog(triggerEl) {
    if (triggerEl) lastLauncher = triggerEl;
    if (dialog.open) return;
    window._activePreinscripcionId = null;
    if (prefillBanner) prefillBanner.hidden = true;
    populateBirthSelectors();
    showFormView();
    restoreDraftIfPresent();
    // Una fecha distinta de hoy en el borrador fue elegida a propósito.
    if (fechaInicioInput && fechaInicioInput.value !== getTodayLocalIso()) fechaInicioInput.dataset.elegida = '1';
    window.inscripcionCatalogo?.renderEmpieza();
    dialog.showModal();
    document.documentElement.classList.add('inscripcion-open');
    syncMobileViewport();
    window.inscripcionCatalogo?.load().then(() => {
      const plan = document.getElementById('a-promocion');
      if (plan?.value) plan.dispatchEvent(new Event('change'));
    }).catch(() => setMessage('No se pudieron cargar los grupos y promociones. Cierra y vuelve a abrir la inscripción.'));
    window.adminSedes?.load(true)?.then(() => {
      try {
        const raw = localStorage.getItem(DRAFT_KEY);
        if (raw) {
          const data = JSON.parse(raw);
          if (data?.['a-sede']) window.adminSedes.setValue('a-sede', data['a-sede']);
        }
      } catch {}
    });
    renderStep();
  }

  function openInscripcionWithPrefill(pre) {
    if (!pre || dialog.open) return;
    populateBirthSelectors();
    showFormView();
    applyDefaultValues({ keepPhoto: false });
    window._activePreinscripcionId = pre.id || null;
    if (draftBanner) draftBanner.hidden = true;
    if (prefillBanner) {
      if (prefillText) {
        prefillText.textContent = `Solicitud ${pre.codigo || ''} cargada. Verifica con el DNI y confirma el pago en el paso 5.`;
      }
      prefillBanner.hidden = false;
    }

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el && val !== undefined && val !== null) el.value = String(val);
    };
    setVal('a-nombres', pre.first_names || '');
    setVal('a-apellidos', pre.last_names || '');
    setVal('a-dni', pre.dni || '');
    setVal('a-fecha-nacimiento', pre.fecha_nacimiento ? String(pre.fecha_nacimiento).slice(0, 10) : '');
    setVal('a-apoderado', pre.parent_name || '');
    setVal('a-telefono', pre.parent_phone || '');
    setVal('a-telefono-alternativo', pre.parent_phone_secondary || '');
    setVal('a-observacion', pre.notes || '');

    syncBirthSelectorsFromInput({ preserveCategoria: Boolean(pre.categoria) });
    if (pre.categoria) setVal('a-categoria', pre.categoria);

    const uniWants = pre.uniform_wants ? 'si' : 'no';
    setVal('a-uniforme-quiere', uniWants);
    setVal('a-uniforme-color', pre.uniform_color || 'salmon_granate');
    setVal('a-uniforme-talla', pre.uniform_size || '');
    setVal('a-uniforme-tipo', pre.uniform_type || 'completo');
    setVal('a-uniforme-nombre', pre.uniform_dorsal_name || '');
    setVal('a-uniforme-numero', pre.uniform_dorsal_number != null ? String(pre.uniform_dorsal_number) : '');

    step = 0;
    maxReachedStep = panels.length - 1;
    dialog.showModal();
    document.documentElement.classList.add('inscripcion-open');
    syncMobileViewport();

    Promise.allSettled([
      window.inscripcionCatalogo?.load?.(),
      window.adminSedes?.load?.(true)
    ]).then(() => {
      if (pre.sede) {
        if (window.adminSedes?.setValue) window.adminSedes.setValue('a-sede', pre.sede);
        else setVal('a-sede', pre.sede);
        document.getElementById('a-sede')?.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (pre.horario) {
        setVal('a-horario', pre.horario);
        document.getElementById('a-horario')?.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (pre.turno) {
        setVal('a-turno', pre.turno);
        document.getElementById('a-turno')?.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (pre.grupo) {
        setVal('a-grupo', pre.grupo);
        document.getElementById('a-grupo')?.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (pre.promotion_id) {
        const promoEl = document.getElementById('a-promocion');
        if (promoEl && [...promoEl.options].some(o => o.value === pre.promotion_id)) {
          promoEl.value = pre.promotion_id;
          promoEl.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          showToast('El plan que pidió la familia ya no se ofrece. Puedes extenderlo en «Planes».', 'error');
        }
      }
      syncUniformColorForPromotion();
      if (!window.inscripcionCatalogo?.getPromotion?.()) {
        syncUniformSuggestedPrice();
      }
      syncAllChoiceCards();
      updateCategoriaUi();
      updateUniformeUI();
      syncQuickAmountButtons();
      updateTotalSummary({ syncPaid: true });
      syncPromoDorsalValues();
      updatePromoDorsalBoxVisibility();
      summary();
      renderStep(false);
    });
  }
  window.openInscripcionWithPrefill = openInscripcionWithPrefill;

  function attemptCloseDialog(event) {
    if (saving) {
      event?.preventDefault();
      return;
    }
    if (window.inscripcionFoto?.isSheetOpen?.()) {
      event?.preventDefault();
      window.inscripcionFoto.closeSheet();
      return;
    }
    if (successSection && !successSection.hidden) {
      return dialog.close();
    }
    if (hasUnsavedData()) {
      event?.preventDefault();
      if (closeConfirm) {
        closeConfirm.hidden = false;
        confirmStayBtn?.focus();
      }
      return;
    }
    dialog.close();
  }

  function advance() {
    if (saving || !validateStep(step)) return;
    if (step === 0 && window.inscripcionFoto?.validate() === false) return;
    setMessage();
    step = Math.min(step + 1, panels.length - 1);
    maxReachedStep = Math.max(maxReachedStep, step);
    saveDraft();
    renderStep();
  }

  // Inicialización de selectores de nacimiento y fecha inicio
  populateBirthSelectors();
  if (fechaInicioInput && !fechaInicioInput.value) {
    fechaInicioInput.value = getTodayLocalIso();
  }
  syncBirthSelectorsFromInput();
  syncAllChoiceCards();
  updateCategoriaUi();
  updateUniformeUI();
  recalculatePrimerMes();
  syncQuickAmountButtons();
  updateTotalSummary();

  // Eventos de apertura/cierre
  launchers.forEach(btn => {
    btn.addEventListener('click', () => openInscripcionDialog(btn));
  });
  close?.addEventListener('click', () => attemptCloseDialog());
  closeCompact?.addEventListener('click', () => attemptCloseDialog());
  closeConfirm?.addEventListener('click', (event) => {
    if (event.target === closeConfirm) closeConfirm.hidden = true;
  });
  content?.addEventListener('scroll', syncScrollCollapse, { passive: true });
  dialog.addEventListener('cancel', (event) => attemptCloseDialog(event));
  dialog.addEventListener('close', () => {
    window.clearTimeout(keyboardScrollTimer);
    document.documentElement.classList.remove('inscripcion-open');
    document.body.classList.remove('is-keyboard-open');
    dialog.classList.remove('is-keyboard-open', 'is-scrolled');
    dialog.style.removeProperty('--inscripcion-vh');
    if (closeConfirm) closeConfirm.hidden = true;
    lastLauncher?.focus({ preventScroll: true });
  });

  window.visualViewport?.addEventListener('resize', syncMobileViewport);
  window.addEventListener('resize', syncMobileViewport);
  document.addEventListener('focusin', (event) => {
    const target = event.target;
    if (isTextInput(target)) {
      syncMobileViewport();
      if (window.innerWidth <= 640 && dialog.open && content?.contains(target)) {
        window.clearTimeout(keyboardScrollTimer);
        keyboardScrollTimer = window.setTimeout(() => {
          syncMobileViewport();
          const fieldRect = target.getBoundingClientRect();
          const contentRect = content.getBoundingClientRect();
          if (fieldRect.top < contentRect.top + 8 || fieldRect.bottom > contentRect.bottom - 12) {
            target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }
        }, 120);
      }
    }
  });
  document.addEventListener('focusout', () => {
    // Esperar a que termine el tap/click en otro botón antes de restaurar el alto completo (evita desplazamiento bajo el dedo).
    window.setTimeout(syncMobileViewport, 180);
  });

  confirmStayBtn?.addEventListener('click', () => {
    if (closeConfirm) closeConfirm.hidden = true;
  });
  confirmSaveCloseBtn?.addEventListener('click', () => {
    saveDraft();
    if (closeConfirm) closeConfirm.hidden = true;
    dialog.close();
  });
  confirmDiscardBtn?.addEventListener('click', () => {
    clearDraftStorage();
    applyDefaultValues();
    step = 0;
    maxReachedStep = 0;
    if (closeConfirm) closeConfirm.hidden = true;
    dialog.close();
  });
  clearDraftBtn?.addEventListener('click', () => {
    clearDraftStorage();
    applyDefaultValues();
    step = 0;
    maxReachedStep = 0;
    renderStep();
    document.getElementById('a-nombres')?.focus();
  });

  // Navegación entre pasos (atrás y adelante en pasos ya cargados)
  previous?.addEventListener('click', () => {
    if (saving) return;
    setMessage();
    step = Math.max(0, step - 1);
    saveDraft();
    renderStep();
  });
  next?.addEventListener('click', advance);

  stepButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      if (saving) return;
      const targetStep = Number(btn.dataset.stepJump);
      if (!Number.isInteger(targetStep) || targetStep === step) return;
      const maxUnlocked = computeMaxUnlockedStep();
      if (targetStep > maxUnlocked) return;
      if (targetStep > step) {
        for (let i = step; i < targetStep; i++) {
          if (!validateStep(i)) return;
          if (i === 0 && window.inscripcionFoto?.validate() === false) return;
        }
      }
      setMessage();
      step = targetStep;
      maxReachedStep = Math.max(maxReachedStep, step);
      saveDraft();
      renderStep();
    });
  });

  // Sincronización de fecha de nacimiento en doble vía + selector inline
  dobTriggers.forEach(btn => {
    btn.addEventListener('click', () => openDobTab(btn.dataset.dobTab));
  });
  dobClearBtn?.addEventListener('click', () => {
    if (birthDay) birthDay.value = '';
    if (birthMonth) birthMonth.value = '';
    if (birthYear) birthYear.value = '';
    syncBirthInputFromSelectors();
    updateDobDisplays();
    saveDraft();
    closeDobPanel();
  });
  dobDoneBtn?.addEventListener('click', closeDobPanel);

  [birthDay, birthMonth, birthYear].forEach(sel => {
    sel?.addEventListener('change', () => {
      syncBirthInputFromSelectors();
      updateDobDisplays();
      saveDraft();
    });
  });
  birthInput?.addEventListener('input', () => {
    syncBirthSelectorsFromInput();
    saveDraft();
  });
  birthInput?.addEventListener('change', () => {
    syncBirthSelectorsFromInput();
    saveDraft();
  });

  categoriaChangeBtn?.addEventListener('click', () => {
    categoriaPickerOpen = !categoriaPickerOpen;
    updateCategoriaUi();
    if (categoriaPickerOpen) {
      setTimeout(() => categoriaChipGrid?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
    }
  });

  // Sincronización de tarjetas visuales <-> selects reales
  form.addEventListener('click', (event) => {
      const card = event.target.closest('[data-sync-select] .inscripcion-choice-card');
      if (!card || card.disabled) return;
      const group = card.closest('[data-sync-select]');
      const select = document.getElementById(group.dataset.syncSelect);
      if (!select) return;
      select.value = card.dataset.choiceValue ?? '';
      select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  form.querySelectorAll('[data-sync-select]').forEach(group => {
    const select = document.getElementById(group.dataset.syncSelect);
    select?.addEventListener('change', () => {
      syncChoiceCards(select.id);
      if (select.id === 'a-categoria') {
        categoriaPickerOpen = false;
        updateCategoriaUi();
      }
      if (['a-uniforme-quiere', 'a-uniforme-tipo', 'a-uniforme-color', 'a-uniforme-talla'].includes(select.id)) {
        if (select.id === 'a-uniforme-quiere' && select.value === 'si') {
          syncUniformSuggestedPrice();
        }
        if (select.id === 'a-uniforme-talla') {
          setFieldError(uniformeTalla, '');
          setFieldError(promoTalla, '');
        }
        updateUniformeUI();
      }
      saveDraft();
    });
  });

  // Botones rápidos de montos
  form.querySelectorAll('[data-quick-target]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.quickTarget);
      if (!target) return;
      target.value = btn.dataset.quickValue;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      syncQuickAmountButtons();
      updateTotalSummary();
      saveDraft();
    });
  });

  // Botones rápidos de pago recibido hoy vs saldo pendiente
  paidPresetBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      if (!pagadoHoyInput) return;
      const total = getExpectedTotal();
      const preset = btn.dataset.paidPreset;
      let nextVal = total;
      if (preset === 'half') nextVal = Math.round((total / 2) * 100) / 100;
      else if (preset === 'zero') nextVal = 0;

      pagadoHoyInput.value = nextVal.toFixed(2);
      pagadoHoyManual = Math.abs(nextVal - total) >= 0.01;
      setFieldError(pagadoHoyInput, '');
      setMessage('');
      updateBalanceDisplay(total);
      saveDraft();
    });
  });

  pagadoHoyInput?.addEventListener('input', () => {
    const total = getExpectedTotal();
    const raw = String(pagadoHoyInput.value ?? '').trim();
    const parsed = Number.parseFloat(raw);
    pagadoHoyManual = !(raw !== '' && Number.isFinite(parsed) && Math.abs(parsed - total) < 0.01);
    updateBalanceDisplay(total);
    saveDraft();
  });

  // Cálculos de pagos y uniforme
  fechaInicioInput?.addEventListener('change', () => { recalculatePrimerMes(); saveDraft(); });
  pagoMesFijoInput?.addEventListener('input', () => { recalculatePrimerMes(); syncQuickAmountButtons(); saveDraft(); });
  pagoMatInput?.addEventListener('input', () => { syncQuickAmountButtons(); updateTotalSummary(); saveDraft(); });
  pagoPrimerMesInput?.addEventListener('input', () => { updateTotalSummary(); saveDraft(); });
  uniformePago?.addEventListener('input', () => {
    uniformePagoManual = true;
    updateTotalSummary();
    saveDraft();
  });
  uniformeTipo?.addEventListener('change', () => {
    syncUniformSuggestedPrice();
    updateUniformeUI();
    saveDraft();
  });
  uniformeColor?.addEventListener('change', () => {
    syncUniformSuggestedPrice();
    updateUniformeUI();
    saveDraft();
  });

  // Sincronización bidireccional entre Paso 4 (Uniforme) y Paso 5 (Promoción con uniforme)
  uniformeNombre?.addEventListener('input', () => {
    if (promoDorsalNombre && document.activeElement !== promoDorsalNombre) {
      promoDorsalNombre.value = uniformeNombre.value;
      setFieldError(promoDorsalNombre, '');
    }
  });
  uniformeNumero?.addEventListener('input', () => {
    if (promoDorsalNumero && document.activeElement !== promoDorsalNumero) {
      promoDorsalNumero.value = uniformeNumero.value;
      setFieldError(promoDorsalNumero, '');
    }
  });
  promoTalla?.addEventListener('change', () => {
    if (uniformeTalla) {
      uniformeTalla.value = promoTalla.value;
      syncChoiceCards('a-uniforme-talla');
      setFieldError(uniformeTalla, '');
    }
    setFieldError(promoTalla, '');
    if (step === panels.length - 1) summary();
    saveDraft();
  });
  promoDorsalNombre?.addEventListener('input', () => {
    if (uniformeNombre) {
      uniformeNombre.value = promoDorsalNombre.value;
      setFieldError(uniformeNombre, '');
    }
    setFieldError(promoDorsalNombre, '');
    if (step === panels.length - 1) summary();
    saveDraft();
  });
  promoDorsalNumero?.addEventListener('input', () => {
    if (uniformeNumero) {
      uniformeNumero.value = promoDorsalNumero.value;
      setFieldError(uniformeNumero, '');
    }
    setFieldError(promoDorsalNumero, '');
    if (step === panels.length - 1) summary();
    saveDraft();
  });
  document.getElementById('empieza-cambiar')?.addEventListener('click', () => {
    if (saving) return;
    setMessage();
    step = 2;
    renderStep();
    scrollIntoContentView(document.getElementById('empieza-calendario'));
  });
  gotoUniformeBtn?.addEventListener('click', () => {
    if (saving) return;
    setMessage();
    step = 3;
    maxReachedStep = Math.max(maxReachedStep, 3);
    renderStep();
    if (uniformeDetalle && !uniformeDetalle.hidden) {
      scrollIntoContentView(uniformeDetalle);
    }
  });

  // Validación en tiempo real y en blur (sin burbujas nativas)
  form.addEventListener('input', (event) => {
    if (event.target.matches('input, select, textarea')) {
      setFieldError(event.target, '');
      setMessage('');
      saveDraft();
    }
  });
  form.addEventListener('change', (event) => {
    if (event.target.matches('input, select, textarea')) {
      setFieldError(event.target, '');
      setMessage('');
      saveDraft();
    }
  });
  form.addEventListener('focusout', (event) => {
    const field = event.target;
    if (!field.matches('input, select, textarea')) return;
    if (field.id === 'a-nombres' && !field.value.trim()) return;
    const errText = getFieldError(field);
    setFieldError(field, errText);
  });

  // Pantalla de éxito: acciones
  successWaEl?.addEventListener('click', async (event) => {
    event.preventDefault();
    const href = successWaEl.href;
    if (!href || href === '#') return;
    let copied = false;
    try {
      copied = Boolean(await window.inscripcionBoleta?.copyImage?.());
    } catch {}
    if (!copied) {
      window.inscripcionBoleta?.download?.();
    }
    if (typeof window.openExternalUrl === 'function') window.openExternalUrl(href);
    else window.open(href, '_blank', 'noopener,noreferrer');
    window.showToast?.(
      copied
        ? 'Imagen copiada. En WhatsApp presiona Ctrl+V (o Pegar) y envía.'
        : 'No se pudo copiar al portapapeles: descargamos el PNG para adjuntarlo.'
    );
    if (boletaHintEl) {
      boletaHintEl.textContent = copied
        ? 'Imagen copiada al portapapeles. En WhatsApp presiona Ctrl+V (o Pegar) y envía.'
        : 'Boleta descargada. Adjunta el PNG en el chat del apoderado y envía el mensaje con su portal.';
      boletaHintEl.hidden = false;
    }
  });
  boletaDownloadBtn?.addEventListener('click', () => {
    window.inscripcionBoleta?.download();
  });
  boletaCopyImgBtn?.addEventListener('click', async () => {
    const ok = await window.inscripcionBoleta?.copyImage();
    if (ok) {
      window.showToast?.('Imagen de boleta copiada. Pégala en WhatsApp.');
      if (boletaHintEl) {
        boletaHintEl.textContent = 'Imagen copiada al portapapeles. Pégala directo en WhatsApp.';
        boletaHintEl.hidden = false;
      }
    } else {
      window.inscripcionBoleta?.download();
      window.showToast?.('Tu navegador no permite copiar imágenes: descargamos el PNG para adjuntarlo.');
    }
  });
  boletaCopyTextBtn?.addEventListener('click', async () => {
    const ok = await window.inscripcionBoleta?.copyText();
    window.showToast?.(ok ? 'Mensaje y link del portal copiados.' : 'No se pudo copiar automáticamente.', ok ? 'ok' : 'error');
  });
  boletaShareBtn?.addEventListener('click', async () => {
    const res = await window.inscripcionBoleta?.share();
    if (res?.ok) {
      window.showToast?.(
        res.copiedText
          ? 'Boleta compartida. El mensaje con el portal también quedó copiado.'
          : 'Boleta compartida.'
      );
      if (boletaHintEl) {
        boletaHintEl.textContent = res.copiedText
          ? 'Si WhatsApp solo envió la imagen sin texto, toca pegar en el chat para enviar el mensaje y link del portal.'
          : 'Imagen de boleta compartida correctamente.';
        boletaHintEl.hidden = false;
      }
    } else if (!res?.cancelled) {
      window.showToast?.('No se pudo abrir el menú de compartir. Puedes usar Copiar o Descargar PNG.', 'error');
    }
  });
  successAnotherBtn?.addEventListener('click', () => {
    clearBoletaUi();
    applyDefaultValues();
    clearDraftStorage();
    step = 0;
    showFormView();
    renderStep(false);
    document.getElementById('a-nombres')?.focus();
  });
  successListBtn?.addEventListener('click', () => {
    dialog.close();
    if (typeof window.goTo === 'function') {
      window.goTo('alumnos');
    }
  });

  form.addEventListener('jr:plan-change', () => {
    syncUniformColorForPromotion();
    if (!window.inscripcionCatalogo?.getPromotion?.()) {
      syncUniformSuggestedPrice();
    }
    updateUniformeUI();
    updateTotalSummary();
    syncQuickAmountButtons();
    updatePromoDorsalBoxVisibility({ keepOpenIfVisible: step === panels.length - 1 });
    if (step === panels.length - 1) summary();
    saveDraft();
  });

  // Envío final
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    if (step < panels.length - 1) {
      advance();
      return;
    }
    if (promoDorsalBox && !promoDorsalBox.hidden && !validateStep(step)) return;
    for (let index = 0; index < panels.length; index++) {
      if (!validateStep(index)) return;
    }

    if (window.inscripcionFoto?.validate() === false) {
      step = 0;
      renderStep();
      return;
    }
    window.inscripcionFoto?.stop();
    saving = true;
    setMessage();
    form.setAttribute('aria-busy', 'true');
    const controls = [...form.querySelectorAll('input, select, textarea, button'), close, closeCompact].filter(Boolean);
    const prevDisabled = new Map(controls.map((control) => [control, control.disabled]));
    controls.forEach((control) => { control.disabled = true; });
    submit.textContent = 'Guardando alumno…';

    try {
      const created = await window.crearAlumno();
      if (created === true) {
        const result = window._lastInscripcionResult || {};
        result.photoDataUrl = window.inscripcionFoto?.getPhotoDataUrl?.() || '';
        const photoResult = await window.inscripcionFoto?.save(result.studentId);
        if (window._activePreinscripcionId) {
          await window.completeApprovedPreinscripcion?.(window._activePreinscripcionId, result.studentId);
          window._activePreinscripcionId = null;
        }
        if (prefillBanner) prefillBanner.hidden = true;
        clearDraftStorage();
        applyDefaultValues({ keepPhoto: true });
        step = 0;
        maxReachedStep = 0;
        showSuccessView(result);
        if (photoResult) window.inscripcionFoto.showResult(photoResult);
      } else {
        setMessage(
          window._lastInscripcionError ||
          document.getElementById('toast')?.textContent ||
          'No se pudo completar el registro. Tus datos se conservan.'
        );
      }
    } catch (error) {
      console.error(error);
      setMessage(
        error?.message ||
        window._lastInscripcionError ||
        'No se pudo completar el registro. Tus datos se conservan.'
      );
    } finally {
      saving = false;
      controls.forEach((control) => { control.disabled = Boolean(prevDisabled.get(control)); });
      form.removeAttribute('aria-busy');
      submit.textContent = 'Guardar e inscribir';
    }
  });
})();
