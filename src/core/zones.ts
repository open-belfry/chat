// Times in an event's own time zone; no other modules, so tests run it alone.
/** The UTC timestamp of a wall-clock time LOCAL (YYYY-MM-DDTHH:mm) in time zone TZ (none: this device's). */
export function zonedToUtc(local: string, tz?: string): number {
  const [d, t = '00:00'] = local.split('T')
  const [y, mo, da] = d.split('-').map(Number)
  const [h, mi] = t.split(':').map(Number)
  const guess = Date.UTC(y, mo - 1, da, h, mi)
  const offset = (at: number) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(at)).map((p) => [p.type, p.value]))
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - at
  }
  try {
    let ts = guess - offset(guess)
    ts = guess - offset(ts) // across a DST change
    return Math.floor(ts / 1000)
  } catch { return Math.floor(new Date(local).getTime() / 1000) }
}
/** The wall-clock time of DATE in TZ, as an input's value. */
export function utcToZoned(date: Date, tz?: string): string {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(date).map((x) => [x.type, x.value]))
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
  } catch {
    const z = (n: number) => String(n).padStart(2, '0')
    return `${date.getFullYear()}-${z(date.getMonth() + 1)}-${z(date.getDate())}T${z(date.getHours())}:${z(date.getMinutes())}`
  }
}
