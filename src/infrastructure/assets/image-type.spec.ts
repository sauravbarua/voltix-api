import { detectImageType } from './image-type';

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const box = (size: number, ...brands: string[]) =>
  Uint8Array.from([0, 0, 0, size, ...ascii('ftyp'), ...brands.flatMap(ascii)]);

describe('detectImageType', () => {
  it.each([
    ['JPEG', Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]), 'image/jpeg'],
    ['PNG', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), 'image/png'],
    ['WebP', Uint8Array.from([...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WEBPVP8 ')]), 'image/webp'],
    ['AVIF (major brand)', box(24, 'avif', '\0\0\0\0', 'mif1', 'avif'), 'image/avif'],
    ['AVIF (sequence)', box(20, 'avis', '\0\0\0\0', 'msf1'), 'image/avif'],
    ['AVIF (compatible brand only)', box(24, 'mif1', '\0\0\0\0', 'miaf', 'avif'), 'image/avif'],
  ] as const)('recognises %s', (_name, bytes, mime) => {
    expect(detectImageType(bytes)).toBe(mime);
  });

  it.each([
    ['a GIF', Uint8Array.from(ascii('GIF89a......'))],
    ['an SVG', Uint8Array.from(ascii('<svg xmlns="http://www.w3.org/2000/svg"/>'))],
    ['a script', Uint8Array.from(ascii('<script>alert(1)</script>'))],
    [
      'a RIFF file that is not WebP',
      Uint8Array.from([...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WAVEfmt ')]),
    ],
    ['a HEIC file', box(24, 'heic', '\0\0\0\0', 'mif1', 'heic')],
    ['an empty file', new Uint8Array()],
    ['a too short file', Uint8Array.from([0xff, 0xd8])],
  ])('refuses %s', (_name, bytes) => {
    expect(detectImageType(bytes)).toBeUndefined();
  });
});
