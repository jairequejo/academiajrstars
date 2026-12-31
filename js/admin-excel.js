// js/admin-excel.js — Exportador Excel (.xlsx) con una hoja por grupo (solo escritorio, cero dependencias)
(() => {
  'use strict';

  const SHEET_INVALID_RE = /[\\/?*[\]:]/g;
  const XML_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

  function escapeXml(value) {
    return String(value ?? '')
      .replace(XML_CTRL_RE, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function sanitizeSheetName(rawName, usedNames) {
    let base = String(rawName || 'Sin sede')
      .replace(SHEET_INVALID_RE, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Sin sede';
    base = base.slice(0, 31).trim() || 'Hoja';

    let candidate = base;
    let suffix = 2;
    while (usedNames.has(candidate.toLocaleLowerCase('es'))) {
      const tag = ` (${suffix++})`;
      candidate = `${base.slice(0, 31 - tag.length).trim()}${tag}`;
    }
    usedNames.add(candidate.toLocaleLowerCase('es'));
    return candidate;
  }

  function colIndexToLetter(index) {
    let n = index + 1;
    let letters = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      letters = String.fromCharCode(65 + rem) + letters;
      n = Math.floor((n - 1) / 26);
    }
    return letters;
  }

  function formatDatePe(value) {
    if (!value) return '';
    const str = String(value).trim();
    const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[3]}/${match[2]}/${match[1]}`;
    return str;
  }

  function resolveEstadoAlumno(a, hoy) {
    if (!a || a.is_active === false) return 'Inactivo';
    let baseDateStr = a.valid_until;
    let isFallback = false;
    if (!baseDateStr && a.created_at) {
      baseDateStr = String(a.created_at).split('T')[0];
      isFallback = true;
    }
    if (!baseDateStr) return 'Sin Pago';
    const fv = new Date(`${String(baseDateStr).slice(0, 10)}T12:00:00Z`);
    if (Number.isNaN(fv.getTime())) return 'Sin Pago';
    fv.setMinutes(fv.getMinutes() + fv.getTimezoneOffset());
    if (isFallback) fv.setMonth(fv.getMonth() + 1);
    return fv >= hoy ? 'Al Día' : 'Vencido';
  }

  function resolveVenceTexto(a) {
    let baseDateStr = a.valid_until;
    let isFallback = false;
    if (!baseDateStr && a.created_at) {
      baseDateStr = String(a.created_at).split('T')[0];
      isFallback = true;
    }
    if (!baseDateStr) return '';
    const fv = new Date(`${String(baseDateStr).slice(0, 10)}T12:00:00Z`);
    if (Number.isNaN(fv.getTime())) return '';
    fv.setMinutes(fv.getMinutes() + fv.getTimezoneOffset());
    if (isFallback) fv.setMonth(fv.getMonth() + 1);
    return fv.toLocaleDateString('es-PE');
  }

  function buildWorksheetXml(headers, rows) {
    const allRows = [headers, ...rows];
    const colWidths = headers.map((h, colIdx) => {
      let maxLen = String(h).length;
      for (let r = 1; r < allRows.length; r++) {
        const val = allRows[r][colIdx];
        const len = String(val ?? '').length;
        if (len > maxLen) maxLen = len;
      }
      return Math.min(Math.max(maxLen + 4, 10), 42);
    });

    const colsXml = colWidths
      .map((width, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`)
      .join('');

    const rowsXml = allRows.map((row, rowIdx) => {
      const rNum = rowIdx + 1;
      const isHeader = rowIdx === 0;
      const styleIdx = isHeader ? 1 : 0;
      const cellsXml = row.map((cell, colIdx) => {
        const ref = `${colIndexToLetter(colIdx)}${rNum}`;
        if (!isHeader && typeof cell === 'number' && Number.isFinite(cell)) {
          return `<c r="${ref}" t="n" s="${styleIdx}"><v>${cell}</v></c>`;
        }
        const text = escapeXml(cell ?? '');
        const preserve = /^\s|\s$/.test(String(cell ?? '')) ? ' xml:space="preserve"' : '';
        return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t${preserve}>${text}</t></is></c>`;
      }).join('');
      const htAttr = isHeader ? ' ht="24" customHeight="1"' : ' ht="19" customHeight="1"';
      return `<row r="${rNum}"${htAttr}>${cellsXml}</row>`;
    }).join('');

    const lastCol = colIndexToLetter(headers.length - 1);
    const lastRow = allRows.length;

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
      `<sheetFormatPr defaultRowHeight="19"/>` +
      `<cols>${colsXml}</cols>` +
      `<sheetData>${rowsXml}</sheetData>` +
      `<autoFilter ref="A1:${lastCol}${lastRow}"/>` +
      `</worksheet>`;
  }

  // CRC32 IEEE 802.3 para empaquetado ZIP Store sin compresión
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function createZipBlob(entries) {
    const encoder = new TextEncoder();
    const now = new Date();
    const dosTime = ((now.getHours() & 0x1F) << 11) | ((now.getMinutes() & 0x3F) << 5) | ((now.getSeconds() >> 1) & 0x1F);
    const dosDate = (((Math.max(now.getFullYear(), 1980) - 1980) & 0x7F) << 9) | (((now.getMonth() + 1) & 0x0F) << 5) | (now.getDate() & 0x1F);

    const localChunks = [];
    const centralChunks = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = encoder.encode(entry.name);
      const dataBytes = typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      // Local File Header (30 bytes + name)
      const localHeader = new ArrayBuffer(30);
      const lv = new DataView(localHeader);
      lv.setUint32(0, 0x04034B50, true);
      lv.setUint16(4, 20, true);       // version needed: 2.0
      lv.setUint16(6, 0x0800, true);   // UTF-8 filename flag
      lv.setUint16(8, 0, true);        // Store (no compression)
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);

      localChunks.push(new Uint8Array(localHeader), nameBytes, dataBytes);

      // Central Directory Header (46 bytes + name)
      const centralHeader = new ArrayBuffer(46);
      const cv = new DataView(centralHeader);
      cv.setUint32(0, 0x02014B50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);

      centralChunks.push(new Uint8Array(centralHeader), nameBytes);
      offset += 30 + nameBytes.length + size;
    }

    const centralSize = centralChunks.reduce((acc, part) => acc + part.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054B50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localChunks, ...centralChunks, new Uint8Array(eocd)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }

  function buildWorkbookXlsxBlob(sheets) {
    const usedNames = new Set();
    const normalizedSheets = sheets.map((s, idx) => ({
      rId: `rId${idx + 1}`,
      sheetId: idx + 1,
      path: `xl/worksheets/sheet${idx + 1}.xml`,
      relTarget: `worksheets/sheet${idx + 1}.xml`,
      name: sanitizeSheetName(s.name, usedNames),
      xml: buildWorksheetXml(s.headers, s.rows),
    }));

    const contentTypesXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      normalizedSheets.map(s => `<Override PartName="/${s.path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
      `</Types>`;

    const rootRelsXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`;

    const workbookXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>` +
      normalizedSheets.map(s => `<sheet name="${escapeXml(s.name)}" sheetId="${s.sheetId}" r:id="${s.rId}"/>`).join('') +
      `</sheets>` +
      `</workbook>`;

    const workbookRelsXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      normalizedSheets.map(s => `<Relationship Id="${s.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${s.relTarget}"/>`).join('') +
      `<Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`;

    // Estilo 0: celda estándar; Estilo 1: encabezado azul marino JR Stars (#091D45) + texto blanco negrita
    const stylesXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="2">` +
      `<font><sz val="11"/><name val="Calibri"/><color rgb="FF0F172A"/></font>` +
      `<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>` +
      `</fonts>` +
      `<fills count="3">` +
      `<fill><patternFill patternType="none"/></fill>` +
      `<fill><patternFill patternType="gray125"/></fill>` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FF091D45"/></patternFill></fill>` +
      `</fills>` +
      `<borders count="2">` +
      `<border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom></border>` +
      `<border><left style="thin"><color rgb="FF091D45"/></left><right style="thin"><color rgb="FF091D45"/></right><top style="thin"><color rgb="FF091D45"/></top><bottom style="medium"><color rgb="FFDA1212"/></bottom></border>` +
      `</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="2">` +
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyBorder="1"><alignment vertical="center"/></xf>` +
      `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` +
      `</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `</styleSheet>`;

    const entries = [
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: rootRelsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
      { name: 'xl/styles.xml', content: stylesXml },
      ...normalizedSheets.map(s => ({ name: s.path, content: s.xml })),
    ];

    return createZipBlob(entries);
  }

  async function exportarAlumnosExcelPorGrupo() {
    if (window.innerWidth <= 768) {
      window.showToast?.('La descarga de Excel está disponible solo en computadora.');
      return;
    }

    const btn = document.getElementById('exportar-alumnos-excel');
    if (btn) btn.disabled = true;

    try {
      let students = [];
      if (window.supabaseClient) {
        const { data, error } = await window.supabaseClient
          .from('students')
          .select('*')
          .order('full_name');
        if (!error && Array.isArray(data)) {
          students = data;
        }
      }
      if (!students.length && typeof window.getAlumnosCache === 'function') {
        students = window.getAlumnosCache() || [];
      }

      if (!students.length) {
        window.showToast?.('No hay alumnos registrados para exportar.', 'error');
        return;
      }

      if (!alumnosGrupos.length) {
        window.showToast?.('No se cargaron los grupos. Actualiza la página e inténtalo de nuevo.', 'error');
        return;
      }

      // Mismo grupo que muestra el filtro de Alumnos; los que no tienen van en la última hoja.
      const grouped = new Map();
      for (const alumno of students) {
        const grupo = grupoDeAlumno(alumno) || null;
        if (!grouped.has(grupo)) grouped.set(grupo, []);
        grouped.get(grupo).push(alumno);
      }

      const texto = v => String(v || '');
      const grupos = Array.from(grouped.keys()).sort((a, b) => (!a) - (!b) || (a && (
        texto(a.sede).localeCompare(texto(b.sede), 'es', { sensitivity: 'base' })
        || texto(a.starts_at).localeCompare(texto(b.starts_at))
        || texto(a.code).localeCompare(texto(b.code), 'es', { numeric: true })
      )));

      const hoy = new Date();
      const headers = [
        'N°',
        'Nombre completo',
        'DNI',
        'Código',
        'Estado',
        'Sede',
        'Horario',
        'Turno',
        'Grupo',
        'Categoría',
        'Fecha nacimiento',
        'Vence',
        'Tarifa mensual (S/)',
        'Apoderado',
        'Celular apoderado',
        'Celular secundario',
        'Observaciones',
      ];

      const sheets = grupos.map(grupo => {
        const list = grouped.get(grupo).slice().sort((a, b) =>
          String(a?.full_name || '').localeCompare(String(b?.full_name || ''), 'es', { sensitivity: 'base' })
        );
        const rows = list.map((a, idx) => {
          const tarifa = a.tarifa_mensual !== null && a.tarifa_mensual !== undefined && a.tarifa_mensual !== ''
            ? Number(a.tarifa_mensual)
            : '';
          return [
            idx + 1,
            a.full_name || '',
            a.dni || '',
            a.codigo_legacy || '',
            resolveEstadoAlumno(a, hoy),
            a.sede || 'Sin sede',
            a.horario || '',
            a.turno || '',
            grupo?.code || a.grupo || '',
            a.categoria || '',
            formatDatePe(a.fecha_nacimiento),
            resolveVenceTexto(a),
            Number.isFinite(tarifa) ? tarifa : '',
            a.parent_name || '',
            a.parent_phone || '',
            a.parent_phone_secondary || '',
            a.notes || '',
          ];
        });
        const sede = grupo && (window.adminSedes?.getAlias?.(grupo.sede) || grupo.sede).replace(/^sede\s+/i, '');
        return { name: grupo ? `${grupo.code} - ${sede}` : 'Sin grupo', headers, rows };
      });

      const blob = buildWorkbookXlsxBlob(sheets);
      const todayStamp = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
      const fileName = `JR_Stars_Alumnos_por_Grupo_${todayStamp}.xlsx`;

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      window.showToast?.(`Excel descargado: ${students.length} alumnos en ${sheets.length} ${sheets.length === 1 ? 'hoja' : 'hojas'}.`);
    } catch (err) {
      console.error('Error exportando Excel por grupo:', err);
      window.showToast?.('No se pudo generar el archivo Excel.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  window.exportarAlumnosExcelPorGrupo = exportarAlumnosExcelPorGrupo;
})();
