import { privateContent } from '../core/portable'

export const maxBytes = 128 * 1024
export const invalidText =
  'Choose a UTF-8 text or source file up to 128 KiB without credentials or private keys.'

/** Also check names separately. This rejects recognizable secrets in otherwise ordinary text files. */
export function checkReference(text: string): string {
  if (
    Buffer.byteLength(text) > maxBytes ||
    !text.isWellFormed() ||
    /[^\P{Cc}\t\r\n]/u.test(text) ||
    privateContent(text)
  )
    throw Error(invalidText)
  return text
}
