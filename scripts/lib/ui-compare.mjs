/**
 * ui-compare.mjs — the visual comparison of /flow-ui --run (ADR 0004): reads
 * PNG screenshots with node:zlib alone and compares them pixel by pixel, so
 * flow-skills keeps no dependencies. Browsers write 8-bit RGB or RGBA PNGs
 * without interlacing; anything else is refused with its reason.
 */

import zlib from "node:zlib";

// A channel may move this much (of 255) before its pixel counts as changed,
// so antialiasing and color rounding between runs are not reported.
export const CHANNEL_TOLERANCE = 16;
// Up to this share of changed pixels the capture still counts as the same.
export const MAX_CHANGED_SHARE = 0.001;

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 2: 3, 6: 4 };

const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

// Undoes the per-row filters of the PNG format (0 none, 1 sub, 2 up, 3 average, 4 paeth).
function unfilter(data, width, height, channels) {
  const stride = width * channels;
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (stride + 1)];
    if (filter > 4) throw new Error(`unknown PNG row filter ${filter}`);
    const row = y * stride;
    for (let i = 0; i < stride; i++) {
      const value = data[y * (stride + 1) + 1 + i];
      const left = i >= channels ? pixels[row + i - channels] : 0;
      const up = y > 0 ? pixels[row - stride + i] : 0;
      const upLeft = y > 0 && i >= channels ? pixels[row - stride + i - channels] : 0;
      const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter];
      pixels[row + i] = (value + predictor) & 0xff;
    }
  }
  return pixels;
}

/** { width, height, rgba } of a PNG buffer; throws naming what it cannot read. */
export function decodePng(buffer) {
  if (!buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG file");
  let header = null;
  const compressed = [];
  for (let offset = 8; offset + 8 <= buffer.length; ) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") header = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] };
    if (type === "IDAT") compressed.push(data);
    if (type === "IEND") break;
    offset += 12 + length;
  }
  if (!header) throw new Error("PNG without IHDR header");
  const channels = CHANNELS[header.color];
  if (header.depth !== 8 || !channels || header.interlace !== 0)
    throw new Error(`unsupported PNG (bit depth ${header.depth}, color type ${header.color}, interlace ${header.interlace}): only 8-bit RGB or RGBA without interlacing`);
  const pixels = unfilter(zlib.inflateSync(Buffer.concat(compressed)), header.width, header.height, channels);
  if (channels === 4) return { width: header.width, height: header.height, rgba: pixels };
  const rgba = new Uint8Array(header.width * header.height * 4);
  for (let p = 0; p < header.width * header.height; p++) {
    rgba.set(pixels.subarray(p * 3, p * 3 + 3), p * 4);
    rgba[p * 4 + 3] = 255;
  }
  return { width: header.width, height: header.height, rgba };
}

/**
 * Compares two PNG buffers: { same: false, sizeChanged: "WxH to WxH" } when the
 * sizes differ, else { same, changedShare } with the share of changed pixels.
 */
export function comparePngs(approved, current) {
  const before = decodePng(approved);
  const after = decodePng(current);
  if (before.width !== after.width || before.height !== after.height)
    return { same: false, sizeChanged: `${before.width}x${before.height} to ${after.width}x${after.height}` };
  const total = before.width * before.height;
  let changed = 0;
  for (let p = 0; p < total * 4; p += 4) {
    for (let c = 0; c < 4; c++) {
      if (Math.abs(before.rgba[p + c] - after.rgba[p + c]) > CHANNEL_TOLERANCE) {
        changed++;
        break;
      }
    }
  }
  const changedShare = total ? changed / total : 0;
  return { same: changedShare <= MAX_CHANGED_SHARE, changedShare };
}
