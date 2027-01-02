import type { GalleryExifInfo } from './galleryTypes';

/**
 * Computes a SHA-256 hex digest using Web Crypto when available,
 * with a deterministic 64-bit FNV-1a fallback for non-secure or minimal environments.
 */
export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  try {
    const subtle = typeof globalThis !== 'undefined' ? globalThis.crypto?.subtle : undefined;
    if (subtle && typeof subtle.digest === 'function') {
      const digest = await subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 16777619) >>> 0;
    h2 = Math.imul(h2 + bytes[i], 2246822519) >>> 0;
  }
  return `fnv${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

const TIFF_TYPE_SIZES: Record<number, number> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  7: 1, // UNDEFINED
  9: 4, // SLONG
  10: 8, // SRATIONAL
};

/**
 * Pure TypeScript, bounds-checked JPEG EXIF parser (no external dependencies).
 * Extracts camera, lens, capture timestamp, shutter speed, aperture, ISO, focal length, and GPS.
 */
export function parseExifBuffer(buffer: ArrayBuffer): GalleryExifInfo | null {
  try {
    const u8 = new Uint8Array(buffer);
    const view = new DataView(buffer);
    if (u8.length < 20 || u8[0] !== 0xff || u8[1] !== 0xd8) {
      return null;
    }

    let off = 2;
    let tiff = -1;
    while (off + 4 < u8.length) {
      if (u8[off] !== 0xff) {
        off++;
        continue;
      }
      const marker = u8[off + 1];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        off += 2;
        continue;
      }
      if (off + 4 > u8.length) break;
      const len = view.getUint16(off + 2, false);
      if (len < 2 || off + 2 + len > u8.length) break;
      if (marker === 0xe1 && off + 10 <= u8.length) {
        const p = off + 4;
        if (
          u8[p] === 0x45 && // E
          u8[p + 1] === 0x78 && // x
          u8[p + 2] === 0x69 && // i
          u8[p + 3] === 0x66 && // f
          u8[p + 4] === 0x00 &&
          u8[p + 5] === 0x00
        ) {
          tiff = p + 6;
          break;
        }
      }
      off += 2 + len;
    }

    if (tiff < 0 || tiff + 8 > u8.length) return null;
    const byteOrder = view.getUint16(tiff, false);
    if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return null;
    const littleEndian = byteOrder === 0x4949;

    const u16 = (o: number): number => view.getUint16(o, littleEndian);
    const u32 = (o: number): number => view.getUint32(o, littleEndian);
    const i32 = (o: number): number => view.getInt32(o, littleEndian);

    if (u16(tiff + 2) !== 0x002a) return null;

    const readValue = (
      entryOff: number,
      type: number,
      count: number,
      rawOff: number,
    ): string | number | number[] | null => {
      const elemSize = TIFF_TYPE_SIZES[type];
      if (!elemSize || count <= 0 || count > 4096) return null;
      const totalSize = elemSize * count;
      const dataOff = totalSize <= 4 ? entryOff + 8 : tiff + rawOff;
      if (dataOff < 0 || dataOff + totalSize > u8.length) return null;

      if (type === 2) {
        let s = '';
        for (let i = 0; i < count && dataOff + i < u8.length; i++) {
          const code = u8[dataOff + i];
          if (code === 0) break;
          s += String.fromCharCode(code);
        }
        return s.trim();
      }
      if (type === 3) {
        if (count === 1) return u16(dataOff);
        const arr: number[] = [];
        for (let i = 0; i < count; i++) arr.push(u16(dataOff + i * 2));
        return arr;
      }
      if (type === 4) {
        if (count === 1) return u32(dataOff);
        const arr: number[] = [];
        for (let i = 0; i < count; i++) arr.push(u32(dataOff + i * 4));
        return arr;
      }
      if (type === 5 || type === 10) {
        const arr: number[] = [];
        for (let i = 0; i < count; i++) {
          const num = type === 5 ? u32(dataOff + i * 8) : i32(dataOff + i * 8);
          const den = type === 5 ? u32(dataOff + i * 8 + 4) : i32(dataOff + i * 8 + 4);
          arr.push(den ? num / den : 0);
        }
        return count === 1 ? arr[0] : arr;
      }
      if (type === 1 || type === 7) return u8[dataOff];
      if (type === 9) return i32(dataOff);
      return null;
    };

    const readIFD = (ifdOff: number): Record<number, string | number | number[] | null> => {
      const map: Record<number, string | number | number[] | null> = {};
      if (ifdOff < tiff || ifdOff + 2 > u8.length) return map;
      const count = u16(ifdOff);
      if (count > 512) return map;
      for (let i = 0; i < count; i++) {
        const entry = ifdOff + 2 + i * 12;
        if (entry + 12 > u8.length) break;
        const tag = u16(entry);
        const type = u16(entry + 2);
        const valCount = u32(entry + 4);
        const rawOff = u32(entry + 8);
        try {
          map[tag] = readValue(entry, type, valCount, rawOff);
        } catch {
          // Skip malformed tag entries cleanly
        }
      }
      return map;
    };

    const ifd0Offset = u32(tiff + 4);
    const ifd0 = readIFD(tiff + ifd0Offset);
    const result: GalleryExifInfo = {};

    const make = typeof ifd0[0x010f] === 'string' ? ifd0[0x010f] : '';
    const model = typeof ifd0[0x0110] === 'string' ? ifd0[0x0110] : '';
    if (make || model) {
      const combined = model && make && model.toLowerCase().startsWith(make.toLowerCase())
        ? model
        : [make, model].filter(Boolean).join(' ').trim();
      if (combined) result.camera = combined;
    }

    let takenStr = typeof ifd0[0x0132] === 'string' ? ifd0[0x0132] : '';
    const exifPtr = typeof ifd0[0x8769] === 'number' ? ifd0[0x8769] : 0;
    if (exifPtr > 0) {
      const exifIfd = readIFD(tiff + exifPtr);
      if (typeof exifIfd[0x9003] === 'string' && exifIfd[0x9003]) {
        takenStr = exifIfd[0x9003];
      }
      if (typeof exifIfd[0xa434] === 'string' && exifIfd[0xa434]) {
        result.lens = exifIfd[0xa434];
      }
      if (typeof exifIfd[0x829a] === 'number' && exifIfd[0x829a] > 0) {
        const exp = exifIfd[0x829a];
        result.shutter = exp < 1 ? `1/${Math.round(1 / exp)}s` : `${Math.round(exp * 10) / 10}s`;
      }
      if (typeof exifIfd[0x829d] === 'number' && exifIfd[0x829d] > 0) {
        result.aperture = `f/${Math.round(exifIfd[0x829d] * 10) / 10}`;
      }
      const rawIso = exifIfd[0x8827];
      if (typeof rawIso === 'number' && rawIso > 0) {
        result.iso = rawIso;
      } else if (Array.isArray(rawIso) && rawIso.length > 0 && rawIso[0] > 0) {
        result.iso = rawIso[0];
      }
      if (typeof exifIfd[0x920a] === 'number' && exifIfd[0x920a] > 0) {
        result.focal = `${Math.round(exifIfd[0x920a] * 10) / 10}mm`;
      }
    }

    if (takenStr) {
      const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(takenStr);
      if (m) {
        const d = new Date(
          Number(m[1]),
          Number(m[2]) - 1,
          Number(m[3]),
          Number(m[4]),
          Number(m[5]),
          Number(m[6]),
        );
        if (!Number.isNaN(d.getTime())) {
          result.taken = d.getTime();
        }
      }
    }

    const gpsPtr = typeof ifd0[0x8825] === 'number' ? ifd0[0x8825] : 0;
    if (gpsPtr > 0) {
      const gpsIfd = readIFD(tiff + gpsPtr);
      const latArr = gpsIfd[0x0002];
      const lngArr = gpsIfd[0x0004];
      if (
        Array.isArray(latArr) &&
        latArr.length >= 3 &&
        Array.isArray(lngArr) &&
        lngArr.length >= 3
      ) {
        let lat = Number(latArr[0]) + Number(latArr[1]) / 60 + Number(latArr[2]) / 3600;
        let lng = Number(lngArr[0]) + Number(lngArr[1]) / 60 + Number(lngArr[2]) / 3600;
        const latRef = typeof gpsIfd[0x0001] === 'string' ? gpsIfd[0x0001].toUpperCase() : '';
        const lngRef = typeof gpsIfd[0x0003] === 'string' ? gpsIfd[0x0003].toUpperCase() : '';
        if (latRef.startsWith('S')) lat = -lat;
        if (lngRef.startsWith('W')) lng = -lng;
        if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
          const altRaw = gpsIfd[0x0006];
          result.gps = {
            lat: Math.round(lat * 1e6) / 1e6,
            lng: Math.round(lng * 1e6) / 1e6,
            alt: typeof altRaw === 'number' && Number.isFinite(altRaw) ? Math.round(altRaw) : null,
          };
        }
      }
    }

    return Object.keys(result).length > 0 ? result : null;
  } catch {
    return null;
  }
}
