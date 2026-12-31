// admin-horarios-imagen.js — Dibuja el horario como imagen PNG para redes (1080 × 1350) o para una hoja A4 a 300 ppp.
(() => {
  const AZUL = '#153A79', PROFUNDO = '#091D45', ROJO = '#E5191B', AMARILLO = '#F5A623', BLANCO = '#FFFFFF';
  const FORMATOS = { redes: [1080, 1350], a4: [2480, 3508] };
  const NOMBRES = { competencia: 'Competencia', formativo: 'Formativo', partido: 'Partidos', opcional: 'Opcional' };
  const CONTACTO = ['WhatsApp 955 515 693', 'academiajrstars.com'];
  let escudo;

  const cargarEscudo = () => escudo || (escudo = new Promise(ok => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => { escudo = null; ok(null); };
    img.src = '../img/escudo-512.png';
  }));

  const letras = () => document.fonts?.load
    ? Promise.race([
      Promise.allSettled(['400 72px "Bebas Neue"', '500 30px "Inter"', '700 30px "Inter"'].map(f => document.fonts.load(f, 'HORARIOS 2015'))),
      new Promise(ok => setTimeout(ok, 3000))
    ])
    : Promise.resolve();

  // datos: { sede, titulo, tablas: [{ dias: ['Lunes'], filas: [{ turno, code, hora, parte, celdas: [null | [{ anio, clase }]] }] }] }
  async function dibujar(datos, formato) {
    const [logo] = await Promise.all([cargarEscudo(), letras()]);
    const [W, H] = FORMATOS[formato] || FORMATOS.redes;
    const u = W / 1080; // todo se mide sobre un ancho de 1080
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d');
    const caja = (x, y, w, h, r) => { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); };
    const tinte = (color, alfa, pinta) => { c.save(); c.globalAlpha = alfa; c.fillStyle = color; c.strokeStyle = color; pinta(); c.restore(); };
    const texto = (t, x, y, fuente, color, alinear = 'left', max) => {
      c.font = fuente;
      if (max && c.measureText(t).width > max) c.font = fuente.replace(/[\d.]+px/, m => `${parseFloat(m) * max / c.measureText(t).width}px`);
      c.fillStyle = color;
      c.textAlign = alinear;
      c.textBaseline = 'middle';
      c.fillText(t, x, y);
    };
    const inter = (peso, px) => `${peso} ${px}px "Inter", system-ui, sans-serif`;
    const bebas = px => `400 ${px}px "Bebas Neue", Impact, sans-serif`;

    c.fillStyle = BLANCO;
    c.fillRect(0, 0, W, H);

    // Cabecera
    const M = 44 * u, cab = 214 * u, pie = 78 * u;
    c.fillStyle = AZUL;
    c.fillRect(0, 0, W, cab);
    c.fillStyle = ROJO;
    const paso = 21 * u;
    for (let x = W * .66, i = 0; x < W + paso; x += paso, i++) {
      for (let y = (i % 2) * paso / 2; y < cab; y += paso) {
        c.beginPath();
        c.arc(x, y, Math.min(paso * .46, paso * .05 * (i + 1)), 0, 7);
        c.fill();
      }
    }
    c.fillStyle = BLANCO;
    c.fillRect(0, cab, W, paso);
    let x0 = M;
    if (logo) {
      const alto = 158 * u, ancho = alto * logo.naturalWidth / logo.naturalHeight;
      c.drawImage(logo, M, (cab - alto) / 2, ancho, alto);
      x0 += ancho + 28 * u;
    }
    const anchoTitulo = W * .64 - x0;
    texto(`HORARIOS ${datos.sede.toUpperCase()}`, x0, cab * .42, bebas(92 * u), BLANCO, 'left', anchoTitulo);
    texto(datos.titulo, x0, cab * .74, inter(500, 31 * u), BLANCO, 'left', anchoTitulo);

    // Pie
    c.fillStyle = PROFUNDO;
    c.fillRect(0, H - pie, W, pie);
    texto(CONTACTO[0], M, H - pie / 2, inter(700, 29 * u), BLANCO);
    texto(CONTACTO[1], W - M, H - pie / 2, inter(500, 29 * u), BLANCO, 'right');

    // Leyenda: solo las categorías que aparecen
    const usadas = Object.keys(NOMBRES).filter(k => datos.tablas.some(t => t.filas.some(f => f.celdas.some(x => x?.some(a => a.clase === k)))));
    const color = clase => ({ competencia: ROJO, formativo: AZUL, partido: AMARILLO })[clase];
    const fondo = (clase, x, y, w, h, r) => {
      if (clase === 'opcional') { tinte(AZUL, .22, () => { caja(x, y, w, h, r); c.fill(); }); return; }
      c.fillStyle = color(clase);
      caja(x, y, w, h, r);
      c.fill();
    };
    const yLeyenda = H - pie - 46 * u;
    c.font = inter(500, 27 * u);
    const anchos = usadas.map(k => 44 * u + c.measureText(NOMBRES[k]).width);
    let lx = (W - anchos.reduce((a, b) => a + b, 0) - 38 * u * (usadas.length - 1)) / 2;
    usadas.forEach((k, i) => {
      fondo(k, lx, yLeyenda - 16 * u, 32 * u, 32 * u, 8 * u);
      texto(NOMBRES[k], lx + 44 * u, yLeyenda, inter(500, 27 * u), PROFUNDO);
      lx += anchos[i] + 38 * u;
    });

    // Tablas: se busca el tamaño más grande que entra y el espacio que sobra se reparte entre las filas
    const arriba = cab + 34 * u, abajo = yLeyenda - 46 * u, disponible = abajo - arriba;
    function medir(k) {
      const m = { k, izq: 232 * k, cabeza: 58 * k, banda: 44 * k, entre: 30 * k, chipW: 98 * k, chipH: 48 * k, hueco: 9 * k, aire: 15 * k };
      m.alto = 0;
      m.tablas = datos.tablas.map((t, n) => {
        const col = (W - 2 * M - m.izq) / t.dias.length;
        const porLinea = Math.max(1, Math.floor((col - 2 * m.aire + m.hueco) / (m.chipW + m.hueco)));
        const filas = t.filas.map(f => {
          const celdas = f.celdas.map(anios => anios && Object.keys(NOMBRES).flatMap(clase => {
            const suyos = anios.filter(a => a.clase === clase), lineas = [];
            for (let i = 0; i < suyos.length; i += porLinea) lineas.push(suyos.slice(i, i + porLinea));
            return lineas;
          }));
          const lineas = Math.max(1, ...celdas.map(x => x?.length || 1));
          return { ...f, celdas, alto: Math.max(118 * k, lineas * (m.chipH + m.hueco) - m.hueco + 2 * m.aire) };
        });
        const bandas = new Set(filas.map(f => f.turno)).size;
        m.alto += (n ? m.entre : 0) + m.cabeza + bandas * m.banda + filas.reduce((a, f) => a + f.alto, 0);
        return { dias: t.dias, col, filas };
      });
      m.cabe = m.tablas.every(t => t.col >= m.chipW + 2 * m.aire);
      return m;
    }
    let k = 1.35 * u, m = medir(k);
    while ((m.alto > disponible || !m.cabe) && k > .3 * u) m = medir(k -= .02 * u);
    const sobra = Math.max(0, disponible - m.alto);
    const suma = m.tablas.reduce((a, t) => a + t.filas.reduce((b, f) => b + f.alto, 0), 0);
    const estira = Math.min(1.5, 1 + sobra / suma);
    let y = arriba + Math.max(0, sobra - suma * (estira - 1)) / 2;

    m.tablas.forEach((t, n) => {
      if (n) y += m.entre;
      const yTabla = y, ancho = W - 2 * M;
      const alto = m.cabeza + new Set(t.filas.map(f => f.turno)).size * m.banda + t.filas.reduce((a, f) => a + f.alto * estira, 0);
      c.save();
      caja(M, yTabla, ancho, alto, 16 * u);
      c.clip();
      c.fillStyle = PROFUNDO;
      c.fillRect(M, y, ancho, m.cabeza);
      texto('Grupo', M + m.aire, y + m.cabeza / 2, inter(700, 28 * m.k), BLANCO);
      t.dias.forEach((d, i) => texto(d, M + m.izq + t.col * (i + .5), y + m.cabeza / 2, inter(700, 28 * m.k), BLANCO, 'center'));
      y += m.cabeza;
      let turno = '';
      t.filas.forEach(f => {
        if (f.turno !== turno) {
          turno = f.turno;
          tinte(AZUL, .1, () => c.fillRect(M, y, ancho, m.banda));
          texto(turno, M + m.aire, y + m.banda / 2, inter(700, 24 * m.k), PROFUNDO);
          y += m.banda;
        }
        const h = f.alto * estira;
        c.fillStyle = AZUL;
        c.fillRect(M, y, m.izq, h);
        texto(f.code, M + m.aire, y + h / 2 - 20 * m.k, bebas(64 * m.k), BLANCO, 'left', m.izq - 2 * m.aire);
        texto(`${f.hora} ${f.parte}`, M + m.aire, y + h / 2 + 30 * m.k, inter(700, 27 * m.k), BLANCO, 'left', m.izq - 2 * m.aire);
        f.celdas.forEach((lineas, i) => {
          const cx = M + m.izq + t.col * (i + .5);
          if (!lineas) { tinte(PROFUNDO, .62, () => texto('Sin clase', cx, y + h / 2, inter(500, 25 * m.k), PROFUNDO, 'center')); return; }
          if (!lineas.length) { tinte(PROFUNDO, .62, () => texto('Por confirmar', cx, y + h / 2, inter(500, 25 * m.k), PROFUNDO, 'center', t.col - 2 * m.aire)); return; }
          let cy = y + (h - lineas.length * (m.chipH + m.hueco) + m.hueco) / 2;
          lineas.forEach(linea => {
            let x = cx - (linea.length * (m.chipW + m.hueco) - m.hueco) / 2;
            linea.forEach(a => {
              fondo(a.clase, x, cy, m.chipW, m.chipH, 9 * m.k);
              texto(a.anio, x + m.chipW / 2, cy + m.chipH / 2 + m.k, inter(700, 30 * m.k), a.clase === 'partido' || a.clase === 'opcional' ? PROFUNDO : BLANCO, 'center');
              x += m.chipW + m.hueco;
            });
            cy += m.chipH + m.hueco;
          });
        });
        tinte(AZUL, .25, () => {
          c.fillRect(M, y, ancho, 1.5 * u);
          t.dias.forEach((_, i) => i && c.fillRect(M + m.izq + t.col * i, y, 1.5 * u, h));
        });
        y += h;
      });
      c.restore();
      tinte(AZUL, .35, () => { c.lineWidth = 2 * u; caja(M, yTabla, ancho, alto, 16 * u); c.stroke(); });
    });

    return new Promise((ok, mal) => canvas.toBlob(b => b ? ok(b) : mal(new Error('Imagen vacía')), 'image/png'));
  }

  window.jrHorarioImagen = dibujar;
})();
