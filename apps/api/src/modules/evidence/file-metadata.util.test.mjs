import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { extractFileIntel } from './file-metadata.util.ts';

function buildMinimalJpegWithExifGps() {
  // Build a valid little-endian TIFF/EXIF block with Make="Canon" and GPS=(52.52, 13.405)
  const tiff = Buffer.alloc(256);
  tiff.write('II', 0, 'ascii');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4); // IFD0 at 8

  // IFD0: 2 entries (Make=0x010f, GPSIFD=0x8825)
  tiff.writeUInt16LE(2, 8);
  // Entry 0: Make (ASCII, count=6, offset=40)
  tiff.writeUInt16LE(0x010f, 10);
  tiff.writeUInt16LE(2, 12);
  tiff.writeUInt32LE(6, 14);
  tiff.writeUInt32LE(40, 18);
  // Entry 1: GPS IFD pointer at 60
  tiff.writeUInt16LE(0x8825, 22);
  tiff.writeUInt16LE(4, 24);
  tiff.writeUInt32LE(1, 26);
  tiff.writeUInt32LE(60, 30);

  tiff.write('Canon\0', 40, 'ascii');

  // GPS IFD at 60: 4 entries (LatRef, Lat, LngRef, Lng)
  tiff.writeUInt16LE(4, 60);
  // LatRef = 'N'
  tiff.writeUInt16LE(0x0001, 62);
  tiff.writeUInt16LE(2, 64);
  tiff.writeUInt32LE(2, 66);
  tiff.write('N\0', 70, 'ascii');
  // Lat = 52 deg, 31 min, 12 sec (52.52) at offset 120
  tiff.writeUInt16LE(0x0002, 74);
  tiff.writeUInt16LE(5, 76);
  tiff.writeUInt32LE(3, 78);
  tiff.writeUInt32LE(120, 82);
  // LngRef = 'E'
  tiff.writeUInt16LE(0x0003, 86);
  tiff.writeUInt16LE(2, 88);
  tiff.writeUInt32LE(2, 90);
  tiff.write('E\0', 94, 'ascii');
  // Lng = 13 deg, 24 min, 18 sec (13.405) at offset 150
  tiff.writeUInt16LE(0x0004, 98);
  tiff.writeUInt16LE(5, 100);
  tiff.writeUInt32LE(3, 102);
  tiff.writeUInt32LE(150, 106);

  // Lat rationals at 120
  tiff.writeUInt32LE(52, 120); tiff.writeUInt32LE(1, 124);
  tiff.writeUInt32LE(31, 128); tiff.writeUInt32LE(1, 132);
  tiff.writeUInt32LE(12, 136); tiff.writeUInt32LE(1, 140);
  // Lng rationals at 150
  tiff.writeUInt32LE(13, 150); tiff.writeUInt32LE(1, 154);
  tiff.writeUInt32LE(24, 158); tiff.writeUInt32LE(1, 162);
  tiff.writeUInt32LE(18, 166); tiff.writeUInt32LE(1, 170);

  const exifHeader = Buffer.from('Exif\0\0', 'ascii');
  const app1Payload = Buffer.concat([exifHeader, tiff]);
  const app1Header = Buffer.alloc(4);
  app1Header[0] = 0xff;
  app1Header[1] = 0xe1;
  app1Header.writeUInt16BE(app1Payload.length + 2, 2);

  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1Header, app1Payload, Buffer.from([0xff, 0xd9])]);
}

test('extractFileIntel parses JPEG EXIF camera make and GPS coordinates', () => {
  const jpg = buildMinimalJpegWithExifGps();
  const report = extractFileIntel(jpg, 'photo.jpg', 'image/jpeg');
  assert.equal(report.format, 'JPEG');
  assert.equal(report.metadata.camera_make, 'Canon');
  assert.ok(report.gps);
  assert.equal(report.gps.lat, 52.52);
  assert.equal(report.gps.lng, 13.405);
  assert.equal(report.sha256.length, 64);
});

test('extractFileIntel parses PDF Info dictionary metadata', () => {
  const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Author (Alice Analyst) /Producer (LibreOffice 7.6) /Title (Target Dossier) >>\nendobj\n%%EOF', 'latin1');
  const report = extractFileIntel(pdf, 'dossier.pdf', 'application/pdf');
  assert.equal(report.format, 'PDF');
  assert.equal(report.metadata.pdf_version, '1.7');
  assert.equal(report.metadata.pdf_author, 'Alice Analyst');
  assert.equal(report.metadata.pdf_producer, 'LibreOffice 7.6');
  assert.equal(report.metadata.pdf_title, 'Target Dossier');
});

test('extractFileIntel parses Office DOCX docProps/core.xml', () => {
  const xml = Buffer.from('<?xml version="1.0"?><cp:coreProperties><dc:creator>Bob</dc:creator><cp:lastModifiedBy>Eve</cp:lastModifiedBy></cp:coreProperties>');
  const deflated = deflateRawSync(xml);
  const name = Buffer.from('docProps/core.xml');
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(8, 8);
  header.writeUInt32LE(deflated.length, 18);
  header.writeUInt32LE(xml.length, 22);
  header.writeUInt16LE(name.length, 26);
  const zip = Buffer.concat([header, name, deflated]);

  const report = extractFileIntel(zip, 'report.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(report.format, 'OFFICE_XML');
  assert.equal(report.metadata.doc_author, 'Bob');
  assert.equal(report.metadata.doc_last_modified_by, 'Eve');
});
