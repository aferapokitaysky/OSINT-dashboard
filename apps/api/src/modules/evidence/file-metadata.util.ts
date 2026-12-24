import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

export interface FileIntelReport {
  filename: string;
  sizeBytes: number;
  mimeType: string;
  format: 'JPEG' | 'PNG' | 'PDF' | 'OFFICE_XML' | 'UNKNOWN';
  sha256: string;
  md5: string;
  metadata: Record<string, string | number>;
  gps?: { lat: number; lng: number; altitude?: number };
}

function readU16(buf: Buffer, off: number, le: boolean): number {
  return le ? buf.readUInt16LE(off) : buf.readUInt16BE(off);
}

function readU32(buf: Buffer, off: number, le: boolean): number {
  return le ? buf.readUInt32LE(off) : buf.readUInt32BE(off);
}

function readRational(buf: Buffer, off: number, le: boolean): number {
  if (off + 8 > buf.length) return 0;
  const num = readU32(buf, off, le);
  const den = readU32(buf, off + 4, le);
  return den === 0 ? 0 : num / den;
}

function readAscii(buf: Buffer, off: number, count: number): string {
  const safeEnd = Math.min(buf.length, off + Math.max(0, count));
  return buf.subarray(off, safeEnd).toString('utf8').replace(/\0+$/g, '').trim();
}

function parseJpegExif(buf: Buffer): { metadata: Record<string, string | number>; gps?: { lat: number; lng: number; altitude?: number } } {
  const metadata: Record<string, string | number> = {};
  if (buf.length < 12 || buf[0] !== 0xff || buf[1] !== 0xd8) return { metadata };

  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    if (marker === 0xda || marker === 0xd9) break; // SOS or EOI
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2 || offset + 2 + segLen > buf.length) break;

    if (marker === 0xe1 && buf.subarray(offset + 4, offset + 10).toString('ascii') === 'Exif\0\0') {
      const tiffStart = offset + 10;
      if (tiffStart + 8 > buf.length) break;
      const byteOrder = buf.subarray(tiffStart, tiffStart + 2).toString('ascii');
      const le = byteOrder === 'II';
      if (!le && byteOrder !== 'MM') break;

      const ifd0Offset = readU32(buf, tiffStart + 4, le);
      const ifd0Pos = tiffStart + ifd0Offset;
      let exifIfdPos = 0;
      let gpsIfdPos = 0;

      const readIfd = (pos: number, tagMap: Record<number, string>) => {
        if (pos + 2 > buf.length) return;
        const count = readU16(buf, pos, le);
        for (let i = 0; i < count; i++) {
          const entry = pos + 2 + i * 12;
          if (entry + 12 > buf.length) break;
          const tag = readU16(buf, entry, le);
          const type = readU16(buf, entry + 2, le);
          const valCount = readU32(buf, entry + 4, le);
          const valField = entry + 8;

          if (tag === 0x8769) {
            exifIfdPos = tiffStart + readU32(buf, valField, le);
            continue;
          }
          if (tag === 0x8825) {
            gpsIfdPos = tiffStart + readU32(buf, valField, le);
            continue;
          }

          const name = tagMap[tag];
          if (!name) continue;

          if (type === 2 && valCount > 0 && valCount < 512) {
            const strOff = valCount <= 4 ? valField : tiffStart + readU32(buf, valField, le);
            const str = readAscii(buf, strOff, valCount);
            if (str) metadata[name] = str;
          } else if (type === 3 && valCount === 1) {
            metadata[name] = readU16(buf, valField, le);
          } else if (type === 4 && valCount === 1) {
            metadata[name] = readU32(buf, valField, le);
          }
        }
      };

      readIfd(ifd0Pos, {
        0x010f: 'camera_make',
        0x0110: 'camera_model',
        0x0131: 'software',
        0x0132: 'modify_date',
        0x013b: 'artist',
        0x8298: 'copyright',
      });

      if (exifIfdPos > tiffStart && exifIfdPos < buf.length) {
        readIfd(exifIfdPos, {
          0x9003: 'date_time_original',
          0x9004: 'create_date',
          0xa434: 'lens_model',
        });
      }

      if (gpsIfdPos > tiffStart && gpsIfdPos + 2 < buf.length) {
        let latRef = 'N';
        let lngRef = 'E';
        let latArr: number[] | null = null;
        let lngArr: number[] | null = null;
        let altitude: number | undefined;

        const gCount = readU16(buf, gpsIfdPos, le);
        for (let i = 0; i < gCount; i++) {
          const entry = gpsIfdPos + 2 + i * 12;
          if (entry + 12 > buf.length) break;
          const tag = readU16(buf, entry, le);
          const valCount = readU32(buf, entry + 4, le);
          const valField = entry + 8;

          if (tag === 0x0001) latRef = readAscii(buf, valField, Math.min(valCount, 4)) || 'N';
          if (tag === 0x0003) lngRef = readAscii(buf, valField, Math.min(valCount, 4)) || 'E';
          if (tag === 0x0002 && valCount === 3) {
            const off = tiffStart + readU32(buf, valField, le);
            latArr = [readRational(buf, off, le), readRational(buf, off + 8, le), readRational(buf, off + 16, le)];
          }
          if (tag === 0x0004 && valCount === 3) {
            const off = tiffStart + readU32(buf, valField, le);
            lngArr = [readRational(buf, off, le), readRational(buf, off + 8, le), readRational(buf, off + 16, le)];
          }
          if (tag === 0x0006) {
            const off = tiffStart + readU32(buf, valField, le);
            altitude = Number(readRational(buf, off, le).toFixed(1));
          }
        }

        if (latArr && lngArr) {
          let lat = latArr[0] + latArr[1] / 60 + latArr[2] / 3600;
          let lng = lngArr[0] + lngArr[1] / 60 + lngArr[2] / 3600;
          if (latRef.toUpperCase() === 'S') lat = -lat;
          if (lngRef.toUpperCase() === 'W') lng = -lng;
          if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)) {
            const gps = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), ...(altitude !== undefined ? { altitude } : {}) };
            metadata.gps_latitude = gps.lat;
            metadata.gps_longitude = gps.lng;
            if (altitude !== undefined) metadata.gps_altitude_m = altitude;
            return { metadata, gps };
          }
        }
      }
      break;
    }

    offset += 2 + segLen;
  }

  return { metadata };
}

