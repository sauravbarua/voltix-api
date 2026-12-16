import { inflateSync } from 'node:zlib';
import { MAX_IMAGE_BYTES, detectImageType } from '../../infrastructure/assets/image-type';
import { placeholderPng } from './placeholder-png';

describe('placeholderPng', () => {
  it('is a PNG of 480 x 480 pixels that the API itself would accept', () => {
    const png = placeholderPng('iphone-17-pro');

    expect(detectImageType(png)).toBe('image/png');
    expect(png.readUInt32BE(16)).toBe(480);
    expect(png.readUInt32BE(20)).toBe(480);
    expect(png.length).toBeLessThan(MAX_IMAGE_BYTES);
  });

  it('has a valid data stream: one filter byte and 3 bytes per pixel on every row', () => {
    const png = placeholderPng('iphone-17-pro');
    const dataLength = png.readUInt32BE(33);
    const data = png.subarray(41, 41 + dataLength);

    expect(png.subarray(37, 41).toString('ascii')).toBe('IDAT');
    expect(inflateSync(data)).toHaveLength((480 * 3 + 1) * 480);
  });

  it('is the same picture for the same seed and another one for another seed', () => {
    expect(placeholderPng('a').equals(placeholderPng('a'))).toBe(true);
    expect(placeholderPng('a').equals(placeholderPng('b'))).toBe(false);
  });
});
