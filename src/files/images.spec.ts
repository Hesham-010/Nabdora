import sharp from 'sharp';
import { redraw } from './images.js';

const draw = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 4, background: '#f008' } });

describe('redraw', () => {
  it('shrinks to the longest side and keeps transparency', async () => {
    const { data, width, height } = await redraw(
      await draw(1000, 500).png().toBuffer(),
      400,
    );
    expect([width, height]).toEqual([400, 200]);
    const meta = await sharp(data).metadata();
    expect([meta.format, meta.hasAlpha]).toEqual(['webp', true]);
  });

  it('does not enlarge a small image', async () => {
    const upload = await draw(50, 40).webp().toBuffer();
    expect(await redraw(upload, 400)).toMatchObject({ width: 50, height: 40 });
  });

  it('turns a phone photo upright and drops its location', async () => {
    const upload = await draw(60, 40)
      .jpeg()
      .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '30/1 2/1 3/1' } })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect(await sharp(upload).metadata()).toMatchObject({ orientation: 6 });
    expect(upload.includes('Exif')).toBe(true);

    const { data, width, height } = await redraw(upload, 400);
    expect([width, height]).toEqual([40, 60]);
    const { exif, xmp, iptc, orientation } = await sharp(data).metadata();
    expect([exif, xmp, iptc, orientation]).toEqual(Array(4).fill(undefined));
  });

  it('drops code hidden after the image', async () => {
    const png = await draw(10, 10).png().toBuffer();
    const upload = Buffer.concat([png, Buffer.from('<script>x()</script>')]);
    expect((await redraw(upload, 400)).data.includes('script')).toBe(false);
  });

  it.each([
    ['HTML', '<html><script>x()</script></html>'],
    ['SVG', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'],
    ['GIF', 'GIF89a\x01\x00\x01\x00\x00\x00\x00;'],
    ['an iPhone HEIC', '\x00\x00\x00\x18ftypheic\x00\x00\x00\x00heicmif1'],
    ['nothing', ''],
  ])('refuses %s', async (_, content) => {
    await expect(
      redraw(Buffer.from(content, 'latin1'), 400),
    ).rejects.toMatchObject({ code: 'FILE_TYPE_NOT_ALLOWED' });
  });

  it('refuses a cut image, and a small file with huge dimensions', async () => {
    const jpeg = await draw(300, 300).jpeg().toBuffer();
    const huge = await draw(10_000, 6000).png().toBuffer();
    expect(huge.length).toBeLessThan(2 * 1024 * 1024);
    for (const upload of [jpeg.subarray(0, jpeg.length / 2), huge]) {
      await expect(redraw(upload, 400)).rejects.toMatchObject({
        code: 'IMAGE_UNREADABLE',
      });
    }
  });
});
