(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.YESupport = api;
})(globalThis, function (root) {
  'use strict';

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const normalize = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
  const words = value => normalize(value).match(/[\p{L}\p{N}]+/gu) || [];
  function highlight(value, terms) {
    const text = String(value), map = [], normalized = [];
    let offset = 0;
    for (const char of text) {
      const start = offset;
      offset += char.length;
      const part = normalize(char);
      normalized.push(part);
      for (let i = 0; i < part.length; i++) map.push([start, offset]);
    }
    const plain = normalized.join(''), ranges = [];
    for (const term of terms) {
      let from = 0, index;
      while ((index = plain.indexOf(term, from)) !== -1) {
        ranges.push([map[index][0], map[index + term.length - 1][1]]);
        from = index + term.length;
      }
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const range of ranges) {
      const last = merged[merged.length - 1];
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push(range);
    }
    let output = '', pos = 0;
    for (const [start, end] of merged) {
      output += esc(text.slice(pos, start)) + '<mark>' + esc(text.slice(start, end)) + '</mark>';
      pos = end;
    }
    return output + esc(text.slice(pos));
  }
  function filterQuestions(categories, query, category) {
    const terms = words(query), matches = [];
    for (const group of categories) {
      if (!terms.length && category && group.id !== category) continue;
      for (const question of group.questions) {
        const text = normalize([group.title, question.question, question.answer, ...question.steps].join(' '));
        if (terms.every(term => text.includes(term))) matches.push({ group, question });
      }
    }
    return matches;
  }
  function isOpen(schedule, date) {
    if (!schedule || !Array.isArray(schedule.days) || !schedule.days.length ||
        !schedule.days.every(day => Number.isInteger(day) && day >= 0 && day <= 6) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.start || '') ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.end || '') || schedule.start >= schedule.end ||
        !schedule.timeZone) return null;
    let parts;
    try {
      parts = new Intl.DateTimeFormat('en-US', { timeZone: schedule.timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      console.error('Invalid support schedule:', error);
      return null;
    }
    const get = type => parts.find(part => part.type === type)?.value;
    const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
    const time = get('hour') + ':' + get('minute');
    return schedule.days.includes(day) && time >= schedule.start && time < schedule.end;
  }

  let host = null, ctx = null, timer = null, mode = 'chat';
  const state = { category: '', query: '', expanded: '', feedback: {}, request: '', requestTopic: '' };
  const content = () => root.YE_SUPPORT_CONTENT[ctx.language()] || root.YE_SUPPORT_CONTENT.en || root.YE_SUPPORT_CONTENT.it;
  const localized = value => value && (value[ctx.language()] || value.en || value.it) || '';
  function statusHtml() {
    const c = content(), contacts = ctx.contacts() || {}, available = isOpen(contacts.schedule, new Date());
    const chat = !ctx.chatConfigured() ? c.chatUnconfigured : available === null ? c.chatUnknown : available ? c.chatAvailable : c.chatOutside;
    const market = ctx.prices();
    return '<h3>' + esc(c.service) + '</h3><div class="yes-status-row"><span>' + esc(c.prices) + '</span><strong class="' + (market?.live ? 'yes-ok' : '') + '">' + esc(market?.live ? c.yes : c.no) + '</strong></div>' +
      '<p class="yes-service-chat ' + (available && ctx.chatConfigured() ? 'yes-ok' : '') + '">' + esc(chat) + '</p>' +
      (localized(contacts.hours) ? '<p>' + esc(c.hours) + ': ' + esc(localized(contacts.hours)) + '</p>' : '') +
      (localized(contacts.responseTime) ? '<p>' + esc(c.responseTime) + ': ' + esc(localized(contacts.responseTime)) + '</p>' : '');
  }
  function questionHtml(group, q, terms, faq, c) {
    const expanded = state.expanded === q.id, vote = state.feedback[q.id];
    const snippets = !faq && terms.length ? [q.answer, ...q.steps].filter(text => terms.some(term => normalize(text).includes(term))).slice(0, 2) : [];
    return '<article class="yes-question"><button type="button" class="yes-question-toggle" data-yes-question="' + esc(q.id) + '" aria-expanded="' + expanded + '" aria-controls="yes-answer-' + esc(q.id) + '"><span>' +
      (!faq ? '<small>' + highlight(group.title, terms) + '</small>' : '') + highlight(q.question, terms) +
      snippets.map(text => '<small class="yes-match">' + highlight(text, terms) + '</small>').join('') + '</span><span aria-hidden="true">' + (expanded ? '−' : '+') + '</span></button>' +
      '<div id="yes-answer-' + esc(q.id) + '" class="yes-answer"' + (expanded ? '' : ' hidden') + '><p>' + highlight(q.answer, terms) + '</p><ol>' + q.steps.map(step => '<li>' + highlight(step, terms) + '</li>').join('') + '</ol>' +
      (q.action ? '<button type="button" class="yc-btn yes-action" data-yes-action="' + esc(q.action) + '">' + esc(q.actionLabel) + ' →</button>' : '') +
      '<div class="yes-feedback"><strong>' + esc(c.helpful) + '</strong>' +
      (vote === 'yes' ? '<p role="status" tabindex="-1" data-yes-feedback-status>' + esc(c.thanks) + '</p>' : vote === 'no' ? '<div role="status" tabindex="-1" data-yes-feedback-status><p>' + esc(c.talk) + '</p><div class="yes-feedback-buttons"><button type="button" class="yc-btn" data-yes-chat="' + esc(q.id) + '">' + esc(c.openChat) + '</button>' +
        (!faq ? '<button type="button" class="yc-btn" data-yes-request="' + esc(q.id) + '">' + esc(c.request) + '</button>' : '') + '</div></div>' :
        '<div class="yes-feedback-buttons"><button type="button" class="yc-btn" data-yes-vote="yes" data-yes-id="' + esc(q.id) + '">' + esc(c.yes) + '</button><button type="button" class="yc-btn" data-yes-vote="no" data-yes-id="' + esc(q.id) + '">' + esc(c.no) + '</button></div>') +
      '</div></div></article>';
  }
  function renderResults() {
    const box = host.querySelector('[data-yes-results]');
    if (!box) return;
    const c = content(), terms = words(state.query);
    if (mode === 'faq') {
      const matches = filterQuestions(c.categories, state.query, '');
      box.innerHTML = matches.length ? c.categories.map(group => {
        const questions = matches.filter(item => item.group.id === group.id);
        return questions.length ? '<section class="yes-faq-group"><h3>' + esc(group.title) + '</h3>' +
          questions.map(item => questionHtml(group, item.question, terms, true, c)).join('') + '</section>' : '';
      }).join('') : '<p class="yes-empty">' + esc(c.noResults) + '</p>';
      return;
    }
    if (!terms.length && !state.category) { box.innerHTML = ''; return; }
    const matches = filterQuestions(c.categories, state.query, state.category);
    box.innerHTML = '<h3>' + esc(c.results) + '</h3>' + (matches.length ? matches.map(({ group, question }) => questionHtml(group, question, terms, false, c)).join('') : '<p class="yes-empty">' + esc(c.noResults) + '</p>');
  }
  function faqContactsHtml() {
    const c = content(), contacts = ctx.contacts() || {};
    const email = String(contacts.email || '').trim(), phone = String(contacts.phone || '').trim();
    const tel = phone.replace(/[\s().-]/g, '');
    const emailRow = email ? '<p><strong>' + esc(c.email) + ':</strong> ' + (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email) ? '<a href="mailto:' + esc(email) + '">' + esc(email) + '</a>' : esc(email)) + '</p>' : '';
    const phoneRow = phone ? '<p><strong>' + esc(c.phone) + ':</strong> ' + (/^\+?[0-9]+$/.test(tel) ? '<a href="tel:' + esc(tel) + '">' + esc(phone) + '</a>' : esc(phone)) + '</p>' : '';
    const hours = localized(contacts.hours), responseTime = localized(contacts.responseTime);
    return '<section class="yes-contact"><h3>' + esc(c.notFoundTitle) + '</h3><p>' + esc(c.notFoundIntro) + '</p>' +
      emailRow + phoneRow +
      (hours ? '<p><strong>' + esc(c.hours) + ':</strong> ' + esc(hours) + '</p>' : '') +
      (responseTime ? '<p><strong>' + esc(c.responseTime) + ':</strong> ' + esc(responseTime) + '</p>' : '') +
      '<button type="button" class="yc-btn pri" data-yes-chat="">' + esc(c.openChat) + '</button></section>';
  }
  function render() {
    if (!host) return;
    const c = content();
    if (mode === 'requests') {
      host.innerHTML = '<section class="yes-request"><h3>' + esc(c.requestTitle) + '</h3><p>' + esc(c.requestIntro) + '</p><label for="yesRequestMessage">' + esc(c.requestLabel) + '</label><textarea id="yesRequestMessage" rows="6" aria-describedby="yesRequestHint">' + esc(state.request) + '</textarea><p id="yesRequestHint">' + esc(c.requestHint) + '</p><p role="alert" data-yes-error></p><button type="button" class="yc-btn pri" data-yes-submit>' + esc(c.openChat) + '</button></section>';
      return;
    }
    if (mode === 'faq') {
      host.innerHTML = '<section class="yes-home yes-faq"><div class="yes-hero"><span class="yes-eyebrow">' + esc(c.eyebrow) + '</span><h2>' + esc(c.faqTitle) + '</h2><p>' + esc(c.faqIntro) + '</p><label class="yes-search-label" for="yesSearch">' + esc(c.faqSearch) + '</label><input id="yesSearch" type="search" class="yc-in" autocomplete="off" placeholder="' + esc(c.faqSearch) + '" value="' + esc(state.query) + '"></div>' +
        '<div data-yes-results role="region" aria-live="polite" aria-label="' + esc(c.faqTitle) + '"></div>' + faqContactsHtml() + '</section>';
      renderResults();
      return;
    }
    host.innerHTML = '<section class="yes-home"><div class="yes-hero"><span class="yes-eyebrow">' + esc(c.eyebrow) + '</span><h2>' + esc(c.title) + '</h2><p>' + esc(c.intro) + '</p><label class="yes-search-label" for="yesSearch">' + esc(c.search) + '</label><input id="yesSearch" type="search" class="yc-in" autocomplete="off" placeholder="' + esc(c.search) + '" value="' + esc(state.query) + '"></div>' +
      '<h3>' + esc(c.topics) + '</h3><div class="yes-topics">' + c.categories.map(group => '<button type="button" class="yes-topic' + (state.category === group.id ? ' is-selected' : '') + '" data-yes-category="' + esc(group.id) + '" aria-pressed="' + (state.category === group.id) + '"><span class="yes-topic-icon" aria-hidden="true">' + esc(group.icon) + '</span><span>' + esc(group.title) + '</span><span aria-hidden="true">→</span></button>').join('') + '</div>' +
      '<div class="yes-warning"><span aria-hidden="true">♢</span><p>' + esc(c.security) + '</p></div><section class="yes-service" data-yes-service aria-live="polite">' + statusHtml() + '</section><div data-yes-results role="region" aria-live="polite" aria-label="' + esc(c.results) + '"></div>' +
      '<div class="yes-footer"><span>' + esc(c.talk) + '</span><button type="button" class="yc-btn" data-yes-chat="">' + esc(c.openChat) + ' ↗</button></div></section>';
    renderResults();
  }
  function findQuestion(id) {
    for (const group of content().categories) {
      const question = group.questions.find(item => item.id === id);
      if (question) return { group, question };
    }
    return null;
  }
  function contextText(item) {
    const c = content();
    return item ? c.topicLabel + ': ' + item.group.title + '\n' + c.questionLabel + ': ' + item.question.question : '';
  }
  function onInput(event) {
    if (event.target.id === 'yesSearch') {
      state.query = event.target.value;
      state.expanded = '';
      renderResults();
    } else if (event.target.id === 'yesRequestMessage') state.request = event.target.value;
  }
  function onClick(event) {
    const button = event.target.closest('button');
    if (!button || !host.contains(button)) return;
    if (button.hasAttribute('data-yes-category')) {
      state.category = button.dataset.yesCategory;
      state.query = ''; state.expanded = '';
      render();
      host.querySelector('[data-yes-question]')?.focus();
    } else if (button.hasAttribute('data-yes-question')) {
      const id = button.dataset.yesQuestion;
      state.expanded = state.expanded === id ? '' : id;
      renderResults();
      host.querySelector('[data-yes-question="' + id + '"]')?.focus();
    } else if (button.hasAttribute('data-yes-vote')) {
      state.feedback[button.dataset.yesId] = button.dataset.yesVote;
      renderResults();
      host.querySelector('[data-yes-feedback-status]')?.focus();
    } else if (button.hasAttribute('data-yes-action')) ctx.go(button.dataset.yesAction);
    else if (button.hasAttribute('data-yes-chat')) {
      const item = findQuestion(button.dataset.yesChat);
      ctx.openChat(item ? item.group.title : '', contextText(item));
    } else if (button.hasAttribute('data-yes-request')) {
      const item = findQuestion(button.dataset.yesRequest);
      state.request = contextText(item) + '\n\n';
      state.requestTopic = item ? item.group.title : '';
      ctx.openRequests();
    } else if (button.hasAttribute('data-yes-submit')) {
      const message = state.request.trim();
      if (!message) { host.querySelector('[data-yes-error]').textContent = content().requestEmpty; host.querySelector('#yesRequestMessage').focus(); return; }
      ctx.openChat(state.requestTopic, message);
    }
  }
  function unmount() {
    if (host) { host.removeEventListener('click', onClick); host.removeEventListener('input', onInput); }
    clearInterval(timer); timer = null; host = null;
  }
  function mount(element, nextMode, options) {
    const changedMode = mode !== nextMode;
    unmount();
    if (changedMode) Object.assign(state, { category: '', query: '', expanded: '' });
    host = element; ctx = options; mode = nextMode;
    host.addEventListener('click', onClick); host.addEventListener('input', onInput);
    render();
    if (mode === 'chat') timer = setInterval(() => {
      const service = host && host.querySelector('[data-yes-service]');
      if (service) { const html = statusHtml(); if (service.innerHTML !== html) service.innerHTML = html; }
    }, 1000);
  }
  function reset() {
    unmount();
    Object.assign(state, { category: '', query: '', expanded: '', feedback: {}, request: '', requestTopic: '' });
  }
  return { isOpen, words, highlight, filterQuestions, mount, unmount, reset, refresh: render };
});
