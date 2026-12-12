export const MIN_PASSWORD_LENGTH = 8;
// bcrypt only reads the first 72 bytes, so a longer password is refused instead of silently cut.
export const MAX_PASSWORD_BYTES = 72;
export function fitsBcrypt(password: string): boolean {
  return Buffer.byteLength(password, 'utf8') <= MAX_PASSWORD_BYTES;
}
