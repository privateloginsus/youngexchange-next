// Mostra i dati di legal-info.js nella pagina dei Termini e nel footer. Nessun dato è scritto qui.
(function () {
  'use strict';
  const FIELDS = [
    ['ragioneSociale', 'Ragione sociale'],
    ['partitaIvaCodiceFiscale', 'Partita IVA e Codice Fiscale'],
    ['partitaIvaEuropea', 'Partita IVA europea (VAT)'],
    ['sedeLegale', 'Sede legale'],
    ['numeroRea', 'Numero REA'],
    ['pec', 'Posta elettronica certificata (PEC)'],
    ['codiceLei', 'Codice LEI (Legal Entity Identifier)'],
    ['codiceAteco', 'Codice ATECO'],
    ['dataCostituzione', 'Data di costituzione'],
    ['emailContatti', 'Email di contatto']
  ];
  const info = window.YE_LEGAL_INFO || {};
  const val = k => String(info[k] == null ? '' : info[k]).trim();

  function valueNode(k) {
    const v = val(k), span = document.createElement('span');
    if (v) span.textContent = v;
    else { span.className = 'ye-legal-empty'; span.textContent = '[da inserire]'; }
    return span;
  }
  function fillList(dl) {
    dl.textContent = '';
    FIELDS.forEach(([k, label]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = label;
      dd.append(valueNode(k));
      dl.append(dt, dd);
    });
  }
  function apply(root) {
    (root || document).querySelectorAll('[data-legal-list]').forEach(fillList);
    (root || document).querySelectorAll('[data-legal-field]').forEach(el => { el.textContent = ''; el.append(valueNode(el.dataset.legalField)); });
    // Ragione sociale accanto al copyright: se vuota non si mostra nulla.
    (root || document).querySelectorAll('[data-legal-company]').forEach(el => {
      const v = val('ragioneSociale');
      el.textContent = v ? ' · ' + v : '';
      el.hidden = !v;
    });
  }
  window.YE_LEGAL = { FIELDS, apply };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => apply());
  else apply();
})();
