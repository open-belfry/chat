// UI-115: opened from the home screen of an iPhone, the page is too short. With the see-through status bar (index.html,
// black-translucent) iOS lays it out one status bar shorter than the screen, from the top: what stands at the bottom stands that
// much too high (Xavier's iPhone, 24 Dec: 844 points high, 797 of them the page's). --short is what is missing, 0px where nothing is:
// styles.css makes the app, and what is fixed to the screen's edges, that much taller. Only when it is exactly that: a home-screen
// app of iOS (navigator.standalone), short by no more than the status bar; never Safari, an iPad's window, or an iOS that gets it right.
export function fillScreen() {
  if ((navigator as { standalone?: boolean }).standalone !== true) return
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;height:0;padding-top:env(safe-area-inset-top)'
  const root = document.documentElement
  const fit = () => {
    if (!probe.isConnected) document.body.append(probe)
    const bar = parseFloat(getComputedStyle(probe).paddingTop) || 0
    const w = Math.min(screen.width, screen.height), h = Math.max(screen.width, screen.height) // iOS always says them upright
    const short = (innerWidth > innerHeight && innerWidth > w ? w : h) - innerHeight
    const is = short > 0 && short <= bar + 1
    if (root.classList.contains('kb') && !is) return // the keyboard may shrink the page: what was true stays
    root.style.setProperty('--short', is ? `${short}px` : '0px')
    root.classList.toggle('short', is)
  }
  fit()
  addEventListener('resize', fit)
  addEventListener('orientationchange', () => setTimeout(fit, 300))
  addEventListener('pageshow', fit)
}
