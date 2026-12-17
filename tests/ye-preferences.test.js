const assert = require('node:assert/strict');
const { create } = require('../ye-preferences.js');

async function main() {
  let user = { id: 'one', user_metadata: { ye_preferences: { timeZone: 'Europe/Rome', currency: 'EUR' }, notify_prefs: { news: false } } };
  let release, waiting = new Promise(resolve => { release = resolve; }), first = true;
  const sb = { auth: {
    async getUser() { return { data: { user: structuredClone(user) } }; },
    async updateUser({ data }) {
      if (first) { first = false; await waiting; }
      user.user_metadata = { ...user.user_metadata, ...structuredClone(data) };
      return { data: { user: structuredClone(user) } };
    }
  } };
  const settings = create({ sb, currentUser: () => user, setUser: next => { user = next; } });
  const one = settings.update({ language: 'fr' });
  const two = settings.update({ timeZone: 'Europe/Paris' }, { notify_prefs: { news: true } });
  release();
  await Promise.all([one, two]);
  assert.deepEqual(user.user_metadata.ye_preferences, { timeZone: 'Europe/Paris', currency: 'EUR', language: 'fr' });
  assert.equal(user.user_metadata.notify_prefs.news, true);
  sb.auth.getUser = async () => ({ error: new Error('offline') });
  await assert.rejects(settings.update({ language: 'de' }), /offline/);
  sb.auth.getUser = async () => ({ data: { user: structuredClone(user) } });
  await settings.update({ language: 'es' });
  assert.equal(user.user_metadata.ye_preferences.language, 'es', 'queue recovers after failure');
  sb.auth.getUser = async () => ({ data: { user: { id: 'another' } } });
  await assert.rejects(settings.update({ language: 'fr' }), /Sessione cambiata/);
  console.log('Account preference tests passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
