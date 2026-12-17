(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.YEPreferences = api;
})(globalThis, function () {
  'use strict';
  function create({ sb, currentUser, setUser }) {
    let queue = Promise.resolve();
    function update(patch, extra = {}) {
      const id = currentUser()?.id;
      if (!id) return Promise.reject(new Error('Sessione non disponibile'));
      const job = queue.then(async () => {
        if (currentUser()?.id !== id) throw new Error('Sessione cambiata');
        const fresh = await sb.auth.getUser();
        if (fresh.error) throw fresh.error;
        if (fresh.data?.user?.id !== id || currentUser()?.id !== id) throw new Error('Sessione cambiata');
        const updated = await sb.auth.updateUser({ data: {
          ...extra,
          ye_preferences: { ...fresh.data.user.user_metadata?.ye_preferences, ...patch }
        } });
        if (updated.error) throw updated.error;
        if (!updated.data?.user || updated.data.user.id !== id) throw new Error('Utente non disponibile');
        if (currentUser()?.id === id) setUser(updated.data.user);
        return updated.data.user;
      });
      queue = job.then(() => undefined, () => undefined);
      return job;
    }
    return { update };
  }
  return { create };
});
