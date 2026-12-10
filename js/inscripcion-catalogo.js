// Catálogos operativos de Supabase. Las fechas comerciales usan America/Lima.
(() => {
  const el = (id) => document.getElementById(id);
  const form = el('inscripcion-form');
  if (!form) return;
  let groups = [], promotions = [], loaded = false;
  const dayLabels = { LXS: 'Lunes, miércoles y sábado', MJS: 'Martes, jueves y sábado', LMV: 'Lunes, miércoles y viernes' };
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const promotion = () => promotions.find((p) => p.id === el('a-promocion').value && p.available_from <= today() && p.available_until >= today()) || null;
  const group = () => groups.find((g) => g.sede_nombre === el('a-sede').value && g.code === el('a-grupo').value && g.day_pattern === el('a-horario').value) || null;
  function syncCards(id) {
    form.querySelectorAll(`[data-sync-select="${id}"] [data-choice-value]`).forEach((card) => {
      const active = card.dataset.choiceValue === el(id).value;
      card.classList.toggle('is-selected', active);
      card.setAttribute('aria-checked', String(active));
    });
  }
  function renderGroups() {
    const sede = el('a-sede').value;
    const available = groups.filter((g) => g.sede_nombre === sede);
    const days = [...new Set(available.map((g) => g.day_pattern))];
    const horario = el('a-horario'), turno = el('a-turno'), select = el('a-grupo');
    if (horario.value && !days.includes(horario.value)) horario.value = '';
    horario.querySelectorAll('option').forEach((o) => { o.disabled = Boolean(o.value && !days.includes(o.value)); });
    form.querySelectorAll('[data-sync-select="a-horario"] [data-choice-value]').forEach((card) => {
      card.hidden = Boolean(card.dataset.choiceValue && !days.includes(card.dataset.choiceValue));
    });
    const filtered = available.filter((g) => (!horario.value || g.day_pattern === horario.value) && (!turno.value || g.turno === turno.value));
    const selected = select.value;
    select.replaceChildren(new Option('Por asignar', ''));
    const cards = form.querySelector('[data-sync-select="a-grupo"]');
    cards.replaceChildren();
    for (const g of [null, ...filtered]) {
      const value = g?.code || '';
      if (g) select.add(new Option(`Grupo ${g.code} · ${g.label}`, value));
      const card = document.createElement('button');
      card.type = 'button'; card.className = 'inscripcion-choice-card'; card.dataset.choiceValue = value;
      card.setAttribute('role', 'radio');
      const strong = document.createElement('strong'); strong.textContent = g ? `Grupo ${g.code}` : 'Por asignar'; card.append(strong);
      if (g) { const span = document.createElement('span'); span.textContent = g.label; card.append(span); }
      cards.append(card);
    }
    select.value = filtered.some((g) => g.code === selected) ? selected : '';
    ['a-horario','a-turno','a-grupo'].forEach(syncCards);
    let note = el('inscripcion-saturday-note');
    if (!note) { note = document.createElement('p'); note.id = 'inscripcion-saturday-note'; note.className = 'inscripcion-field-hint'; cards.after(note); }
    note.textContent = available.find((g) => g.saturday_note)?.saturday_note || '';
    note.hidden = !note.textContent;
  }
  function applyPromotion() {
    const p = promotion();
    const label = form.querySelector('label[for="a-pago-primer"]');
    if (label) label.textContent = p ? 'Pago enero y febrero (S/)' : 'Pago mes actual (S/)';
    const hint = el('a-pago-primer').parentElement.querySelector('small');
    if (hint) hint.textContent = p ? 'Pago completo por los dos meses de verano. Matrícula incluida.' : 'Calculado según días restantes del mes.';
    const totalLabel = el('inscripcion-total-mes').previousElementSibling;
    if (totalLabel) totalLabel.textContent = p ? 'Enero y febrero' : 'Mes actual';
    const validity = el('inscripcion-validity-hint');
    if (validity) validity.textContent = p ? 'El plan cubre del 1 de enero al 28 de febrero de 2027.' : 'El alumno quedará habilitado hasta el fin del mes calendario actual.';
    if (el('inscripcion-resumen-plan')) el('inscripcion-resumen-plan').textContent = p?.label || 'Mensualidad regular';
    const mat = el('a-pago-mat'), first = el('a-pago-primer'), start = el('a-fecha-inicio'), price = el('a-pago-uni');
    for (const field of [mat, first, start, price]) field.readOnly = Boolean(p);
    el('a-pago-mes').readOnly = Boolean(p);
    form.querySelectorAll('[data-quick-target="a-pago-mat"], [data-quick-target="a-pago-mes"]').forEach((b) => { b.disabled = Boolean(p); });
    if (!p) { el('a-promocion-detalle').textContent = loaded ? 'Matrícula regular: S/40. Mensualidad según tarifa.' : 'Cargando planes…'; return; }
    mat.value = '0.00'; first.value = Number(p.amount).toFixed(2); start.value = p.training_from;
    el('a-pago-mes').value = '80.00'; price.value = '0.00';
    const hasUniform = p.uniform_variants.length > 0;
    el('a-uniforme-quiere').value = hasUniform ? 'si' : 'no';
    el('a-uniforme-tipo').value = 'completo';
    // Elegir uniforme y su tipo forma parte del plan y evita cobros duplicados.
    for (const id of ['a-uniforme-quiere','a-uniforme-tipo']) {
      form.querySelectorAll(`[data-sync-select="${id}"] button`).forEach((b) => { b.disabled = true; });
      syncCards(id);
    }
    const uniformText = p.uniform_variants.length === 2 ? 'Uniformes rojo y salmón completos incluidos.' : hasUniform ? 'Uniforme rojo completo incluido.' : 'Sin uniforme incluido.';
    el('a-promocion-detalle').textContent = `S/${p.amount} en total por enero y febrero de 2027. Matrícula incluida. ${uniformText} Válido en Bosque y Yecilu. ${hasUniform ? 'Disponible hasta el 31 de diciembre de 2026.' : ''}`;
  }
  function reset() {
    el('a-promocion').value = '';
    for (const id of ['a-uniforme-quiere','a-uniforme-tipo']) form.querySelectorAll(`[data-sync-select="${id}"] button`).forEach((b) => { b.disabled = false; });
    applyPromotion();
    if (loaded) renderGroups();
  }
  el('a-promocion').addEventListener('change', () => {
    if (!promotion()) {
      reset();
      el('a-pago-mat').value = '40.00'; el('a-pago-uni').value = '60.00';
      el('a-uniforme-quiere').value = 'no';
      el('a-fecha-inicio').value = today();
      el('a-fecha-inicio').dispatchEvent(new Event('change', { bubbles: true }));
    } else applyPromotion();
    form.dispatchEvent(new Event('jr:plan-change'));
  });
  ['a-sede','a-horario','a-turno'].forEach((id) => el(id).addEventListener('change', () => {
    // Un turno incompatible se limpia al cambiar de sede o días.
    if (id !== 'a-turno' && !groups.some((g) => g.sede_nombre === el('a-sede').value && (!el('a-horario').value || g.day_pattern === el('a-horario').value) && g.turno === el('a-turno').value)) el('a-turno').value = '';
    renderGroups();
  }));
  el('a-grupo').addEventListener('change', () => {
    const g = groups.find((g) => g.sede_nombre === el('a-sede').value && g.code === el('a-grupo').value);
    if (g) { el('a-horario').value = g.day_pattern; el('a-turno').value = g.turno; }
    renderGroups();
  });
  async function load() {
    await window.supabaseClient.auth.getSession();
    const [g, p] = await Promise.all([
      window.supabaseClient.from('training_groups').select('*, sedes!inner(nombre)').eq('is_active', true).eq('sedes.is_active', true).order('starts_at'),
      window.supabaseClient.from('enrollment_promotions').select('*').eq('is_active', true).lte('available_from', today()).gte('available_until', today()).order('amount')
    ]);
    if (g.error || p.error) throw g.error || p.error;
    groups = (g.data || []).map((g) => ({ ...g, sede_nombre: g.sedes.nombre })); promotions = p.data || []; loaded = true;
    // Si Y2 aún no existe en training_groups, lo habilitamos en la hora consecutiva a Y1 hasta aplicar la migración.
    const hasY1 = groups.some((grp) => grp.sede_nombre === 'Las Torrecitas' && grp.code === 'Y1');
    const hasY2 = groups.some((grp) => grp.sede_nombre === 'Las Torrecitas' && grp.code === 'Y2');
    if (hasY1 && !hasY2) {
      groups.push({
        id: '',
        sede_nombre: 'Las Torrecitas',
        code: 'Y2',
        day_pattern: 'LMV',
        turno: 'tarde',
        starts_at: '18:00:00',
        ends_at: '19:00:00',
        label: 'Lunes, miércoles y viernes · 6 a 7 p. m.',
        saturday_note: null,
        is_active: true
      });
    }
    const selected = el('a-promocion').value;
    el('a-promocion').replaceChildren(new Option('Mensualidad regular', ''));
    promotions.forEach((p) => el('a-promocion').add(new Option(`S/${p.amount} · ${p.label} · matrícula incluida`, p.id)));
    el('a-promocion').value = promotions.some((p) => p.id === selected) ? selected : '';
    renderGroups(); applyPromotion();
  }
  const findGroup = (sede, code, days) => groups.find((g) => g.sede_nombre === sede && g.code === code && (!days || g.day_pattern === days)) || null;
  el('edit-grupo')?.addEventListener('change', () => {
    const g = findGroup(el('edit-sede').value, el('edit-grupo').value);
    if (g) { el('edit-horario').value = g.day_pattern; el('edit-turno').value = g.turno; }
  });
  for (const id of ['edit-grupo', 'filtro-grupo']) {
    const select = el(id);
    for (const code of ['M1','M2','T1','T2','T3','Y1','Y2']) if (select && ![...select.options].some((o) => o.value === code)) select.add(new Option(code, code));
  }
  window.inscripcionCatalogo = { getPromotion: promotion, getGroup: group, findGroup, applyPromotion, reset, load };
  load().catch(() => { el('a-promocion-detalle').textContent = 'No se pudieron cargar los grupos y planes. Vuelve a abrir el formulario para reintentar.'; });
})();
