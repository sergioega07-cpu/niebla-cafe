/**
 * Niebla · receptor de clientes (Google Apps Script, Web App).
 * Recibe POST {tipo:'quiz'|'pedido'|'club'|'baraja', nombre, whatsapp, respuestas, cafe_recomendado, cafe, molienda}
 * y hace upsert en la pestaña 'Clientes' por whatsapp normalizado.
 * Columnas A:M: whatsapp, nombre, primera_compra, ultima_compra, n_compras, frecuencia_dias,
 * proxima_sugerida, toca_contactar, respuestas_quiz, cafe_recomendado, ultimo_cafe, molienda, actualizado
 * Columnas N:O: correo, cumpleanos (DD-MM)
 */
var SHEET_ID = '1E-HJqX6nPyc2A_-7KnPJOtayT0c40SNTLbrtgF4UjM4';
var TAB = 'Clientes';
var TZ = 'America/Santiago';
var ENVIAR_SALUDO_CLIENTE = false;
var NOTIFICAR_A = 'niebla.tostaduria@gmail.com';
var BARAJA_PREMIOS = {
  NIEBLA10: '10 % de descuento en tu primera compra',
  NIEBLA15: '15 % de descuento en tu primera compra',
  ATELIER10: '10 % de descuento en Atelier de Niebla',
  ATELIER20: '20 % de descuento en Atelier de Niebla'
};

function clean_(v, max) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') v = JSON.stringify(v);
  var s = String(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 200);
  if (/^[=+\-@]/.test(s)) s = "'" + s; // evita inyección de fórmulas
  return s;
}
function normWa_(v) {
  var d = String(v || '').replace(/\D/g, '');
  if (d.indexOf('56') === 0) d = d.slice(2);
  return /^9\d{8}$/.test(d) ? '56' + d : '';
}
function day_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function parseDay_(s) {
  if (s instanceof Date) return s;
  var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function normEmail_(v) {
  if (typeof v !== 'string') return '';
  var s = v.trim().toLowerCase();
  if (s.length > 120 || /^[=+@-]/.test(s)) return '';
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(s) ? s : '';
}
function normBirthday_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'dd-MM');
  var m = String(v || '').replace(/^'/, '').trim().match(/^(\d{1,2})-(\d{1,2})$/);
  if (!m) return '';
  var d = +m[1], mo = +m[2];
  var days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (mo < 1 || mo > 12 || d < 1 || d > days[mo - 1]) return '';
  return ('0' + d).slice(-2) + '-' + ('0' + mo).slice(-2);
}
function ensureColumns_(sh) {
  if (sh.getMaxColumns() < 15) sh.insertColumnsAfter(sh.getMaxColumns(), 15 - sh.getMaxColumns());
  var h = sh.getRange(1, 14, 1, 2).getValues()[0];
  if (!h[0]) sh.getRange(1, 14).setValue('correo');
  if (!h[1]) sh.getRange(1, 15).setValue('cumpleanos');
}
function storedEmail_(v) {
  return typeof v === 'string' ? normEmail_(v) : '';
}

