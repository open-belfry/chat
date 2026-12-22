// The player of recordings and voice messages, everywhere one plays (UI-102 follow-up, the lead 22 Dec).
/** The words a voice message or a recording carries for apps that don't play audio ("🎙 Voice message · 0:12",
 *  "🎙 Recording · 1:02:03 · 2 parts"): hidden under a player (the lead, 22 Dec), kept in the event. */
export const isVoiceLabel = (t: string) => /^🎙 (Voice message|Recording) · \d+(:\d\d){1,2}( · \d+ parts)?$/u.test(t.trim())

/** The browser's player, with the real length: a recording made by MediaRecorder says nothing of its length (WebM,
 *  a fragmented MP4), so the player showed 0:00; asked once by seeking far, then back to the start. */
export function AudioPlayer({ src, className }: { src: string; className?: string }) {
  return <audio className={className} src={src} controls preload="metadata" onLoadedMetadata={(e) => {
    const a = e.currentTarget
    if (Number.isFinite(a.duration) && a.duration > 0) return
    const back = () => { a.removeEventListener('durationchange', back); a.currentTime = 0 }
    a.addEventListener('durationchange', back)
    try { a.currentTime = 1e7 } catch { /* not seekable */ }
  }} />
}
