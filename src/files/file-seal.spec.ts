import { randomBytes } from 'node:crypto';
import { openFile, sealFile } from './file-seal.js';

describe('file seal', () => {
  const key = randomBytes(32);
  const data = Buffer.from('an x-ray');

  it('opens with the same key and name, and hides the content', () => {
    const sealed = sealFile(key, 'a', data);
    expect(sealed.includes(data)).toBe(false);
    expect(openFile(key, 'a', sealed)).toEqual(data);
  });

  it('refuses another key, another name, a changed byte and a short file', () => {
    const sealed = sealFile(key, 'a', data);
    expect(() => openFile(randomBytes(32), 'a', sealed)).toThrow();
    expect(() => openFile(key, 'b', sealed)).toThrow();
    for (const index of [0, 15, sealed.length - 1]) {
      const changed = Buffer.from(sealed);
      changed[index] ^= 1;
      expect(() => openFile(key, 'a', changed)).toThrow();
    }
    expect(() => openFile(key, 'a', sealed.subarray(0, 20))).toThrow();
  });
});
