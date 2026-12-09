(function () {
  try {
    if (localStorage.getItem('sraco-lang') === 'en') {
      document.documentElement.lang = 'en';
      document.documentElement.dir = 'ltr';
    }
  } catch (_) { /* ignore */ }
})();
