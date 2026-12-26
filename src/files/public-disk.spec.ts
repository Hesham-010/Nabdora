import type { AppConfig } from '../config/app-config.js';
import { publicDiskFrom } from './public-disk.js';

const settings = {
  S3_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
  S3_ACCESS_KEY_ID: 'id',
  S3_SECRET_ACCESS_KEY: 'secret',
  FILES_PUBLIC_BUCKET: 'nabdora-public',
  FILES_PUBLIC_URL: 'https://files.example.com',
};

describe('publicDiskFrom', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is off until every setting is there', () => {
    for (const name of Object.keys(settings)) {
      const missing = { ...settings, [name]: undefined };
      expect(publicDiskFrom(missing as unknown as AppConfig)).toBeNull();
    }
  });

  it('writes to the bucket and reads from the public address', async () => {
    const fetched = vi.fn<typeof fetch>(async () => new Response(null));
    vi.stubGlobal('fetch', fetched);
    const disk = publicDiskFrom(settings as AppConfig)!;
    expect(disk.url('a.webp')).toBe('https://files.example.com/a.webp');
    await disk.put('a.webp', Buffer.from('x'));
    expect(String(fetched.mock.calls[0][0])).toBe(
      'https://account.r2.cloudflarestorage.com/nabdora-public/a.webp',
    );
  });
});