function parsePngMetadata(buf: Buffer): Record<string, string | number> {
  const metadata: Record<string, string | number> = {};
  if (buf.length < 33) return metadata;
  metadata.width = buf.readUInt32BE(16);
  metadata.height = buf.readUInt32BE(20);

  let off = 8;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('ascii');
    if (off + 12 + len > buf.length) break;
    if (type === 'tEXt' && len < 4096) {
      const data = buf.subarray(off + 8, off + 8 + len);
      const nul = data.indexOf(0);
      if (nul > 0) {
        const key = data.subarray(0, nul).toString('latin1').trim();
        const val = data.subarray(nul + 1).toString('latin1').trim();
        if (key && val) metadata[`png_${key.toLowerCase().replace(/[^a-z0-9_]/g, '_')}`] = val.slice(0, 200);
      }
    }
    if (type === 'IEND') break;
    off += 12 + len;
  }
  return metadata;
}

function parsePdfMetadata(buf: Buffer): Record<string, string | number> {
  const metadata: Record<string, string | number> = {};
  const text = buf.toString('latin1');
  const fields: Array<[string, string]> = [
    ['Title', 'pdf_title'],
    ['Author', 'pdf_author'],
    ['Subject', 'pdf_subject'],
    ['Creator', 'pdf_creator'],
    ['Producer', 'pdf_producer'],
    ['CreationDate', 'pdf_creation_date'],
    ['ModDate', 'pdf_mod_date'],
  ];
  for (const [pdfKey, outKey] of fields) {
    const re = new RegExp(`/${pdfKey}\\s*\\(([^)]{1,240})\\)`);
    const m = text.match(re);
    if (m && m[1]) {
      metadata[outKey] = m[1].replace(/\\([()\\])/g, '$1').trim();
    }
  }
  const versionMatch = text.slice(0, 16).match(/%PDF-(\d\.\d)/);
  if (versionMatch) metadata.pdf_version = versionMatch[1];
  return metadata;
}

function parseOfficeCoreXml(buf: Buffer): Record<string, string | number> {
  const metadata: Record<string, string | number> = {};
  // Scan ZIP local file headers (PK\x03\x04) for docProps/core.xml
  let off = 0;
  while (off + 30 < buf.length) {
    if (buf[off] !== 0x50 || buf[off + 1] !== 0x4b || buf[off + 2] !== 0x03 || buf[off + 3] !== 0x04) {
      break;
    }
    const compression = buf.readUInt16LE(off + 8);
    const compressedSize = buf.readUInt32LE(off + 18);
    const uncompressedSize = buf.readUInt32LE(off + 22);
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const nameStart = off + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (dataStart > buf.length) break;
    const entryName = buf.subarray(nameStart, nameStart + nameLen).toString('utf8');

    if (entryName === 'docProps/core.xml' && compressedSize > 0 && compressedSize < 262_144 && uncompressedSize < 524_288 && dataStart + compressedSize <= buf.length) {
      try {
        const rawEntry = buf.subarray(dataStart, dataStart + compressedSize);
        const xml = (compression === 8 ? inflateRawSync(rawEntry, { maxOutputLength: 524_288 }) : rawEntry).toString('utf8');
        const tags: Array<[string, string]> = [
          ['dc:title', 'doc_title'],
          ['dc:creator', 'doc_author'],
          ['cp:lastModifiedBy', 'doc_last_modified_by'],
          ['dcterms:created', 'doc_created'],
          ['dcterms:modified', 'doc_modified'],
          ['cp:revision', 'doc_revision'],
        ];
        for (const [tag, key] of tags) {
          const re = new RegExp(`<${tag}[^>]*>([^<]{1,240})</${tag}>`, 'i');
          const m = xml.match(re);
          if (m && m[1].trim()) metadata[key] = m[1].trim();
        }
      } catch {
        // Ignore malformed zip entry
      }
      break;
    }

    if (compressedSize === 0) break;
    off = dataStart + compressedSize;
  }
  return metadata;
}

export function extractFileIntel(buf: Buffer, filename: string, mimeType = 'application/octet-stream'): FileIntelReport {
  const sha256 = createHash('sha256').update(buf).digest('hex');
  const md5 = createHash('md5').update(buf).digest('hex');

  let format: FileIntelReport['format'] = 'UNKNOWN';
  let metadata: Record<string, string | number> = {};
  let gps: FileIntelReport['gps'];

  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    format = 'JPEG';
    const parsed = parseJpegExif(buf);
    metadata = parsed.metadata;
    gps = parsed.gps;
  } else if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    format = 'PNG';
    metadata = parsePngMetadata(buf);
  } else if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    format = 'PDF';
    metadata = parsePdfMetadata(buf);
  } else if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    format = 'OFFICE_XML';
    metadata = parseOfficeCoreXml(buf);
  }

  return {
    filename,
    sizeBytes: buf.length,
    mimeType,
    format,
    sha256,
    md5,
    metadata,
    ...(gps ? { gps } : {}),
  };
}
