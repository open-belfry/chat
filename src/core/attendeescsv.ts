// An event's attendees as a file for its hosts (Xavier, 25 Dec: "download a csv of all attendees with their email
// and answers"). Made on the host's device: the answers are encrypted, only the hosts' devices can read them.
export interface CsvPerson { name: string; /** as the belfry gives it to hosts ('': none known); undefined for everyone (an older server): no such column */ email?: string; ticket: string; rsvp: string; checkedIn: number | null; /** question → answer, in words */ answers: Map<string, string> }

/** One cell. People write their names and answers themselves: a cell a spreadsheet would run as a formula
 *  (= + - @, a tab or a line break first) gets an apostrophe in front, as OWASP advises. */
export function csvCell(v: string): string {
  const s = /^(\s*[=+\-@]|[\t\r\n])/.test(v) ? `'${v}` : v
  return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
/** In the cell of an answer that was sent but isn't readable here: never silently empty. */
export const NOT_HERE = '(sent, not readable on this device)'
const RSVP: Record<string, string> = { accepted: 'Going', tentative: 'Maybe', declined: 'Can’t go' }
const p2 = (n: number) => String(n).padStart(2, '0')
/** "2027-01-28 09:05", this device's time */
const stamp = (at: number) => { const d = new Date(at * 1000); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}` }

/** The file's text: a header, then a line per person; every question asked of anyone is a column. */
export function attendeesCsv(people: CsvPerson[]): string {
  const mail = people.some((p) => p.email !== undefined)
  const questions = [...new Set(people.flatMap((p) => [...p.answers.keys()]))]
  const lines = [
    ['Name', ...(mail ? ['E-mail'] : []), 'Ticket', 'Answer', 'Checked in', ...questions],
    ...people.map((p) => [p.name, ...(mail ? [p.email ?? ''] : []), p.ticket, RSVP[p.rsvp] ?? p.rsvp, p.checkedIn ? stamp(p.checkedIn) : '', ...questions.map((q) => p.answers.get(q) ?? '')]),
  ]
  return '\ufeff' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n' // the mark: Excel reads it as UTF-8
}
export const csvName = (title: string) => `${title.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').toLowerCase().slice(0, 60) || 'event'}-attendees.csv`

/** A title for a narrow place: up to its first " · ", " | " or " – " ("CHAOSScon · Open Source Village · Thu 28 Jan"
 *  → "CHAOSScon"); the whole title when it has none. */
export const shortTitle = (t: string) => t.split(/\s+[·|–—]\s+/)[0].trim() || t
