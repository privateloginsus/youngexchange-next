(() => {
  'use strict';
  let language = 'it';
  try {
    if (localStorage.getItem('yeLanguage') === 'en') language = 'en';
  } catch (e) {}
  if (language !== 'en') return;
  const main = document.querySelector('main.legal');
  if (!main) return;
  const notice = document.createElement('p');
  notice.lang = 'en';
  notice.className = 'ye-legal-language-note';
  notice.textContent = 'This document is available in Italian only.';
  notice.style.cssText = 'padding:12px 16px;margin:0 0 20px;border:1px solid rgba(134,183,158,.35);border-radius:8px;color:#b8d7c6;background:rgba(10,34,25,.52);font-size:14px;line-height:1.5';
  main.prepend(notice);
})();
