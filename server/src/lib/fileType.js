// Identify an uploaded file by its first bytes, not by its name or the type the client claims.

const startsWith = (buffer, bytes, offset = 0) => bytes.every((byte, i) => buffer[offset + i] === byte);
const ascii = (text) => [...text].map((char) => char.charCodeAt(0));

/**
 * @param {Buffer} buffer
 * @returns {{ contentType: string, ext: string } | null}
 */
export function sniffFileType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return { contentType: 'image/jpeg', ext: 'jpg' };
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { contentType: 'image/png', ext: 'png' };
  if (startsWith(buffer, ascii('RIFF')) && startsWith(buffer, ascii('WEBP'), 8)) return { contentType: 'image/webp', ext: 'webp' };
  if (startsWith(buffer, ascii('%PDF-'))) return { contentType: 'application/pdf', ext: 'pdf' };
  return null;
}
