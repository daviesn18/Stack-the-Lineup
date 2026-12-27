// The bot check (Cloudflare Turnstile) for email sign-in, sign-up, resend and
// password reset. Supabase asks for its token on every platform once CAPTCHA
// protection is on. The website runs this file itself; the iPhone and Android
// apps open bot-check.html in a web view, so the key lives only here and can
// change without an app release.
//
// SITE_KEY is public. The secret key goes in Supabase, never in the repo.
// Empty: no check runs and the apps send no token.
(function () {
  var SITE_KEY = '0x4AAAAAAHDbYV9uBQ02cWFr';
  var API = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  var GIVE_UP_MS = 15000;
  var loading = null;

  function load() {
    if (window.turnstile) return Promise.resolve();
    if (!loading) {
      loading = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = API;
        s.onload = function () { resolve(); };
        s.onerror = function () { loading = null; s.remove(); reject(new Error('blocked')); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  /**
   * Resolves to a token, or null when there's no key or the check can't run.
   * Null isn't an error here: Supabase decides whether it needs a token.
   * Usually nothing shows; when Cloudflare wants a click, the box appears in
   * `el` and `onInteractive` is called.
   */
  window.stlBotCheck = function (el, onInteractive) {
    if (!SITE_KEY) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var id;
      var timer = setTimeout(function () { finish(null); }, GIVE_UP_MS);
      var over = false;
      function finish(token) {
        if (over) return;
        over = true;
        clearTimeout(timer);
        // After the widget's own callback has returned.
        setTimeout(function () { try { if (id !== undefined) window.turnstile.remove(id); } catch (e) { /* already gone */ } }, 0);
        resolve(token);
      }
      load().then(function () {
        if (over) return;
        id = window.turnstile.render(el, {
          sitekey: SITE_KEY,
          size: 'flexible',
          appearance: 'interaction-only',
          callback: finish,
          'error-callback': function () { finish(null); return true; },
          'timeout-callback': function () { finish(null); },
          'unsupported-callback': function () { finish(null); },
          // The coach has a box to tick, so stop the clock.
          'before-interactive-callback': function () { clearTimeout(timer); if (onInteractive) onInteractive(); },
        });
      }).catch(function () { finish(null); });
    });
  };
})();
