// landing-horarios.js — Los horarios de la portada salen de los grupos del panel.
// Si no hay conexión, se queda lo escrito en el HTML.
(() => {
  const picker = document.getElementById('schedule-picker');
  if (!picker || typeof SUPABASE_URL === 'undefined' || !window.jrHorario) return;
  const PANELES = { 'La Molina': ['venue-panel-bosque', 'Sede El Bosque (La Molina)'], 'Las Torrecitas': ['venue-panel-yecilu', 'Sede Yecilu (Las Torrecitas)'] };
  const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const leer = t => { const [h, m] = String(t).split(':').map(Number); return { h: h % 12 || 12, m, pm: h >= 12 }; };
  const corta = x => `${x.h}${x.m ? `:${String(x.m).padStart(2, '0')}` : ''}`;
  const larga = x => `${x.h}:${String(x.m).padStart(2, '0')}`;
  const parte = x => x.pm ? 'p. m.' : 'a. m.';
  // El sábado junto a otros días es de partidos: tiene su propia línea.
  const deClase = g => { const d = jrHorario.dias(g.day_pattern) || []; return d.length > 1 ? d.filter(n => n !== 6) : d; };
  const juntar = l => l.length > 1 ? `${l.slice(0, -1).join(', ')} y ${l.at(-1)}` : l[0];

  function boton(g, sede) {
    const a = leer(g.starts_at), b = leer(g.ends_at), dias = deClase(g);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'slot-chip';
    chip.setAttribute('aria-pressed', 'false');
    chip.dataset.slotSede = sede;
    chip.dataset.slotGroup = g.code;
    chip.dataset.slotShort = chip.textContent = `${corta(a)}${a.pm === b.pm ? '' : ' am'}–${corta(b)} ${b.pm ? 'pm' : 'am'}`;
    chip.dataset.slotLabel = `${jrHorario.largo(jrHorario.codigo(dias))} · ${larga(a)}${a.pm === b.pm ? '' : ` ${parte(a)}`} a ${larga(b)} ${parte(b)}`;
    return chip;
  }
  function pintar(grupos) {
    if (picker.querySelector('.slot-chip.is-selected')) return; // no quitar lo que ya eligieron
    for (const [nombre, [id, sede]] of Object.entries(PANELES)) {
      const suyos = grupos.filter(g => g.sede_nombre === nombre && deClase(g).length);
      if (!suyos.length) continue;
      const filas = new Map();
      suyos.sort((x, y) => String(x.starts_at).localeCompare(String(y.starts_at))).forEach(g => {
        const titulo = `${juntar(deClase(g).map(n => DIAS[n]))} · ${leer(g.starts_at).pm ? 'Tarde' : 'Mañana'}`;
        filas.set(titulo, [...(filas.get(titulo) || []), g]);
      });
      const panel = document.getElementById(id);
      const viejas = [...panel.querySelectorAll('.slot-group')];
      const nuevas = [...filas].sort(([, x], [, y]) => (deClase(x[0])[0] || 7) - (deClase(y[0])[0] || 7)).map(([titulo, lista]) => {
        const fila = document.createElement('div'); fila.className = 'slot-group';
        const dia = document.createElement('span'); dia.className = 'slot-day'; dia.textContent = titulo;
        const chips = document.createElement('div'); chips.className = 'slot-chips';
        chips.append(...lista.map(g => boton(g, sede)));
        fila.append(dia, chips);
        return fila;
      });
      panel.querySelector('.venue-address-line').after(...nuevas);
      viejas.forEach(v => v.remove());
    }
  }
  async function cargar() {
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/public_catalogo_inscripcion`, {
        method: 'POST', body: '{}',
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' }
      });
      const datos = r.ok ? await r.json() : null;
      if (Array.isArray(datos?.groups)) pintar(datos.groups);
    } catch { /* se quedan los del HTML */ }
  }
  // Se piden al acercarse a la sección, para no frenar la entrada.
  new IntersectionObserver((vistos, ojo) => {
    if (vistos.some(v => v.isIntersecting)) { ojo.disconnect(); cargar(); }
  }, { rootMargin: '900px' }).observe(picker);
})();