function baraja_(b) {
  var correo = normEmail_(b.correo);
  if (!correo) return out_({ ok: false, error: 'correo' });
  var codigo = String(b.codigo || '');
  if (!Object.prototype.hasOwnProperty.call(BARAJA_PREMIOS, codigo) || b.premio !== BARAJA_PREMIOS[codigo]) {
    return out_({ ok: false, error: 'premio' });
  }
  var premio = BARAJA_PREMIOS[codigo];
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName('Baraja');
  if (!sh) sh = ss.insertSheet('Baraja');
  if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, 5).setValues([['fecha', 'correo', 'premio', 'codigo', 'enviado']]);
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (storedEmail_(data[i][1]) === correo) return out_({ ok: true, skipped: 'correo ya participo' });
  }

  var clientes = ss.getSheetByName(TAB);
  if (clientes) {
    var rows = clientes.getDataRange().getValues();
    for (var j = 1; j < rows.length; j++) {
      if (storedEmail_(rows[j][13]) === correo) {
        ensureColumns_(clientes);
        clientes.getRange(j + 1, 13).setValue(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'));
        clientes.getRange(j + 1, 14).setValue(correo);
      }
    }
  }

  var row = sh.getLastRow() + 1;
  sh.getRange(row, 1, 1, 5).setValues([[Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'), correo, premio, codigo, 'NO']]);
  var whatsapp = 'https://wa.me/56940220026?text=' + encodeURIComponent('Hola Niebla, quiero canjear mi descuento. Mi código es ' + codigo + '.');
  var body = 'Hola:\n\n' +
    'La baraja de Niebla te dio un ' + premio + '.\n\n' +
    'Tu código: ' + codigo + '\n\n' +
    'Cómo canjearlo:\n' +
    '1. Por WhatsApp, envíale este código a Carlos: ' + whatsapp + '\n' +
    '2. Desde https://nieblacoffee.cl, arma tu pedido y agrega este código al mensaje de WhatsApp antes de enviarlo.';
  if (codigo.indexOf('ATELIER') === 0) body += '\nPara reservar tu Atelier de Niebla, menciona este código al escribirnos por WhatsApp.';
  body += '\n\nCarlos te confirmará el descuento. Válido un premio por correo.\n\nNiebla · Tostaduría mágica';
  try {
    MailApp.sendEmail({ to: correo, subject: 'Tu descuento de Niebla: ' + codigo, body: body, name: 'Niebla' });
    sh.getRange(row, 5).setValue('SI');
    return out_({ ok: true });
  } catch (err) {
    console.error('No se pudo enviar el correo de la baraja: ' + err);
    return out_({ ok: true, enviado: false });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var raw = (e && e.postData && e.postData.contents) || '';
    if (raw.length > 5000) return out_({ ok: false, error: 'muy largo' });
    var b = JSON.parse(raw);
    var tipo = ['pedido', 'quiz', 'club', 'baraja'].indexOf(b.tipo) !== -1 ? b.tipo : '';
    if (!tipo) return out_({ ok: false, error: 'tipo' });
    if (tipo === 'baraja') {
      lock.waitLock(10000);
      return baraja_(b);
    }
    var wa = normWa_(b.whatsapp);
    if (tipo === 'club' && (!wa || !clean_(b.nombre, 80))) return out_({ ok: false, error: 'datos' });
    if (!wa) return out_({ ok: true, skipped: 'sin whatsapp' }); // quiz sin whatsapp queda solo local
    var correo = normEmail_(b.correo);
    var cumpleanos = normBirthday_(b.cumpleanos);
    if (tipo === 'club' && !correo) return out_({ ok: false, error: 'correo' });
    if ((tipo === 'club' || b.cumpleanos) && !cumpleanos) return out_({ ok: false, error: 'cumpleanos' });

    lock.waitLock(10000);
    var sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB);
    var data = sh.getDataRange().getValues();
    var rowIdx = -1;
    for (var i = 1; i < data.length; i++) if (normWa_(data[i][0]) === wa) { rowIdx = i; break; }
    var r = rowIdx > 0 ? data[rowIdx].slice(0, 15) : ['', '', '', '', 0, '', '', '', '', '', '', '', '', '', ''];
    while (r.length < 15) r.push('');
    var hoy = new Date();

    r[0] = "'" + wa; // texto, no número
    var nombre = clean_(b.nombre, 80); if (nombre) r[1] = nombre;
    var resp = clean_(b.respuestas, 300); if (resp) r[8] = resp;
    var rec = clean_(b.cafe_recomendado, 120); if (rec) r[9] = rec;
    var mol = clean_(b.molienda, 120); if (mol) r[11] = mol;

    if (tipo === 'pedido') {
      var cafe = clean_(b.cafe, 300); if (cafe) r[10] = cafe;
      if (!r[2]) r[2] = day_(hoy);
      r[3] = day_(hoy);
      var n = (parseInt(r[4], 10) || 0) + 1; r[4] = n;
      var p = parseDay_(r[2]), u = parseDay_(r[3]);
      if (n > 1 && p && u) {
        var f = Math.round((u - p) / 86400000 / (n - 1)); r[5] = f;
        r[6] = day_(new Date(u.getTime() + f * 86400000));
      } else { r[5] = ''; r[6] = ''; }
    }
    if (correo) r[13] = correo;
    var anterior = normBirthday_(r[14]);
    if (cumpleanos) r[14] = "'" + cumpleanos;
    else if (anterior) r[14] = "'" + anterior;
    r[12] = Utilities.formatDate(hoy, TZ, 'yyyy-MM-dd HH:mm');

    ensureColumns_(sh);
    var target = rowIdx > 0 ? rowIdx + 1 : sh.getLastRow() + 1;
    sh.getRange(target, 1, 1, 15).setValues([r]);
    // toca_contactar se recalcula sola cada día
    sh.getRange(target, 8).setFormula('=IF(G' + target + '="","",IF(TODAY()>=IF(ISNUMBER(G' + target + '),G' + target + ',DATEVALUE(G' + target + ')),"SI","NO"))');
    return out_({ ok: true });
  } catch (err) {
    return out_({ ok: false, error: 'invalido' });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function revisarCumpleanos() {
  var hoy = Utilities.formatDate(new Date(), TZ, 'dd-MM');
  var sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB);
  if (!sh) return;
  var data = sh.getDataRange().getValues();
  var clientes = [];
  for (var i = 1; i < data.length; i++) {
    if (normBirthday_(data[i][14]) === hoy) {
      clientes.push({ nombre: String(data[i][1] || '').replace(/^'/, ''), whatsapp: normWa_(data[i][0]), correo: storedEmail_(data[i][13]) });
    }
  }
  if (!clientes.length) return;

  var lineas = clientes.map(function (c) {
    return '- ' + (c.nombre || 'Sin nombre') + (c.whatsapp ? ' | WhatsApp: +' + c.whatsapp : '') + (c.correo ? ' | Correo: ' + c.correo : '');
  });
  MailApp.sendEmail({
    to: NOTIFICAR_A,
    subject: 'Cumpleaños de hoy en Niebla (' + hoy + ')',
    body: 'Clientes que cumplen años hoy:\n\n' + lineas.join('\n'),
    name: 'Niebla'
  });

  if (ENVIAR_SALUDO_CLIENTE) {
    clientes.forEach(function (c) {
      if (!c.correo) return;
      MailApp.sendEmail({
        to: c.correo,
        subject: '¡Feliz cumpleaños de parte de Niebla!',
        body: 'Hola' + (c.nombre ? ' ' + c.nombre : '') + ':\n\nTodo el equipo de Niebla te desea un muy feliz cumpleaños. Que tengas un día lleno de magia.\n\nNiebla · Tostaduría mágica\nhttps://nieblacoffee.cl',
        name: 'Niebla'
      });
    });
  }
}
