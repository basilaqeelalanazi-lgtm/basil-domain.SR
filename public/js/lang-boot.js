(function () {
  try {
    var lang = localStorage.getItem('sraco-lang');
    if (lang === 'en') {
      document.documentElement.lang = 'en';
      document.documentElement.dir = 'ltr';
    } else if (lang === 'ur') {
      document.documentElement.lang = 'ur';
      document.documentElement.dir = 'rtl';
    }
  } catch (_) { /* ignore */ }
})();
