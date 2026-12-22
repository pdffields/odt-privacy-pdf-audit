import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { auditOdtBuffer } from './cli.mjs';

function makeStoredZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.from(content, 'utf8');
    const crc = zlib.crc32(dataBuf) >>> 0;
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    locals.push(local, dataBuf);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);
    offset += local.length + dataBuf.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

const leakyOdt = makeStoredZip({
  mimetype: 'application/vnd.oasis.opendocument.text',
  'meta.xml': '<office:document-meta><office:meta><dc:creator>Jane Doe</dc:creator></office:meta></office:document-meta>',
  'content.xml': '<office:document-content><office:body><office:text><text:tracked-changes><text:changed-region xml:id="c1"/></text:tracked-changes><text:h>Title</text:h><text:p>Body<office:annotation><text:p>Secret note</text:p></office:annotation></text:p></office:text></office:body></office:document-content>'
});
const r1 = auditOdtBuffer(leakyOdt);
assert.equal(r1.validOdtMimetype, true);
assert.equal(r1.trackedChanges, 1);
assert.equal(r1.annotations, 1);
assert.equal(r1.hasAuthorMetadata, true);
assert.equal(r1.cleanForExternalPdf, false);

const cleanOdt = makeStoredZip({
  mimetype: 'application/vnd.oasis.opendocument.text',
  'meta.xml': '<office:document-meta><office:meta/></office:document-meta>',
  'content.xml': '<office:document-content><office:body><office:text><text:h>Clean</text:h><text:p>Ready</text:p></office:text></office:body></office:document-content>'
});
const r2 = auditOdtBuffer(cleanOdt);
assert.equal(r2.cleanForExternalPdf, true);

assert.throws(() => auditOdtBuffer(Buffer.from('not a zip')), /valid ZIP\/ODT/);
console.log('ALL 3 odt-privacy-pdf-audit TESTS PASSED');
