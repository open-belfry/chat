// One line in Diagnostics: what the phone says about its screen, so that one picture of it tells why something stands too high or is cut
// off (UI-115, the lead 25 Dec). Nothing personal: sizes, how the app was opened, the system's version.
export function screenWords(): string {
  const p = document.createElement('div')
  p.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
  document.body.append(p)
  const s = getComputedStyle(p), areas = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map((x) => Math.round(parseFloat(x) * 10) / 10 || 0)
  p.remove()
  const r = (n: number | undefined) => (n === undefined ? '–' : String(Math.round(n * 10) / 10)), v = window.visualViewport
  const mode = ['fullscreen', 'standalone', 'minimal-ui', 'browser'].find((m) => matchMedia(`(display-mode: ${m})`).matches) ?? '–'
  const ios = /(?:iPhone )?OS (\d+(?:_\d+)*) like Mac/.exec(navigator.userAgent)?.[1].replace(/_/g, '.'), safari = /Version\/([\d.]+)/.exec(navigator.userAgent)?.[1]
  return [
    `Screen ${screen.width} × ${screen.height}`, `page ${innerWidth} × ${innerHeight}`, `seen ${r(v?.height)} from ${r(v?.offsetTop)}`, `app ${r(document.getElementById('root')?.getBoundingClientRect().height)}`,
    `safe areas ${areas.join(' / ')} (top, right, bottom, left)`, `opened as ${mode}${(navigator as { standalone?: boolean }).standalone ? ', from the home screen' : ''}`,
    `status bar ${document.querySelector('meta[name=apple-mobile-web-app-status-bar-style]')?.getAttribute('content') ?? '–'}`, matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    ...(ios ? [`iOS ${ios}${safari ? ` (Safari ${safari})` : ''}`] : []),
  ].join(' · ')
}
