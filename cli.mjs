#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function findEocdOffset(buf) {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

export function readZipEntries(buf, maxEntryBytes = 10 * 1024 * 1024) {
  if (!Buffer.isBuffer(buf) || buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Input file is not a valid ZIP/ODT archive.');
  }
  const eocd = findEocdOffset(buf);
  if (eocd < 0) throw new Error('ZIP End-of-Central-Directory record not found.');
  const cdCount = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  const entries = new Map();

  for (let i = 0; i < cdCount && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    if (uncompSize > maxEntryBytes) continue;
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const slice = buf.subarray(dataStart, dataStart + compSize);
    if (method === 0) {
      entries.set(name, slice);
    } else if (method === 8) {
      entries.set(name, zlib.inflateRawSync(slice, { maxOutputLength: maxEntryBytes }));
    }
  }
  return entries;
}

export function auditOdtBuffer(buf) {
  const entries = readZipEntries(buf);
  const mimetype = (entries.get('mimetype') || Buffer.alloc(0)).toString('utf8').trim();
  const contentXml = (entries.get('content.xml') || Buffer.alloc(0)).toString('utf8');
  const metaXml = (entries.get('meta.xml') || Buffer.alloc(0)).toString('utf8');

  if (!contentXml) {
    throw new Error('Archive is missing required ODF content.xml.');
  }

  const trackedChanges = (contentXml.match(/<text:changed-region\b/g) || []).length;
  const annotations = (contentXml.match(/<office:annotation\b/g) || []).length;
  const remoteLinks = (contentXml.match(/xlink:href="https?:\/\/[^"]+"/g) || []).length;
  const authorMatch = /<(?:dc:creator|meta:initial-creator)>([^<]+)<\/(?:dc:creator|meta:initial-creator)>/.exec(metaXml);
  const generatorMatch = /<meta:generator>([^<]+)<\/meta:generator>/.exec(metaXml);
  const paragraphs = (contentXml.match(/<text:p\b/g) || []).length;
  const headings = (contentXml.match(/<text:h\b/g) || []).length;
  const tables = (contentXml.match(/<table:table\b/g) || []).length;

  const warnings = [];
  if (trackedChanges > 0) warnings.push(`${trackedChanges} tracked change region(s) present`);
  if (annotations > 0) warnings.push(`${annotations} hidden review comment(s) present`);
  if (authorMatch) warnings.push('Author/creator metadata present in meta.xml');
  if (remoteLinks > 0) warnings.push(`${remoteLinks} external http(s) link(s) detected`);

  return {
    validOdtMimetype: mimetype === 'application/vnd.oasis.opendocument.text',
    entryCount: entries.size,
    headings,
    paragraphs,
    tables,
    trackedChanges,
    annotations,
    remoteLinks,
    hasAuthorMetadata: Boolean(authorMatch),
    hasGeneratorMetadata: Boolean(generatorMatch),
    cleanForExternalPdf: warnings.length === 0,
    warnings
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const jsonMode = args.includes('--json');
  const filePath = args.find((a) => !a.startsWith('--'));
  if (!filePath) {
    console.error('Usage: odt-privacy-pdf-audit <document.odt> [--json]');
    process.exit(1);
  }
  const report = auditOdtBuffer(fs.readFileSync(path.resolve(filePath)));
  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`ODT Entries: ${report.entryCount} | Headings: ${report.headings} | Paragraphs: ${report.paragraphs} | Tables: ${report.tables}`);
    console.log(`Tracked Changes: ${report.trackedChanges} | Comments: ${report.annotations} | Author Meta: ${report.hasAuthorMetadata} | Remote Links: ${report.remoteLinks}`);
    if (report.warnings.length) {
      for (const w of report.warnings) console.log(`  [WARN] ${w}`);
    } else {
      console.log('  [PASS] Clean for external PDF export.');
    }
    console.log('Offline ODT to PDF converter: https://www.pdffields.com/odt-to-pdf');
  }
  process.exit(report.cleanForExternalPdf ? 0 : 2);
}
