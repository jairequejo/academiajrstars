// Catálogos operativos de Supabase. Las fechas comerciales usan America/Lima.
(() => {
  const el = (id) => document.getElementById(id);
  const form = el('inscripcion-form');
  if (!form) return;
  let groups = [], promotions = [], loaded = false;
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
  // «2027-01-01», «2027-02-28» → «enero y febrero de 2027»
  function meses(desde, hasta) {
    const [a, b] = [desde, hasta].map((iso) => ({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), mes: leer(iso, { month: 'long' }).toLowerCase() }));
    const n = (b.y - a.y) * 12 + b.m - a.m;
    if (!n) return `${a.mes} de ${a.y}`;
    return `${a.mes}${a.y === b.y ? '' : ` de ${a.y}`} ${n === 1 ? 'y' : 'a'} ${b.mes} de ${b.y}`;
  }
  // Los horarios y grupos creados en «Horarios» aparecen solos en la inscripción.
  function ofrecerHorarios() {
    const dias = [...new Set(groups.map((g) => g.day_pattern))];
    const select = el('a-horario');
    for (const d of dias) if (![...select.options].some((o) => o.value === d)) select.add(new Option(jrHorario.largo(d), d));
    const tarjetas = form.querySelector('[data-sync-select="a-horario"]');
    for (const d of dias) {
      if ([...tarjetas.children].some((c) => c.dataset.choiceValue === d)) continue;
      const card = document.createElement('button');
      card.type = 'button'; card.className = 'inscripcion-choice-card'; card.dataset.choiceValue = d;
      card.setAttribute('role', 'radio'); card.setAttribute('aria-checked', 'false');
      const strong = document.createElement('strong'); strong.textContent = jrHorario.corto(d).replaceAll(' ', ' · ');
      const span = document.createElement('span'); const n = jrHorario.dias(d).length; span.textContent = `${n} ${n === 1 ? 'día' : 'días'} por semana`;
      card.append(strong, span);
      tarjetas.insertBefore(card, tarjetas.querySelector('[data-choice-value=""]'));
    }
  }

  // ── Desde qué día empieza: calendario con sus días de entrenamiento resaltados ──
  let mesVisto = '';
  const sumar = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const diaDe = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay();
  const leer = (iso, opciones) => new Intl.DateTimeFormat('es-PE', { timeZone: 'UTC', ...opciones }).format(new Date(iso + 'T12:00:00Z')).replace(',', '');
  function proximaClase() {
    const dias = jrHorario.dias(el('a-horario').value);
    if (!dias) return '';
    for (let n = 1; n <= 7; n++) if (dias.includes(diaDe(sumar(today(), n)))) return sumar(today(), n);
    return '';
  }
  function renderEmpieza(seguir = true) {
    const caja = el('empieza-calendario');
    if (!caja) return;
    const elegido = el('a-fecha-inicio').value || today();
    if (seguir || !mesVisto) mesVisto = elegido.slice(0, 7);
    const dias = jrHorario.dias(el('a-horario').value) || [];
    const primero = `${mesVisto}-01`;
    const total = new Date(Date.UTC(Number(mesVisto.slice(0, 4)), Number(mesVisto.slice(5)), 0)).getUTCDate();
    const proxima = proximaClase();
    const atajo = (iso, texto) => `<button type="button" class="empieza-atajo" data-empieza="${iso}" aria-pressed="${iso === elegido}">${texto}</button>`;
    caja.innerHTML = `<div class="empieza-atajos">${atajo(today(), 'Hoy')}${proxima ? atajo(proxima, `Próxima clase: ${leer(proxima, { weekday: 'long', day: 'numeric' })}`) : ''}</div>
      <div class="empieza-mes"><button type="button" data-empieza-mes="-1" aria-label="Mes anterior">‹</button><strong>${leer(primero, { month: 'long', year: 'numeric' })}</strong><button type="button" data-empieza-mes="1" aria-label="Mes siguiente">›</button></div>
      <div class="empieza-dias">${['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'].map((d) => `<span>${d}</span>`).join('')}
        ${Array.from({ length: total }, (_, i) => {
          const iso = sumar(primero, i);
          const clase = dias.includes(diaDe(iso));
          return `<button type="button" data-empieza="${iso}" ${i ? '' : `style="grid-column:${diaDe(iso) || 7}"`} class="${clase ? 'con-clase' : ''}" aria-pressed="${iso === elegido}" aria-label="${leer(iso, { weekday: 'long', day: 'numeric', month: 'long' })}${clase ? ', entrena' : ''}">${i + 1}</button>`;
        }).join('')}</div>`;
    const frase = `Empieza el ${leer(elegido, { weekday: 'long', day: 'numeric', month: 'long' })}`;
    el('empieza-frase').textContent = dias.length && !dias.includes(diaDe(elegido)) ? `${frase}. Ese día no le toca entrenar.` : frase;
    el('empieza-resumen').textContent = frase;
  }
  el('empieza-calendario')?.addEventListener('click', (event) => {
    const b = event.target.closest('button');
    if (!b) return;
    if (b.dataset.empiezaMes) {
      const d = new Date(`${mesVisto}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + Number(b.dataset.empiezaMes));
      mesVisto = d.toISOString().slice(0, 7);
      renderEmpieza(false);
      el('empieza-calendario').querySelector(`[data-empieza-mes="${b.dataset.empiezaMes}"]`).focus();
      return;
    }
    const campo = el('a-fecha-inicio');
    campo.value = b.dataset.empieza;
    campo.dataset.elegida = '1';
    campo.dispatchEvent(new Event('change', { bubbles: true }));
    el('empieza-calendario').querySelector(`.empieza-dias [data-empieza="${b.dataset.empieza}"]`)?.focus({ preventScroll: true });
  });
  el('a-fecha-inicio').addEventListener('change', () => renderEmpieza());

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
    renderEmpieza();
    let note = el('inscripcion-saturday-note');
    if (!note) { note = document.createElement('p'); note.id = 'inscripcion-saturday-note'; note.className = 'inscripcion-field-hint'; cards.after(note); }
    note.textContent = available.find((g) => g.saturday_note)?.saturday_note || '';
    note.hidden = !note.textContent;
  }
  const fechaLarga = { day: 'numeric', month: 'long', year: 'numeric' };
  function applyPromotion() {
    const p = promotion();
    const label = form.querySelector('label[for="a-pago-primer"]');
    if (label) label.textContent = p ? 'Pago del plan (S/)' : 'Pago mes actual (S/)';
    const hint = el('a-pago-primer').parentElement.querySelector('small');
    if (hint) hint.textContent = p ? `Pago completo por ${meses(p.training_from, p.training_until)}. Matrícula incluida.` : 'Calculado según días restantes del mes.';
    const totalLabel = el('inscripcion-total-mes').previousElementSibling;
    if (totalLabel) totalLabel.textContent = p ? 'Plan' : 'Mes actual';
    const validity = el('inscripcion-validity-hint');
    if (validity) validity.textContent = p ? `El plan cubre del ${leer(p.training_from, fechaLarga)} al ${leer(p.training_until, fechaLarga)}.` : 'El alumno quedará habilitado hasta el fin del mes calendario actual.';
    if (el('inscripcion-resumen-plan')) el('inscripcion-resumen-plan').textContent = p?.label || 'Mensualidad regular';
    const mat = el('a-pago-mat'), first = el('a-pago-primer'), price = el('a-pago-uni');
    for (const field of [mat, first, price]) field.readOnly = Boolean(p);
    el('a-pago-mes').readOnly = Boolean(p);
    form.querySelectorAll('[data-quick-target="a-pago-mat"], [data-quick-target="a-pago-mes"]').forEach((b) => { b.disabled = Boolean(p); });
    if (!p) { el('a-promocion-detalle').textContent = loaded ? 'Matrícula regular: S/40. Mensualidad según tarifa.' : 'Cargando planes…'; return; }
    mat.value = '0.00'; first.value = Number(p.amount).toFixed(2);
    el('a-pago-mes').value = '80.00'; price.value = '0.00';
    const hasUniform = p.uniform_variants.length > 0;
    el('a-uniforme-quiere').value = hasUniform ? 'si' : 'no';
    el('a-uniforme-tipo').value = 'completo';
    // Elegir uniforme y su tipo forma parte del plan y evita cobros duplicados.
    for (const id of ['a-uniforme-quiere','a-uniforme-tipo']) {
      form.querySelectorAll(`[data-sync-select="${id}"] button`).forEach((b) => { b.disabled = true; });
      syncCards(id);
    }
    const uniformText = p.uniform_variants.length === 2 ? 'Uniformes rojo y salmón completos incluidos.' : hasUniform ? `Uniforme ${p.uniform_variants[0] === 'salmon_granate' ? 'salmón' : 'rojo'} completo incluido.` : 'Sin uniforme incluido.';
    el('a-promocion-detalle').textContent = `S/${p.amount} en total por ${meses(p.training_from, p.training_until)}. Matrícula incluida. ${uniformText} Disponible hasta el ${leer(p.available_until, fechaLarga)}.`;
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
      if (!el('a-fecha-inicio').dataset.elegida) el('a-fecha-inicio').value = today();
      el('a-fecha-inicio').dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      // El plan propone su primer día; si ya eligieron otro para empezar, se respeta.
      const inicio = el('a-fecha-inicio'), desde = promotion().training_from;
      if (!inicio.dataset.elegida && inicio.value < desde) inicio.value = desde;
      applyPromotion();
      renderEmpieza();
    }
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
    ofrecerHorarios();
    const selected = el('a-promocion').value;
    el('a-promocion').replaceChildren(new Option('Mensualidad regular', ''));
    promotions.forEach((p) => el('a-promocion').add(new Option(`S/${p.amount} · ${p.label} · matrícula incluida`, p.id)));
    el('a-promocion').value = promotions.some((p) => p.id === selected) ? selected : '';
    renderGroups(); applyPromotion();
    if (editando) pintarGruposEditar(true);
  }
  const findGroup = (sede, code, days) => groups.find((g) => g.sede_nombre === sede && g.code === code && (!days || g.day_pattern === days)) || null;

  // ── Editar alumno: un solo selector con los grupos que de verdad hay en su sede ──
  let editando = null;
  const conDias = (a) => a.horario && a.horario !== 'Por asignar' ? a.horario : '';
  const grupoReal = (a) => groups.find((g) => g.id === a.training_group_id && g.sede_nombre === a.sede)
    || (a.grupo ? findGroup(a.sede, a.grupo, conDias(a)) : null);
  function pintarGruposEditar(conservar) {
    const select = el('edit-grupo'), sede = el('edit-sede').value, antes = select.value;
    const mismaSede = sede === (editando.sede || '');
    const real = mismaSede ? grupoReal(editando) : null;
    const suelto = mismaSede && !real && (editando.grupo || conDias(editando));
    select.replaceChildren();
    // Lo que tenía y ya no calza con un grupo se conserva hasta que elijan otro.
    if (suelto) select.add(new Option(`Ahora: ${[editando.grupo && `Grupo ${editando.grupo}`, jrHorario.corto(conDias(editando))].filter(Boolean).join(' · ')}`, 'igual'));
    if (!mismaSede && sede) select.add(new Option('Elige su grupo', ''));
    for (const g of groups.filter((g) => g.sede_nombre === sede)) select.add(new Option(`${g.code} · ${g.label}`, g.id));
    select.add(new Option('Sin grupo', 'ninguno'));
    select.value = real?.id || (suelto ? 'igual' : mismaSede || !sede ? 'ninguno' : '');
    if (conservar && antes && antes !== 'igual' && [...select.options].some((o) => o.value === antes)) select.value = antes;
    avisoGrupo();
  }
  function avisoGrupo() {
    const texto = !loaded ? 'No se pudieron cargar los grupos.' : !el('edit-sede').value ? 'Elige primero la sede.'
      : el('edit-grupo').value === 'igual' ? 'Ese grupo no está en su sede. Elige uno de la lista.' : '';
    el('edit-grupo-aviso').textContent = texto;
    el('edit-grupo-aviso').hidden = !texto;
  }
  function editarGrupo(a) {
    editando = a;
    pintarGruposEditar();
    if (!loaded) load().catch(() => {});
  }
  function leerGrupoEditado() {
    const valor = el('edit-grupo').value;
    if (!valor) return { falta: true };
    const g = groups.find((g) => String(g.id) === valor);
    if (g) return { grupo: g.code, horario: g.day_pattern, turno: g.turno, training_group_id: g.id };
    const tenia = editando.grupo || editando.training_group_id || conDias(editando);
    return valor === 'ninguno' && tenia ? { grupo: null, horario: null, turno: null, training_group_id: null } : {};
  }
  el('edit-sede').addEventListener('change', () => { if (editando) pintarGruposEditar(); });
  el('edit-grupo').addEventListener('change', avisoGrupo);

  window.inscripcionCatalogo = { getPromotion: promotion, getGroup: group, findGroup, applyPromotion, renderEmpieza, reset, load, meses, editarGrupo, leerGrupoEditado };
  load().catch(() => { el('a-promocion-detalle').textContent = 'No se pudieron cargar los grupos y planes. Vuelve a abrir el formulario para reintentar.'; });
})();
