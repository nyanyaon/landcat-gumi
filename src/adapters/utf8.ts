/**
 * UTF-8 decoding, by hand (#299).
 *
 * The QuickJS sandbox has **no `TextDecoder`** (verified: `TextDecoder`,
 * `TextEncoder` and `atob` are all `undefined`; only typed arrays, `DataView`,
 * `JSON`, `Map`, `Promise` and `BigInt` exist). `net.fetch` hands back
 * `body: Uint8Array`, so every adapter that wants text — including a plain
 * `JSON.parse` of a GeoJSON response — has to decode the bytes itself.
 */

/**
 * Decode UTF-8 bytes to a string. Malformed sequences become U+FFFD rather than
 * throwing: a bad byte in one attribute should not sink a whole response.
 */
export function utf8Decode(bytes: Uint8Array, start = 0, end = bytes.length): string {
  let out = "";
  let i = start;
  // Chunked so `String.fromCharCode.apply` never blows the argument limit.
  let buf: number[] = [];
  const flush = (): void => {
    if (buf.length > 0) {
      out += String.fromCharCode.apply(null, buf);
      buf = [];
    }
  };

  while (i < end) {
    const b0 = bytes[i]!;
    let cp: number;
    let size: number;

    if (b0 < 0x80) {
      cp = b0;
      size = 1;
    } else if ((b0 & 0xe0) === 0xc0) {
      cp = b0 & 0x1f;
      size = 2;
    } else if ((b0 & 0xf0) === 0xe0) {
      cp = b0 & 0x0f;
      size = 3;
    } else if ((b0 & 0xf8) === 0xf0) {
      cp = b0 & 0x07;
      size = 4;
    } else {
      buf.push(0xfffd);
      i += 1;
      continue;
    }

    if (i + size > end) {
      buf.push(0xfffd);
      break;
    }
    let ok = true;
    for (let k = 1; k < size; k += 1) {
      const bk = bytes[i + k]!;
      if ((bk & 0xc0) !== 0x80) {
        ok = false;
        break;
      }
      cp = (cp << 6) | (bk & 0x3f);
    }
    if (!ok) {
      buf.push(0xfffd);
      i += 1;
      continue;
    }

    i += size;
    if (cp > 0xffff) {
      // Astral plane → surrogate pair.
      cp -= 0x10000;
      buf.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      buf.push(cp);
    }
    if (buf.length >= 4096) flush();
  }

  flush();
  return out;
}

/**
 * Normalise a value that *should* be bytes into a real `Uint8Array`.
 *
 * `net.fetch` declares `body: Uint8Array`, but the membrane marshals data-only:
 * a typed array crosses as a plain **array-like object** (numeric keys, no
 * `.length`, `instanceof Uint8Array === false`). Verified in the sandbox. Decode
 * paths must funnel through this or they silently read zero bytes.
 */
export function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  if (value && typeof value === "object") {
    const o = value as Record<string | number, unknown> & { length?: unknown };
    let len = typeof o.length === "number" ? o.length : -1;
    if (len < 0) {
      len = 0;
      while (o[len] !== undefined) len += 1;
    }
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) out[i] = Number(o[i] ?? 0) & 0xff;
    return out;
  }
  return new Uint8Array(0);
}
