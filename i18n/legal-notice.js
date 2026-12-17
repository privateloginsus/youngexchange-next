(() => {
  'use strict';
  const notices = {
    en: 'This document is available in Italian only.',
    fr: 'Ce document est disponible uniquement en italien.',
    de: 'Dieses Dokument ist nur auf Italienisch verfügbar.',
    es: 'Este documento solo está disponible en italiano.'
  };
  let language;
  try { language = localStorage.getItem('yeLanguage'); } catch (e) { return; }
  if (!Object.hasOwn(notices, language)) return;
  const main = document.querySelector('main.legal');
  if (!main) return;
  const notice = document.createElement('p');
  notice.lang = language;
  notice.className = 'ye-legal-language-note';
  notice.textContent = notices[language];
  notice.style.cssText = 'padding:12px 16px;margin:0 0 20px;border:1px solid rgba(134,183,158,.35);border-radius:8px;color:#b8d7c6;background:rgba(10,34,25,.52);font-size:14px;line-height:1.5';
  main.prepend(notice);
})();
