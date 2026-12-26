// UI-30: a key is never shown as text, not inside an address either (the lead, 26 Dec): "preview.<domain>/p/…". Only what is
// shown: what is sent, opened or copied keeps the whole text (pure).
const BECH = /(?:npub|nprofile|naddr|nevent|note|nsec)1[02-9ac-hj-np-z]{20,}/gi
const HEX = /(?<![0-9a-z])[0-9a-f]{64}(?![0-9a-z])/gi
/** TEXT with each Nostr key or id in it (NIP-19 words, 64 hex characters) as "…". */
export const noKeys = (text: string) => text.replace(BECH, '…').replace(HEX, '…')
