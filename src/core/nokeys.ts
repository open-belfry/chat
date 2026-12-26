// UI-30: a key is never shown as text, not inside an address either (the lead, 26 Dec): "preview.<domain>/p/…". Only what is
// shown: what is sent, opened or copied keeps the whole text (pure).
const BECH = /(?:npub|nprofile|naddr|nevent|note|nsec)1[02-9ac-hj-np-z]{20,}/gi
const HEX = /(?<![0-9a-z])[0-9a-f]{64}(?![0-9a-z])/gi
/** TEXT with each Nostr key or id in it (NIP-19 words, 64 hex characters) as "…". */
export const noKeys = (text: string) => text.replace(BECH, '…').replace(HEX, '…')
/** Inside code everything stays as written, except a secret key. */
export const noSecrets = (text: string) => text.replace(/nsec1[02-9ac-hj-np-z]{20,}/gi, '…')
/** A key as a word of its own in running text (nostr: or @ before it is part of it). 64 hex characters stay as written there:
 *  mostly a file's checksum, which people compare (the lead, 26 Dec). */
export const KEY_WORD = /(?<![\p{L}\p{N}_/])(?:nostr:|@)?((?:npub|nprofile|naddr|nevent|note|nsec)1[02-9ac-hj-np-z]{20,})/giu
/** An address in text, its keys as "…" (all of them, 64 hex too); the rest of TEXT as it is, but a secret key. */
export const noKeysInUrls = (text: string) => noSecrets(text.replace(/https?:\/\/[^\s<>()]+/gi, noKeys))
/** TEXT's own words, without its addresses, through F. */
export const inWords = (text: string, f: (t: string) => string) => text.split(/(https?:\/\/[^\s<>()]+)/i).map((t, i) => (i % 2 ? t : f(t))).join('')
