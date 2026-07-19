/**
 * A minimal protobuf wire-format reader — just the subset Mapbox Vector Tiles
 * use (#299).
 *
 * Why hand-rolled rather than the `pbf` package: the QuickJS sandbox has no
 * `TextDecoder` (verified), which `pbf` relies on for string fields, and the
 * bundle must be self-contained for the guest context anyway. This is ~100
 * lines against a frozen, well-specified wire format.
 *
 * Varints are accumulated with multiplication instead of `<<` so values beyond
 * 32 bits (feature ids) don't wrap; zigzag decoding is likewise arithmetic.
 */
import { utf8Decode } from "../utf8";

export const WIRE_VARINT = 0;
export const WIRE_FIXED64 = 1;
export const WIRE_BYTES = 2;
export const WIRE_FIXED32 = 5;

export class PbfReader {
  readonly buf: Uint8Array;
  pos: number;
  readonly end: number;
  private readonly view: DataView;

  constructor(buf: Uint8Array, pos = 0, end = buf.length) {
    this.buf = buf;
    this.pos = pos;
    this.end = end;
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  /** Unsigned varint. Stops at 10 bytes (the 64-bit ceiling). */
  readVarint(): number {
    let result = 0;
    let shift = 1; // 2^0
    for (let i = 0; i < 10; i += 1) {
      const b = this.buf[this.pos]!;
      this.pos += 1;
      result += (b & 0x7f) * shift;
      if (b < 0x80) return result;
      shift *= 128;
    }
    return result;
  }

  /** Zigzag-encoded signed varint (arithmetic, so it survives >32-bit values). */
  readSVarint(): number {
    const n = this.readVarint();
    return n % 2 === 1 ? (n + 1) / -2 : n / 2;
  }

  readBoolean(): boolean {
    return this.readVarint() !== 0;
  }

  readFloat(): number {
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }

  readDouble(): number {
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }

  /** Length-delimited UTF-8 string. */
  readString(): string {
    const len = this.readVarint();
    const start = this.pos;
    this.pos += len;
    return utf8Decode(this.buf, start, this.pos);
  }

  /** Length-delimited sub-message: returns a reader bounded to it. */
  readMessage(): PbfReader {
    const len = this.readVarint();
    const sub = new PbfReader(this.buf, this.pos, this.pos + len);
    this.pos += len;
    return sub;
  }

  /**
   * Packed repeated varints. Tolerates the unpacked encoding too (a single
   * value), which some encoders still emit.
   */
  readPackedVarints(): number[] {
    const len = this.readVarint();
    const stop = this.pos + len;
    const out: number[] = [];
    while (this.pos < stop) out.push(this.readVarint());
    return out;
  }

  skip(wireType: number): void {
    if (wireType === WIRE_VARINT) this.readVarint();
    else if (wireType === WIRE_BYTES) this.pos += this.readVarint();
    else if (wireType === WIRE_FIXED32) this.pos += 4;
    else if (wireType === WIRE_FIXED64) this.pos += 8;
    else throw new Error(`unsupported protobuf wire type ${wireType}`);
  }

  /**
   * Drive a field loop to the reader's end. `cb` receives the field number and
   * wire type; anything it doesn't consume is skipped, so unknown fields (and
   * future spec additions) pass through harmlessly.
   */
  readFields(cb: (tag: number, wireType: number, reader: PbfReader) => void): void {
    while (this.pos < this.end) {
      const key = this.readVarint();
      const tag = Math.floor(key / 8);
      const wireType = key & 0x7;
      const before = this.pos;
      cb(tag, wireType, this);
      if (this.pos === before) this.skip(wireType);
    }
  }
}
