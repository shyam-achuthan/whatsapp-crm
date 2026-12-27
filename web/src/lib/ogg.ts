/**
 * Chrome records Opus sound inside WebM. WhatsApp only shows a voice note when the same sound is inside Ogg.
 * This moves the packets from one wrapper to the other. Nothing is encoded again, so it's instant and loses no quality.
 */
const MASTERS = new Set([0x18538067, 0x1654ae6b, 0xae, 0x1f43b675, 0xa0]); // Segment, Tracks, TrackEntry, Cluster, BlockGroup
const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const CRC = Uint32Array.from({ length: 256 }, (_, i) => { let r = i << 24; for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; return r >>> 0; });

function packets(b: Uint8Array) {
  let i = 0, head: Uint8Array | null = null;
  const out: Uint8Array[] = [];
  const num = (keep: boolean) => { // EBML numbers say their own length in the leading bits.
    const first = b[i]; let len = 1; while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
    if (len > 8 || i + len > b.length) return -1;
    let v = keep ? first : first & (0xff >> len), all = !keep && v === 0xff >> len;
    for (let k = 1; k < len; k++) { v = v * 256 + b[i + k]; all &&= b[i + k] === 0xff; }
    i += len;
    return all ? Infinity : v; // A recording made live doesn't know its length.
  };
  while (i < b.length) {
    const id = num(true), size = num(false);
    if (id < 0 || size < 0) break;
    if (MASTERS.has(id)) continue;
    const end = Math.min(b.length, i + size), whole = i + size <= b.length;
    if (id === 0x63a2) head = b.slice(i, end);
    // Track number (1 byte for the only track), time (2), flags (1), then one packet.
    else if ((id === 0xa3 || id === 0xa1) && whole && size > 4) out.push(b.slice(i + 4, end));
    i = end;
  }
  return { head, out };
}
/** How many 48 kHz samples an Opus packet holds, from its first byte. */
function samples(p: Uint8Array) {
  const c = p[0] >> 3, one = c < 12 ? [480, 960, 1920, 2880][c & 3] : c < 16 ? [480, 960][c & 1] : [120, 240, 480, 960][c & 3], n = p[0] & 3;
  return one * (n === 0 ? 1 : n < 3 ? 2 : (p[1] ?? 0) & 63);
}
export function webmToOgg(webm: Uint8Array): Uint8Array<ArrayBuffer> {
  const { head, out } = packets(webm);
  if (!out.length) throw new Error("No sound found");
  const pages: Uint8Array[] = [], serial = 1 + Math.floor(Math.random() * 0x7ffffffe);
  const page = (list: Uint8Array[], granule: number, flags: number) => {
    const laces = list.flatMap((p) => [...Array<number>(Math.floor(p.length / 255)).fill(255), p.length % 255]), body = list.reduce((n, p) => n + p.length, 0), b = new Uint8Array(27 + laces.length + body), v = new DataView(b.buffer);
    b.set(text("OggS")); b[5] = flags; v.setUint32(6, granule >>> 0, true); v.setUint32(10, Math.floor(granule / 2 ** 32), true); v.setUint32(14, serial, true); v.setUint32(18, pages.length, true); b[26] = laces.length; b.set(laces, 27);
    let at = 27 + laces.length; for (const p of list) { b.set(p, at); at += p.length; }
    let crc = 0; for (const x of b) crc = ((crc << 8) ^ CRC[((crc >>> 24) ^ x) & 255]) >>> 0;
    v.setUint32(22, crc, true); pages.push(b);
  };
  page([head ?? Uint8Array.of(...text("OpusHead"), 1, 1, 0x38, 1, 0x80, 0xbb, 0, 0, 0, 0, 0)], 0, 2);
  page([Uint8Array.of(...text("OpusTags"), 3, 0, 0, 0, ...text("crm"), 0, 0, 0, 0)], 0, 0);
  let granule = 0, list: Uint8Array[] = [], laces = 0, held = 0;
  out.forEach((p, i) => {
    const need = Math.floor(p.length / 255) + 1;
    if (list.length && (laces + need > 255 || held >= 48000)) { page(list, granule, 0); list = []; laces = held = 0; }
    const n = samples(p); list.push(p); laces += need; held += n; granule += n;
    if (i === out.length - 1) page(list, granule, 4);
  });
  const all = new Uint8Array(pages.reduce((n, p) => n + p.length, 0)); let at = 0;
  for (const p of pages) { all.set(p, at); at += p.length; }
  return all;
}
