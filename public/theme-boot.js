// Sets the color theme before the first paint, from the preference the app cached last time
// (src/theme.ts writes it). Loaded as a plain script, so it also works under a strict CSP.
;(function () {
  try {
    var saved = localStorage.getItem('ocr7.theme')
    var dark = saved === 'dark' || (saved !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
  } catch {
    document.documentElement.setAttribute('data-theme', 'light')
  }
})()
