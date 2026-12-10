import { deflateSync } from "node:zlib"
import { writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** 一块 32×32 的色样，透明色铺在棋盘上。写在临时目录，启动器才能显示。 */
export function swatchFile(hex: string, alpha: number): string {
  const path = join(tmpdir(), `purrform-swatch-${hex.slice(1)}-${Math.round(alpha * 255)}.png`)
  try {
    writeFileSync(path, png(hex, alpha))
  } catch {
    return path
  }
  return path
}

function png(hex: string, alpha: number): Buffer {
  const size = 32
  const red = Number.parseInt(hex.slice(1, 3), 16)
  const green = Number.parseInt(hex.slice(3, 5), 16)
  const blue = Number.parseInt(hex.slice(5, 7), 16)
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1)
    raw[row] = 0
    for (let x = 0; x < size; x++) {
      const checker = ((x >> 2) + (y >> 2)) % 2 === 0 ? 255 : 210
      const i = row + 1 + x * 4
      raw[i] = Math.round(red * alpha + checker * (1 - alpha))
      raw[i + 1] = Math.round(green * alpha + checker * (1 - alpha))
      raw[i + 2] = Math.round(blue * alpha + checker * (1 - alpha))
      raw[i + 3] = 255
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

const CRC = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
  CRC[n] = c
}

function crc32(data: Buffer): number {
  let c = 0xffffffff
  for (const byte of data) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const sum = Buffer.alloc(4)
  sum.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, sum])
}
