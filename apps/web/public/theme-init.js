// Applies saved appearance before the app paints (kept as a file so the security policy can forbid inline scripts).
try {
  var d = document.documentElement;
  var t = localStorage.getItem('pfa.theme'); if (t === 'light' || t === 'dark') d.dataset.theme = t;
  var a = localStorage.getItem('pfa.accent'); if (a && a !== 'blue') d.dataset.accent = a;
  var s = localStorage.getItem('pfa.surface'); if (s && s !== 'paper') d.dataset.surface = s;
  var n = localStorage.getItem('pfa.density'); if (n === 'compact') d.dataset.density = n;
  var sc = localStorage.getItem('pfa.scene'); if (sc === 'night' || sc === 'clouds' || sc === 'off') d.dataset.scene = sc;
} catch (e) {}
