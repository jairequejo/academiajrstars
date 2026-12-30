// admin-planes.js — Planes de inscripción: se crean, se extienden y se dejan de ofrecer desde aquí.
(() => {
  const el = id => document.getElementById(id);
  const lista = el('planes-lista');
  if (!lista) return;

  let planes = [];
  let turno = 0;
  const esc = v => escapeAdminHtml(v);
  const UNIFORMES = [
    ['', 'Ninguno', 'Sin uniforme'],
    ['rojo_azul', 'Rojo', 'Uniforme rojo completo'],
    ['salmon_granate', 'Salmón', 'Uniforme salmón completo'],
    ['rojo_azul,salmon_granate', 'Los dos', 'Uniformes rojo y salmón completos']
  ];

  // ── Fechas: siempre las de Perú ───────────────────────
  const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const leer = (iso, opciones) => new Intl.DateTimeFormat('es-PE', { timeZone: 'UTC', ...opciones }).format(new Date(`${iso}T12:00:00Z`));
  const corta = iso => leer(iso, { day: 'numeric', month: 'long' });
  const finDeMes = mes => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const sumarMes = (mes, n) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
  const faltanDias = iso => Math.round((new Date(iso) - new Date(hoy())) / 864e5);
  const meses = (a, b) => window.inscripcionCatalogo.meses(a, b);
  const mayuscula = t => t.charAt(0).toUpperCase() + t.slice(1);

  const clave = p => [...(p?.uniform_variants || [])].sort().join(',');
  const uniforme = p => UNIFORMES.find(u => u[0] === clave(p)) || UNIFORMES[0];
  const precio = n => Number(n) % 1 ? Number(n).toFixed(2) : String(Number(n));

  function estado(p) {
    const dias = faltanDias(p.available_until);
    if (!p.is_active) return { grupo: 2, texto: 'No se ofrece' };
    if (dias < 0) return { grupo: 2, texto: `Terminó el ${corta(p.available_until)}` };
    if (p.available_from > hoy()) return { grupo: 1, texto: `Desde el ${corta(p.available_from)}` };
    if (dias <= 7) return { grupo: 0, pronto: true, texto: dias === 0 ? 'Termina hoy' : dias === 1 ? 'Termina mañana' : `Termina en ${dias} días` };
    return { grupo: 0, texto: `Hasta el ${corta(p.available_until)}` };
  }

  async function cargar() {
    const pedido = ++turno;
    if (!planes.length) lista.innerHTML = '<div class="esq">Cargando…</div>';
    const { data, error } = await window.supabaseClient.from('enrollment_promotions').select('*').order('available_until', { ascending: false });
    if (pedido !== turno) return;
    if (error) {
      console.error('Planes:', error);
      lista.innerHTML = '<div class="ux-empty"><strong>No se pudieron cargar los planes</strong><button type="button" class="btn btn-outline" data-planes-reintentar>Reintentar</button></div>';
      return;
    }
    planes = data || [];
    pintar();
  }

  function pintar() {
    if (!planes.length) {
      lista.innerHTML = '<div class="ux-empty"><strong>Todavía no hay planes</strong></div>';
      return;
    }
    lista.innerHTML = ['Se ofrecen ahora', 'Próximos', 'Terminados'].map((titulo, i) => {
      const suyos = planes.filter(p => estado(p).grupo === i);
      if (!suyos.length) return i ? '' : `<h2>${titulo}</h2><div class="ux-empty"><strong>Ninguno por ahora</strong></div>`;
      return `<h2>${titulo}</h2>${suyos.map(p => {
        const e = estado(p);
        return `<button type="button" class="plan${i === 2 ? ' apagado' : ''}" data-plan="${esc(p.id)}">
          <span class="plan-precio">S/ ${precio(p.amount)}</span>
          <span class="plan-datos"><strong>${esc(p.label)}</strong><span>${mayuscula(meses(p.training_from, p.training_until))} · ${uniforme(p)[2]}</span></span>
          <span class="plan-estado${e.pronto ? ' pronto' : ''}">${e.texto}</span></button>`;
      }).join('')}`;
    }).join('');
  }

  // ── Crear o cambiar ───────────────────────────────────
  function abrir(plan) {
    const caja = el('planes-dialogo');
    const mesHoy = hoy().slice(0, 7);
    const de = plan?.training_from.slice(0, 7) || sumarMes(mesHoy, 1);
    const a = plan?.training_until.slice(0, 7) || de;
    const primero = de < mesHoy ? de : mesHoy;
    const opciones = actual => {
      const lista = new Set([actual]);
      for (let n = 0, m = primero; n < 60 && m <= sumarMes(mesHoy, 14); m = sumarMes(primero, ++n)) lista.add(m);
      return [...lista].sort().map(m => `<option value="${m}" ${m === actual ? 'selected' : ''}>${mayuscula(leer(`${m}-01`, { month: 'long' }))} ${m.slice(0, 4)}</option>`).join('');
    };
    const elegido = uniforme(plan)[0];
    caja.innerHTML = `<form method="dialog" class="plan-form" novalidate><h2>${plan ? 'Cambiar plan' : 'Nuevo plan'}</h2>
      <div class="hs-campos">
        <label>Entrena desde<select name="de">${opciones(de)}</select></label>
        <label>Hasta fin de<select name="a">${opciones(a)}</select></label>
      </div>
      <fieldset><legend>Uniforme incluido</legend>${UNIFORMES.map(u => `<label><input type="radio" name="uniforme" value="${u[0]}" ${u[0] === elegido ? 'checked' : ''}><span>${u[1]}</span></label>`).join('')}</fieldset>
      <div class="hs-campos">
        <label class="ancho">Nombre<input name="label" maxlength="90" autocomplete="off" value="${esc(plan?.label || '')}"></label>
        <label class="ancho">Precio total, con matrícula (S/)<input name="amount" type="number" inputmode="decimal" min="0" step="0.5" value="${plan ? precio(plan.amount) : ''}"></label>
        <label>Se ofrece desde<input name="desde" type="date" value="${plan?.available_from || hoy()}"></label>
        <label>Hasta el<input name="hasta" type="date" value="${plan?.available_until || ''}"></label>
      </div>
      <label class="asis-quitar"><input type="checkbox" name="activo" ${plan && !plan.is_active ? '' : 'checked'}> Ofrecer este plan en la web y el panel</label>
      ${plan ? '<p>Quien ya se inscribió con este plan no cambia.</p>' : ''}
      <p class="hs-error" role="alert" hidden></p>
      <div class="asis-botones"><button value="no">Cancelar</button><button value="si" class="principal">Guardar</button></div></form>`;
    const form = caja.querySelector('form');
    const campo = form.elements;
    const error = texto => { const p = caja.querySelector('.hs-error'); p.textContent = texto; p.hidden = !texto; if (texto) p.scrollIntoView({ block: 'nearest' }); };

    // Si el mes no se toca, se respeta la fecha exacta que ya tenía el plan.
    const inicio = () => plan && campo.de.value === de ? plan.training_from : `${campo.de.value}-01`;
    const termino = () => plan && campo.a.value === a ? plan.training_until : finDeMes(campo.a.value);
    let nombrePropio = Boolean(plan);
    let fechaPropia = Boolean(plan);
    function sugerir() {
      if (campo.a.value < campo.de.value) campo.a.value = campo.de.value;
      if (!nombrePropio) {
        const u = UNIFORMES.find(x => x[0] === campo.uniforme.value);
        campo.label.value = `${mayuscula(meses(inicio(), termino()))}${u[0] ? ` + ${u[2].toLowerCase()}` : ', sin uniforme'}`;
      }
      if (!fechaPropia) campo.hasta.value = finDeMes(campo.de.value);
    }
    form.addEventListener('input', event => {
      if (event.target.name === 'label') nombrePropio = Boolean(campo.label.value.trim());
      if (event.target.name === 'hasta') fechaPropia = true;
      error('');
    });
    form.addEventListener('change', sugerir);

    form.addEventListener('submit', async event => {
      if (event.submitter?.value === 'no') return;
      event.preventDefault();
      const datos = {
        label: campo.label.value.trim(),
        amount: Number(campo.amount.value),
        training_from: inicio(), training_until: termino(),
        available_from: campo.desde.value, available_until: campo.hasta.value,
        uniform_variants: campo.uniforme.value ? campo.uniforme.value.split(',') : [],
        is_active: campo.activo.checked
      };
      if (!datos.label) return error('Ponle un nombre al plan.');
      if (!(datos.amount > 0)) return error('Escribe el precio del plan.');
      if (!datos.available_from || !datos.available_until) return error('Elige hasta qué día se ofrece.');
      if (datos.available_until < datos.available_from) return error('La fecha final debe ser después de la inicial.');
      if (datos.available_until > datos.training_until) return error(`No puede ofrecerse después del ${corta(datos.training_until)}, cuando termina el plan.`);
      const botones = form.querySelectorAll('button');
      botones.forEach(b => { b.disabled = true; });
      const tabla = window.supabaseClient.from('enrollment_promotions');
      const { data, error: fallo } = await (plan
        ? tabla.update(datos).eq('id', plan.id)
        : tabla.insert({ ...datos, id: `plan_${Date.now()}`, includes_enrollment: true })).select('id');
      botones.forEach(b => { b.disabled = false; });
      if (fallo || !data?.length) {
        console.error('Planes:', fallo);
        return error('No se guardó. Revisa tu internet e inténtalo otra vez.');
      }
      caja.close();
      showToast(plan ? 'Plan actualizado' : 'Plan creado');
      cargar();
      window.inscripcionCatalogo?.load?.().catch(() => {}); // El formulario de inscripción ya lo ofrece.
    });
    sugerir();
    caja.showModal();
  }

  el('page-planes').addEventListener('click', event => {
    const b = event.target.closest('button');
    if (!b) return;
    if (b.dataset.plan) abrir(planes.find(p => p.id === b.dataset.plan));
    else if (b.id === 'planes-nuevo') abrir(null);
    else if ('planesReintentar' in b.dataset) cargar();
  });

  window.loadPlanes = cargar;
  if (el('page-planes').classList.contains('active')) cargar();
})();
