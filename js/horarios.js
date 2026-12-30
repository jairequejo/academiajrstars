// horarios.js — Los días de cada horario, en un solo lugar para panel, portal y entrenador.
// LMV, LXS y MJS son los códigos de siempre; los nuevos se escriben con sus días: «Lu-Vi», «Ma-Ju-Do».
window.jrHorario = (() => {
  const FIJOS = { LMV: [1, 3, 5], LXS: [1, 3, 6], MJS: [2, 4, 6] };
  const CORTOS = ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sa'];
  const VISTOS = ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá'];
  const LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const semana = dias => [...new Set(dias.map(Number))].sort((a, b) => (a || 7) - (b || 7)); // el domingo va al final

  // Días (0 = domingo) o null si no es un horario conocido.
  function dias(codigo) {
    const texto = String(codigo || '').trim();
    const fijo = FIJOS[texto.toUpperCase()];
    if (fijo) return [...fijo];
    const partes = texto.split('-').map(p => CORTOS.findIndex(c => c.toLowerCase() === p.trim().toLowerCase()));
    return texto && partes.every(n => n >= 0) ? semana(partes) : null;
  }
  function codigo(lista) {
    const orden = semana(lista);
    const fijo = Object.keys(FIJOS).find(k => FIJOS[k].join() === orden.join());
    return fijo || orden.map(n => CORTOS[n]).join('-');
  }
  const corto = c => dias(c)?.map(n => VISTOS[n]).join(' ') || c || '';
  function largo(c) {
    const nombres = dias(c)?.map(n => LARGOS[n]);
    if (!nombres) return c || '';
    const texto = nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}` : nombres[0];
    return texto[0].toUpperCase() + texto.slice(1);
  }
  // «15:00:00», «16:00:00» → «3 a 4 p. m.»
  function horas(inicio, fin) {
    const leer = t => { const [h, m] = String(t || '').split(':').map(Number); return { h, m, tarde: h >= 12, texto: `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}` }; };
    const a = leer(inicio), b = leer(fin);
    if (!Number.isFinite(a.h) || !Number.isFinite(b.h)) return '';
    const sufijo = x => x.tarde ? ' p. m.' : ' a. m.';
    return `${a.texto}${a.tarde === b.tarde ? '' : sufijo(a)} a ${b.texto}${sufijo(b)}`;
  }
  // Resumen de un día con la misma regla en Inicio y en «Asistencia del mes»:
  // cuenta a quien vino, y falta quien entrena ese día, ya empezó y tenía clases.
  function resumen(alumnos, iso, vino, sinClases = () => false, todos = alumnos) {
    const dia = new Date(`${iso}T12:00:00Z`).getUTCDay();
    const listos = a => !(a.fecha_inicio && iso < String(a.fecha_inicio).slice(0, 10));
    const hayClases = todos.some(a => listos(a) && dias(a.horario)?.includes(dia));
    let presentes = 0, faltan = 0;
    alumnos.forEach(a => {
      if (vino(a)) presentes++;
      else if (listos(a) && !sinClases(a.sede, iso) && (dias(a.horario)?.includes(dia) ?? hayClases)) faltan++;
    });
    return { presentes, faltan };
  }
  return { dias, codigo, corto, largo, horas, resumen };
})();
