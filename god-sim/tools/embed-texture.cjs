/**
 * Заменяет data-URI картинки в GLB на настоящую текстуру (base64).
 * FBX2glTF вставил 1×1 заглушку — пак-текстуры лежат рядом с FBX, но
 * конвертер их не подхватил. GLB: header(12) + JSON chunk + BIN chunk.
 * Usage: node embed-texture.js <in.glb> <out.glb> <texture.png>
 */
const fs = require('fs')

const [, , inPath, outPath, texPath] = process.argv
const buf = fs.readFileSync(inPath)
const jsonLen = buf.readUInt32LE(12)
const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'))
const binStart = 20 + jsonLen
const binLen = buf.readUInt32LE(binStart)
const bin = buf.subarray(binStart + 8, binStart + 8 + binLen)

const tex = fs.readFileSync(texPath)
const dataUri = `data:image/png;base64,${tex.toString('base64')}`

let replaced = 0
for (const image of json.images ?? []) {
  image.uri = dataUri
  image.bufferView = undefined
  image.mimeType = undefined
  replaced += 1
}
// BufferViews, на которые ссылался удалённый uri-вариант, остаются — безвредно.

let jsonStr = JSON.stringify(json)
while (jsonStr.length % 4 !== 0) jsonStr += ' '
const jsonBuf = Buffer.from(jsonStr, 'utf8')
const binPadded = bin.length % 4 === 0 ? bin : Buffer.concat([bin, Buffer.alloc(4 - (bin.length % 4))])

const total = 12 + 8 + jsonBuf.length + 8 + binPadded.length
const out = Buffer.alloc(total)
out.write('glTF', 0, 'ascii')
out.writeUInt32LE(2, 4)
out.writeUInt32LE(total, 8)
out.writeUInt32LE(jsonBuf.length, 12)
out.write('JSON', 16, 'ascii')
jsonBuf.copy(out, 20)
out.writeUInt32LE(binPadded.length, 20 + jsonBuf.length)
out.write('BIN\x00', 24 + jsonBuf.length, 'ascii')
binPadded.copy(out, 28 + jsonBuf.length)

fs.writeFileSync(outPath, out)
console.log(`${outPath}: заменено текстур ${replaced}, размер ${out.length}`)
