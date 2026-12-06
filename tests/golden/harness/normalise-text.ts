// One way to compare words from different sources (transcript, Audacity labels, captions).

/**
 * Unicode NFC, lower case, and only letters, combining marks and digits kept, so
 * "Store." equals "store" and Devanagari vowel signs (marks) survive.
 */
export function normaliseWord(text: string): string {
  return text
    .normalize('NFC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}
