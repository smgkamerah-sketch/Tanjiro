import crypto from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomAlphanumeric(length: number): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

/**
 * Generates collision-resistant receipt/invoice codes safe under concurrent requests:
 * e.g., KWT-20261209-7K3M9P
 */
export function generateUniqueCode(prefix: string): string {
  const cleanPrefix = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12) || 'KWT';
  const now = new Date();
  const yyyymmdd = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`;
  return `${cleanPrefix}-${yyyymmdd}-${randomAlphanumeric(6)}`;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const ALLOWED_PROOF_MIMES = new Set(['image/jpeg', 'image/png', 'application/pdf']);
export const MAX_PROOF_BYTES = 2 * 1024 * 1024; // 2 MB

/**
 * Validates base64-encoded transfer proof file (MIME allowlist, magic bytes, <= 2MB)
 */
export function validateAndDecodeProofFile(params: {
  fileName: string;
  mimeType: string;
  base64Data: string;
}): { cleanFileName: string; mimeType: string; sizeBytes: number; normalizedBase64: string } {
  const mimeType = params.mimeType.trim().toLowerCase();
  if (!ALLOWED_PROOF_MIMES.has(mimeType)) {
    throw new HttpError(400, 'Format file bukti tidak didukung. Gunakan JPG, PNG, atau PDF.');
  }

  // Strip optional data URL prefix if sent
  const rawBase64 = params.base64Data.includes(',')
    ? params.base64Data.slice(params.base64Data.indexOf(',') + 1).trim()
    : params.base64Data.trim();

  if (!rawBase64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(rawBase64)) {
    throw new HttpError(400, 'Data file bukti transfer tidak valid.');
  }

  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length === 0) {
    throw new HttpError(400, 'File bukti transfer kosong.');
  }
  if (buffer.length > MAX_PROOF_BYTES) {
    throw new HttpError(400, 'Ukuran file bukti transfer melebihi batas maksimal 2 MB.');
  }

  // Verify file magic bytes match declared MIME type
  const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isPdf =
    buffer.length >= 4 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46;

  if (
    (mimeType === 'image/jpeg' && !isJpeg) ||
    (mimeType === 'image/png' && !isPng) ||
    (mimeType === 'application/pdf' && !isPdf)
  ) {
    throw new HttpError(400, 'Isi file tidak sesuai dengan format JPG, PNG, atau PDF yang dipilih.');
  }

  const cleanFileName =
    params.fileName
      .replace(/[/\\:*?"<>|\x00-\x1f]/g, '_')
      .trim()
      .slice(0, 120) || 'bukti-transfer';

  return {
    cleanFileName,
    mimeType,
    sizeBytes: buffer.length,
    normalizedBase64: buffer.toString('base64'),
  };
}
