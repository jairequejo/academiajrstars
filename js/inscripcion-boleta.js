// Generador de Constancia y Boleta de Inscripción JR Stars en PNG (1080×1560).
(() => {
  const WIDTH = 1080;
  const MIN_HEIGHT = 1560;
  const UNIFORM_LABELS = {
    completo: 'Completo (polo + short + medias)',
    polo: 'Solo polo',
    short: 'Solo short',
    medias: 'Solo medias'
  };
  const COLOR_LABELS = {
    salmon_granate: 'Salmón y granate',
    rojo_azul: 'Rojo y azul',
    ambos: 'Ambos (Salmón y granate + Rojo y azul)'
  };
  const HORARIO_LABELS = {
    LXS: 'Lun · Mié · Sáb',
    LMV: 'Lun · Mié · Vie',
    MJS: 'Mar · Jue · Sáb'
  };

  let lastDataUrl = '';
  let lastBlob = null;
  let lastFile = null;
  let lastFilename = 'boleta-inscripcion-jr-stars.png';
  let lastShareText = '';
  let lastPortalUrl = '';

  function formatIsoToHuman(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || 'Por asignar';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  function calculateAge(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    const [y, m, d] = iso.split('-').map(Number);
    const now = new Date();
    let age = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
    if (age < 0 || age > 99) return '';
    return age === 1 ? '1 año' : `${age} años`;
  }

  function slugify(text) {
    return String(text || 'alumno')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'alumno';
  }

  function loadImageSafe(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth, maxLines = 3) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return ['—'];
    const lines = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
        if (lines.length === maxLines - 1) break;
      }
    }
    if (current && lines.length < maxLines) lines.push(current);
    const consumedWords = lines.join(' ').split(/\s+/).length;
    if (consumedWords < words.length && lines.length) {
      let last = lines[lines.length - 1];
      while (last.length > 3 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[lines.length - 1] = `${last}…`;
    }
    return lines;
  }

  function drawSectionHeader(ctx, title, x, y, width) {
    ctx.fillStyle = '#091d45';
    ctx.font = '800 22px Inter, system-ui, sans-serif';
    ctx.fillText(title.toUpperCase(), x, y);
    ctx.fillStyle = '#f5a623';
    ctx.fillRect(x, y + 10, 58, 4);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(x + 68, y + 11, width - 68, 2);
  }

  function drawField(ctx, label, value, x, y, maxWidth, multiLine = 2) {
    ctx.fillStyle = '#64748b';
    ctx.font = '700 18px Inter, system-ui, sans-serif';
    ctx.fillText(label.toUpperCase(), x, y);
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 25px Inter, system-ui, sans-serif';
    const lines = wrapLines(ctx, value || 'Por asignar', maxWidth, multiLine);
    lines.forEach((line, idx) => {
      ctx.fillText(line, x, y + 31 + idx * 30);
    });
    return lines.length * 30 + 38;
  }

  function dataUrlToBlob(dataUrl) {
    const parts = dataUrl.split(',');
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const bin = atob(parts[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function formatUniformSummary(result) {
    const uni = result?.uniforme || {};
    const promoVariants = result?.promotion?.uniform_variants;
    const isPromoUni = Array.isArray(promoVariants) && promoVariants.length > 0;
    const uniWanted = Boolean(uni.quiere) || isPromoUni;
    if (!uniWanted) {
      return { wanted: false, description: 'No incluido en esta inscripción.', shortText: 'No' };
    }

    let modelLabel = '';
    if (isPromoUni) {
      if (promoVariants.length >= 2) {
        modelLabel = 'Incluidos: Rojo y azul completo + Salmón y granate completo';
      } else {
        const singleColor = COLOR_LABELS[promoVariants[0]] || 'Rojo y azul';
        modelLabel = `Incluido: ${singleColor} completo`;
      }
    } else {
      const tipoLabel = UNIFORM_LABELS[uni.tipo] || uni.tipo || 'Uniforme';
      const colorLabel = COLOR_LABELS[uni.color] || '';
      modelLabel = [tipoLabel, colorLabel].filter(Boolean).join(' · ');
    }

    const parts = [
      modelLabel,
      uni.talla ? `Talla ${uni.talla}` : '',
      uni.nombre ? `Polo: ${uni.nombre}` : '',
      uni.numero !== null && uni.numero !== undefined && uni.numero !== '' ? `Dorsal #${uni.numero}` : '',
      !isPromoUni ? `S/ ${Number(uni.monto || 0).toFixed(2)}` : ''
    ].filter(Boolean);

    const text = parts.join(' · ');
    return { wanted: true, description: text, shortText: text };
  }

  function computePaymentSummary(result) {
    const pagoMat = Number(result?.pagoMat || 0);
    const pagoPrimerMes = Number(result?.pagoPrimerMes || 0);
    const pagoUni = Number(result?.pagoUni || 0);
    const computedExpected = Math.round((pagoMat + pagoPrimerMes + pagoUni) * 100) / 100;
    const rawExpected = (result?.totalEsperado !== undefined && result?.totalEsperado !== null)
      ? Number(result.totalEsperado)
      : (computedExpected > 0 ? computedExpected : Number(result?.totalPagado || 0));
    const totalEsperado = Math.max(0, Math.round((Number.isFinite(rawExpected) ? rawExpected : 0) * 100) / 100);

    const rawPaid = (result?.pagadoHoy !== undefined && result?.pagadoHoy !== null)
      ? Number(result.pagadoHoy)
      : Number(result?.totalPagado ?? totalEsperado);
    const pagadoHoy = Math.max(0, Math.round((Number.isFinite(rawPaid) ? rawPaid : 0) * 100) / 100);

    const rawSaldo = (result?.saldoPendiente !== undefined && result?.saldoPendiente !== null)
      ? Number(result.saldoPendiente)
      : (totalEsperado - pagadoHoy);
    const saldoPendiente = Math.max(0, Math.round((Number.isFinite(rawSaldo) ? rawSaldo : 0) * 100) / 100);

    return { totalEsperado, pagadoHoy, saldoPendiente };
  }

  function resolveTarget(target) {
    const src = target && typeof target === 'object' ? target : {};
    return {
      dataUrl: src.dataUrl !== undefined ? src.dataUrl : lastDataUrl,
      blob: src.blob !== undefined ? src.blob : lastBlob,
      file: src.file !== undefined ? src.file : lastFile,
      filename: src.filename || lastFilename,
      shareText: src.shareText !== undefined ? src.shareText : lastShareText
    };
  }

  function buildWhatsAppText(result) {
    if (!result || typeof result !== 'object') return '';
    const isReceipt = result.isReceipt === true;
    const uniInfo = formatUniformSummary(result);
    const { totalEsperado, pagadoHoy, saldoPendiente } = computePaymentSummary(result);
    const metodo = result.metodo || 'Efectivo';

    if (isReceipt) {
      const lines = [
        `Hola, te compartimos el comprobante de pago de *${result.nombre || 'Alumno'}* en *JR Stars*.`,
        `*Monto pagado (${metodo}):* S/ ${pagadoHoy.toFixed(2)}`
      ];
      if (result.fechaVencimiento) {
        lines.push(`*Vigencia hasta:* ${formatIsoToHuman(String(result.fechaVencimiento).slice(0, 10))}`);
      }
      if (result.portalUrl) {
        lines.push(`*Portal del Jugador:* ${result.portalUrl}`);
      }
      return lines.join('\n');
    }

    const lines = [
      `Hola, te compartimos la boleta de matrícula de *${result.nombre || 'Alumno'}* en *JR Stars*.`
    ];
    if (uniInfo.wanted) {
      lines.push(`*Uniforme:* ${uniInfo.shortText}`);
    }
    if (saldoPendiente > 0) {
      const nota = String(result.deudaNota || '').trim();
      lines.push(
        '*Detalle de pago:*',
        `• Total: S/ ${totalEsperado.toFixed(2)}`,
        `• Pagado hoy (${metodo}): S/ ${pagadoHoy.toFixed(2)}`,
        `• *Saldo pendiente: S/ ${saldoPendiente.toFixed(2)}*` + (nota ? ` (${nota})` : '')
      );
    } else if (pagadoHoy > 0) {
      lines.push(`*Pagado hoy (${metodo}):* S/ ${pagadoHoy.toFixed(2)}`);
    }
    if (result.portalUrl) {
      lines.push(`*Portal del Jugador:* ${result.portalUrl}`);
    }
    lines.push('¡Bienvenidos a JR Stars!');
    return lines.join('\n');
  }

  async function generate(result) {
    if (!result || typeof result !== 'object') return null;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    const [logoImg, photoImg] = await Promise.all([
      loadImageSafe('../img/escudo-192.png'),
      loadImageSafe(result.photoDataUrl || '')
    ]);

    const isReceipt = result.isReceipt === true;
    const margin = 48;
    const cardW = WIDTH - margin * 2;
    const uniInfo = formatUniformSummary(result);
    const { totalEsperado, pagadoHoy, saldoPendiente } = computePaymentSummary(result);
    const showUniCard = !isReceipt || uniInfo.wanted;

    ctx.font = '800 23px Inter, system-ui, sans-serif';
    const uniLines = uniInfo.wanted ? wrapLines(ctx, uniInfo.description, cardW - 64, 3) : [];

    const headerH = 232;
    const studentCardH = 496;
    const parentCardH = 230;
    const uniCardH = uniInfo.wanted ? Math.max(152, 92 + uniLines.length * 30 + 26) : 102;
    const payCardY = 278 + studentCardH + 26 + parentCardH + 26 + (showUniCard ? uniCardH + 26 : 0);

    const nextMonthLabel = result.mesSiguiente || 'próximo mes';
    const nextFeeText = `Próxima mensualidad regular (S/ ${Number(result.pagoMesRegular || 0).toFixed(2)}): ${nextMonthLabel} (hasta el 15 de cada mes).`;
    ctx.font = '700 20px Inter, system-ui, sans-serif';
    const nextFeeLines = wrapLines(ctx, nextFeeText, cardW - 64, 2);

    const vencHuman = formatIsoToHuman(String(result.fechaVencimiento || '').slice(0, 10));
    const promoLabel = result.promotion?.label || 'Verano: enero y febrero 2027';
    const rows = isReceipt
      ? [
          [
            result.fechaVencimiento ? `Mensualidad (hasta ${vencHuman})` : 'Mensualidad / Entrenamiento',
            `S/ ${Number(result.pagoPrimerMes ?? pagadoHoy ?? 0).toFixed(2)}`,
            false
          ]
        ]
      : [
          ['Matrícula', `S/ ${Number(result.pagoMat || 0).toFixed(2)}`, false],
          [result.promotion ? promoLabel : `Entrenamiento (hasta ${vencHuman})`, `S/ ${Number(result.pagoPrimerMes || 0).toFixed(2)}`, false],
          ['Uniforme', `S/ ${Number(result.pagoUni || 0).toFixed(2)}`, false]
        ];
    if (saldoPendiente > 0) {
      rows.push([isReceipt ? 'Total del pago' : 'Total de inscripción', `S/ ${totalEsperado.toFixed(2)}`, true]);
    }

    const rowsStartOffset = 96;
    const rowStep = 42;
    const totalBoxOffset = rowsStartOffset + rows.length * rowStep + 10;
    const totalBoxH = 84;
    const deudaNota = String(result.deudaNota || '').trim();
    ctx.font = '600 18px Inter, system-ui, sans-serif';
    const deudaNotaLines = (saldoPendiente > 0 && deudaNota)
      ? wrapLines(ctx, `Nota: ${deudaNota}`, cardW - 104, 2)
      : [];
    const saldoBoxOffset = totalBoxOffset + totalBoxH + 14;
    const saldoBoxH = saldoPendiente > 0
      ? (deudaNotaLines.length ? 78 + deudaNotaLines.length * 24 + 8 : 78)
      : 0;
    const nextFeeOffset = saldoPendiente > 0
      ? (saldoBoxOffset + saldoBoxH + 28)
      : (totalBoxOffset + totalBoxH + 38);
    const payCardH = nextFeeOffset + (nextFeeLines.length * 28) + 18;
    const payCardBottom = payCardY + payCardH;
    const finalHeight = Math.max(MIN_HEIGHT, payCardBottom + 118);

    canvas.width = WIDTH;
    canvas.height = finalHeight;

    // Fondo general
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, WIDTH, finalHeight);

    // Encabezado oficial JR Stars (azul marino + dorado, sin rojo sobre azul)
    ctx.fillStyle = '#091d45';
    ctx.fillRect(0, 0, WIDTH, headerH);
    ctx.fillStyle = '#f5a623';
    ctx.fillRect(0, headerH, WIDTH, 10);

    if (logoImg) {
      const box = 132;
      const natW = logoImg.naturalWidth || logoImg.width || box;
      const natH = logoImg.naturalHeight || logoImg.height || box;
      const scale = Math.min(box / natW, box / natH);
      const drawW = Math.round(natW * scale);
      const drawH = Math.round(natH * scale);
      const drawX = 50 + Math.round((box - drawW) / 2);
      const drawY = 50 + Math.round((box - drawH) / 2);
      ctx.save();
      ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
      ctx.restore();
    }

    const headerTextX = logoImg ? 202 : 56;
    ctx.fillStyle = '#f5a623';
    ctx.font = '800 21px Inter, system-ui, sans-serif';
    ctx.fillText('ACADEMIA DE FÚTBOL JR STARS · CAJAMARCA', headerTextX, 82);

    ctx.fillStyle = '#ffffff';
    if (isReceipt) {
      ctx.font = '900 40px Inter, system-ui, sans-serif';
      ctx.fillText('CONSTANCIA DE PAGO', headerTextX, 134);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '800 28px Inter, system-ui, sans-serif';
      ctx.fillText('RECIBO DE MENSUALIDAD', headerTextX, 180);
    } else {
      ctx.font = '900 40px Inter, system-ui, sans-serif';
      ctx.fillText('CONSTANCIA Y BOLETA', headerTextX, 134);
      ctx.fillText('DE INSCRIPCIÓN', headerTextX, 182);
    }

    const shortCode = String(result.studentId || '').slice(0, 8).toUpperCase() || 'REGISTRO';
    const emittedDate = new Intl.DateTimeFormat('es-PE', {
      day: '2-digit', month: '2-digit', year: 'numeric'
    }).format(result.createdAt ? new Date(result.createdAt) : new Date());

    ctx.textAlign = 'right';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 20px Inter, system-ui, sans-serif';
    ctx.fillText(`N.º #${shortCode}`, WIDTH - 54, 92);
    ctx.fillText(`Emitida: ${emittedDate}`, WIDTH - 54, 124);
    ctx.textAlign = 'left';

    let cursorY = 278;

    // ── Tarjeta 1: Datos del alumno (+ Foto carné si existe) ──
    ctx.fillStyle = '#ffffff';
    drawRoundedRect(ctx, margin, cursorY, cardW, studentCardH, 24);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#cbd5e1';
    ctx.stroke();

    drawSectionHeader(ctx, 'Datos del alumno', margin + 32, cursorY + 46, cardW - 64);

    const hasPhoto = Boolean(photoImg);
    const photoW = 216;
    const photoH = 288;
    const photoX = margin + cardW - 32 - photoW;
    const photoY = cursorY + 88;
    const infoW = hasPhoto ? (cardW - 64 - photoW - 28) : (cardW - 64);

    if (hasPhoto) {
      const pNatW = photoImg.naturalWidth || photoImg.width || photoW;
      const pNatH = photoImg.naturalHeight || photoImg.height || photoH;
      const targetRatio = photoW / photoH;
      const srcRatio = pNatW / pNatH;
      let sx = 0;
      let sy = 0;
      let sw = pNatW;
      let sh = pNatH;
      if (srcRatio > targetRatio) {
        sw = pNatH * targetRatio;
        sx = (pNatW - sw) / 2;
      } else if (srcRatio < targetRatio) {
        sh = pNatW / targetRatio;
        sy = (pNatH - sh) / 2;
      }
      ctx.save();
      drawRoundedRect(ctx, photoX, photoY, photoW, photoH, 16);
      ctx.clip();
      ctx.drawImage(photoImg, sx, sy, sw, sh, photoX, photoY, photoW, photoH);
      ctx.restore();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#153a79';
      drawRoundedRect(ctx, photoX, photoY, photoW, photoH, 16);
      ctx.stroke();
    }

    const col1X = margin + 32;
    const halfW = Math.floor((infoW - 24) / 2);
    const col2X = col1X + halfW + 24;

    drawField(ctx, 'Alumno', result.nombre || 'Sin nombre', col1X, cursorY + 98, infoW, 2);

    const birthHuman = result.fechaNacimiento ? formatIsoToHuman(result.fechaNacimiento) : 'Por asignar';
    const ageText = calculateAge(result.fechaNacimiento);
    const nacText = ageText ? `${birthHuman} (${ageText})` : birthHuman;

    drawField(ctx, 'DNI', result.dni || 'Sin DNI', col1X, cursorY + 196, halfW, 1);
    drawField(ctx, 'Nacimiento', nacText, col2X, cursorY + 196, halfW, 1);

    const sedeFull = result.sede
      ? (result.sedeAlias && result.sedeAlias !== result.sede ? `${result.sede} (${result.sedeAlias})` : result.sede)
      : 'Por asignar';
    const horarioText = HORARIO_LABELS[result.horario] || result.horario || 'Por asignar';
    const turnoText = result.turno ? (result.turno.charAt(0).toUpperCase() + result.turno.slice(1)) : 'Por asignar';
    const grupoCat = [
      result.categoria ? `Cat. ${result.categoria}` : '',
      result.grupo ? `Grupo ${result.grupo}` : ''
    ].filter(Boolean).join(' · ') || 'Por asignar';

    drawField(ctx, 'Sede', sedeFull, col1X, cursorY + 286, halfW, 1);
    drawField(ctx, 'Categoría / Grupo', grupoCat, col2X, cursorY + 286, halfW, 1);
    drawField(ctx, 'Días y turno', result.trainingGroup ? `${result.trainingGroup.label}. ${result.trainingGroup.saturday_note || ''}` : `${horarioText} · ${turnoText}`, col1X, cursorY + 374, infoW, 3);

    cursorY += studentCardH + 26;

    // ── Tarjeta 2: Apoderado y observaciones ──
    ctx.fillStyle = '#ffffff';
    drawRoundedRect(ctx, margin, cursorY, cardW, parentCardH, 24);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#cbd5e1';
    ctx.stroke();

    drawSectionHeader(ctx, 'Apoderado y contacto', margin + 32, cursorY + 46, cardW - 64);

    const pHalf = Math.floor((cardW - 88) / 2);
    const pCol2 = margin + 32 + pHalf + 24;
    const phoneCombined = [result.telefono, result.telefonoAlternativo].filter(Boolean).join(' / ') || 'No registrado';
    drawField(ctx, 'Apoderado', result.apoderado || 'No registrado', margin + 32, cursorY + 96, pHalf, 1);
    drawField(ctx, 'Celular / WhatsApp', phoneCombined, pCol2, cursorY + 96, pHalf, 1);
    drawField(ctx, 'Observación / Nota', result.observacion || 'Sin observaciones', margin + 32, cursorY + 172, cardW - 64, 1);

    cursorY += parentCardH + 26;

    if (showUniCard) {
      // ── Tarjeta 3: Uniforme (si pidió) o espacio optimizado ──
      ctx.fillStyle = '#ffffff';
      drawRoundedRect(ctx, margin, cursorY, cardW, uniCardH, 24);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#cbd5e1';
      ctx.stroke();

      drawSectionHeader(ctx, 'Uniforme', margin + 32, cursorY + 42, cardW - 64);
      if (uniInfo.wanted) {
        ctx.fillStyle = '#0f172a';
        ctx.font = '800 23px Inter, system-ui, sans-serif';
        uniLines.forEach((line, idx) => {
          ctx.fillText(line, margin + 32, cursorY + 92 + idx * 30);
        });
      } else {
        ctx.fillStyle = '#475569';
        ctx.font = '700 22px Inter, system-ui, sans-serif';
        ctx.fillText('No incluido en esta inscripción.', margin + 32, cursorY + 80);
      }

      cursorY += uniCardH + 26;
    }

    // ── Tarjeta 4: Boleta de pago (altura calculada sin colisiones) ──
    ctx.fillStyle = '#ffffff';
    drawRoundedRect(ctx, margin, cursorY, cardW, payCardH, 24);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#cbd5e1';
    ctx.stroke();

    drawSectionHeader(ctx, isReceipt ? 'Detalle del pago' : 'Boleta de pago inicial', margin + 32, cursorY + 46, cardW - 64);

    let lineY = cursorY + rowsStartOffset;
    rows.forEach(([label, amount, isBold]) => {
      if (isBold) {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(margin + 32, lineY - 28, cardW - 64, 1.5);
      }
      ctx.fillStyle = isBold ? '#091d45' : '#334155';
      ctx.font = isBold ? '800 22px Inter, system-ui, sans-serif' : '600 22px Inter, system-ui, sans-serif';
      ctx.fillText(label, margin + 32, lineY);
      ctx.textAlign = 'right';
      ctx.fillStyle = isBold ? '#091d45' : '#0f172a';
      ctx.font = '800 23px Inter, system-ui, sans-serif';
      ctx.fillText(amount, margin + cardW - 32, lineY);
      ctx.textAlign = 'left';
      lineY += rowStep;
    });

    // Caja pagado hoy azul marino
    const totalBoxY = cursorY + totalBoxOffset;
    ctx.fillStyle = '#091d45';
    drawRoundedRect(ctx, margin + 28, totalBoxY, cardW - 56, totalBoxH, 16);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 23px Inter, system-ui, sans-serif';
    const paidBoxLabel = isReceipt
      ? `MONTO PAGADO (${result.metodo || 'Efectivo'})`
      : (saldoPendiente > 0
        ? `PAGADO HOY (${result.metodo || 'Efectivo'})`
        : `TOTAL ABONADO HOY (${result.metodo || 'Efectivo'})`);
    ctx.fillText(paidBoxLabel, margin + 52, totalBoxY + 51);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f5a623';
    ctx.font = '900 34px Inter, system-ui, sans-serif';
    ctx.fillText(`S/ ${pagadoHoy.toFixed(2)}`, margin + cardW - 52, totalBoxY + 54);
    ctx.textAlign = 'left';

    if (saldoPendiente > 0) {
      const saldoBoxY = cursorY + saldoBoxOffset;
      ctx.fillStyle = '#fef3c7';
      drawRoundedRect(ctx, margin + 28, saldoBoxY, cardW - 56, saldoBoxH, 14);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#d97706';
      ctx.stroke();

      ctx.fillStyle = '#92400e';
      ctx.font = '800 22px Inter, system-ui, sans-serif';
      ctx.fillText('SALDO PENDIENTE POR PAGAR', margin + 52, saldoBoxY + 46);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#991b1b';
      ctx.font = '900 30px Inter, system-ui, sans-serif';
      ctx.fillText(`S/ ${saldoPendiente.toFixed(2)}`, margin + cardW - 52, saldoBoxY + 49);
      ctx.textAlign = 'left';

      if (deudaNotaLines.length) {
        ctx.fillStyle = '#78350f';
        ctx.font = '600 18px Inter, system-ui, sans-serif';
        deudaNotaLines.forEach((line, idx) => {
          ctx.fillText(line, margin + 52, saldoBoxY + 78 + idx * 24);
        });
      }
    }

    const nextFeeY = cursorY + nextFeeOffset;
    ctx.fillStyle = '#153a79';
    ctx.font = '700 20px Inter, system-ui, sans-serif';
    nextFeeLines.forEach((line, idx) => {
      ctx.fillText(line, margin + 32, nextFeeY + idx * 28);
    });

    // Pie de confirmación (siempre debajo de Tarjeta 4 con >= 52px de aire)
    const footerY1 = finalHeight - 66;
    const footerY2 = finalHeight - 34;
    ctx.fillStyle = '#475569';
    ctx.font = '600 19px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      'Por favor revisa que todos los datos sean correctos. Si hay algún cambio, escríbenos.',
      WIDTH / 2,
      footerY1
    );
    ctx.fillStyle = '#091d45';
    ctx.font = '800 19px Inter, system-ui, sans-serif';
    ctx.fillText('academiajrstars.com  ·  WhatsApp +51 955 515 693', WIDTH / 2, footerY2);
    ctx.textAlign = 'left';

    lastDataUrl = canvas.toDataURL('image/png');
    lastFilename = `boleta-jr-stars-${slugify(result.nombre)}.png`;
    lastPortalUrl = result.portalUrl || '';
    lastShareText = buildWhatsAppText(result) || result.whatsappText || `Constancia y boleta de inscripción JR Stars — ${result.nombre || 'Alumno'}`;

    lastBlob = await new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob || dataUrlToBlob(lastDataUrl)), 'image/png');
    });
    try {
      lastFile = new File([lastBlob], lastFilename, { type: 'image/png' });
    } catch {
      lastFile = null;
    }

    return {
      dataUrl: lastDataUrl,
      filename: lastFilename,
      blob: lastBlob,
      file: lastFile,
      shareText: lastShareText
    };
  }

  function download(target) {
    const t = resolveTarget(target);
    if (!t.dataUrl && !t.blob) return false;
    const link = document.createElement('a');
    let objectUrl = '';
    if (t.blob) {
      objectUrl = URL.createObjectURL(t.blob);
      link.href = objectUrl;
    } else {
      link.href = t.dataUrl;
    }
    link.download = t.filename;
    document.body.append(link);
    link.click();
    link.remove();
    if (objectUrl) {
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
    }
    return true;
  }

  function canShareFile(target) {
    const t = resolveTarget(target);
    try {
      return Boolean(t.file && navigator.canShare && navigator.canShare({ files: [t.file] }));
    } catch {
      return false;
    }
  }

  async function copyText(text = lastShareText) {
    const content = String(text || '').trim();
    if (!content) return false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = content;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  async function copyImage(target) {
    const t = resolveTarget(target);
    if (!t.blob) return false;
    try {
      if (navigator.clipboard?.write && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': t.blob })]);
        return true;
      }
    } catch {}
    return false;
  }

  async function share(target) {
    const t = resolveTarget(target);
    if (!canShareFile(t)) return { ok: false, reason: 'unsupported' };
    const copiedText = await copyText(t.shareText);
    try {
      await navigator.share({
        files: [t.file],
        title: 'Boleta JR Stars',
        text: t.shareText
      });
      return { ok: true, copiedText };
    } catch (error) {
      if (error?.name === 'AbortError') {
        return { ok: false, cancelled: true, copiedText };
      }
      // Algunos dispositivos rechazan compartir files + text a la vez; reintentamos solo el PNG (el texto ya quedó copiado).
      try {
        await navigator.share({
          files: [t.file],
          title: 'Boleta JR Stars'
        });
        return { ok: true, copiedText };
      } catch (retryError) {
        return { ok: false, cancelled: retryError?.name === 'AbortError', copiedText };
      }
    }
  }

  async function prepareForWhatsApp(target) {
    const t = resolveTarget(target);
    if (!t.blob) return false;
    if (await copyImage(t)) return true;
    download(t);
    return false;
  }

  function clear() {
    lastDataUrl = '';
    lastBlob = null;
    lastFile = null;
    lastFilename = 'boleta-inscripcion-jr-stars.png';
    lastShareText = '';
    lastPortalUrl = '';
  }

  window.inscripcionBoleta = {
    generate,
    buildWhatsAppText,
    download,
    share,
    canShareFile,
    copyImage,
    copyText,
    prepareForWhatsApp,
    getDataUrl: () => lastDataUrl,
    getFilename: () => lastFilename,
    getShareText: () => lastShareText,
    getPortalUrl: () => lastPortalUrl,
    clear
  };
})();
