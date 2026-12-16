const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

/** Just enough bytes to be recognised by their first bytes, padded to a plausible size. */
const padded = (head: number[], size = 64) =>
  Buffer.concat([Buffer.from(head), Buffer.alloc(size)]);

export const jpegBytes = () => padded([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
export const pngBytes = () => padded([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const webpBytes = () => padded([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBPVP8 ')]);
export const avifBytes = () =>
  padded([0, 0, 0, 24, ...ascii('ftypavif'), 0, 0, 0, 0, ...ascii('mif1avif')]);
export const gifBytes = () => padded(ascii('GIF89a'));
export const svgBytes = () =>
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

/** A PNG-looking file one byte over the 2 MB limit. */
export const oversizedPng = () => Buffer.concat([pngBytes(), Buffer.alloc(2 * 1024 * 1024)]);
