// UI-115: opened from the home screen of an iPhone, the page is too short. With the see-through status bar (index.html,
// black-translucent) iOS lays it out one status bar shorter than the screen, from the top (Xavier's iPhone, 24 Dec: 844 points high, 797
// of them the page's), and it draws nothing below: a taller page is only cut off there (25 Dec: the bar's words, the field's edge). What
// we can do: that strip already lies under the home bar, so the page keeps no room for it a second time (html.short, styles.css). Only
// when it is exactly that: a home-screen app of iOS (navigator.standalone), short by no more than the status bar.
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
    root.classList.toggle('short', is)
  }
  fit()
  addEventListener('resize', fit)
  addEventListener('orientationchange', () => setTimeout(fit, 300))
  addEventListener('pageshow', fit)
}
