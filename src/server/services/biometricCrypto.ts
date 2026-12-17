import crypto from "node:crypto";

/**
 * Backend-only biometric template encryption service (AES-256-GCM).
 *
 * Security & Key Management Design:
 * - Uses a dedicated 256-bit key from BIOMETRIC_ENCRYPTION_KEY (never JWT_SECRET).
 * - Generates a fresh 96-bit (12-byte) cryptographic IV per encryption call.
 * - Binds tenantId, employeeId, and keyVersion as Additional Authenticated Data (AAD)
 *   so encrypted templates cannot be transplanted across tenants or employees.
 * - Supports key rotation via keyVersion: new enrollments use the active version
 *   (BIOMETRIC_ENCRYPTION_KEY_VERSION, default "v1"), while decryption can resolve
 *   historical key versions from BIOMETRIC_ENCRYPTION_KEY_<VERSION> (e.g. _V1, _V2).
 * - Never falls back to plaintext storage and never logs keys or decrypted vectors.
 */

const ALGORITHM = "aes-256-gcm";
const REQUIRED_KEY_BYTES = 32; // 256 bits
const IV_LENGTH_BYTES = 12; // NIST-recommended 96-bit nonce for GCM
const AUTH_TAG_LENGTH_BYTES = 16; // 128-bit authentication tag
const DEFAULT_KEY_VERSION = "v1";

export interface BiometricTemplateContext {
  tenantId: number;
  employeeId: number;
}

export interface EncryptedFaceTemplate {
  encryptedTemplate: string;
  templateIv: string;
  templateAuthTag: string;
  keyVersion: string;
}

export class BiometricEncryptionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BiometricEncryptionConfigError";
  }
}

export class BiometricDecryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BiometricDecryptionError";
  }
}

/**
 * Parses and validates a 256-bit key encoded as either 64 hex chars or 32-byte base64.
 */
function parseEncryptionKey(rawKey: string | undefined, envVarName: string): Buffer {
  const trimmed = rawKey?.trim();
  if (!trimmed) {
    throw new BiometricEncryptionConfigError(
      `Biometric encryption is not configured: ${envVarName} is missing.`
    );
  }

  let keyBuffer: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    keyBuffer = Buffer.from(trimmed, "hex");
  } else {
    keyBuffer = Buffer.from(trimmed, "base64");
  }

  if (keyBuffer.length !== REQUIRED_KEY_BYTES) {
    throw new BiometricEncryptionConfigError(
      `Invalid ${envVarName} length: expected 32 bytes (64 hex chars or 44-char base64).`
    );
  }

  return keyBuffer;
}

function getActiveKeyVersion(): string {
  const version = process.env.BIOMETRIC_ENCRYPTION_KEY_VERSION?.trim();
  return version || DEFAULT_KEY_VERSION;
}

/**
 * Resolves the 32-byte key for a specific keyVersion (supports zero-downtime rotation).
 */
function resolveKeyForVersion(keyVersion: string): Buffer {
  const normalized = keyVersion.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_");
  const versionedEnvName = `BIOMETRIC_ENCRYPTION_KEY_${normalized}`;
  const versionedValue = process.env[versionedEnvName];

  if (versionedValue?.trim()) {
    return parseEncryptionKey(versionedValue, versionedEnvName);
  }

  if (keyVersion === getActiveKeyVersion() || keyVersion === DEFAULT_KEY_VERSION) {
    return parseEncryptionKey(process.env.BIOMETRIC_ENCRYPTION_KEY, "BIOMETRIC_ENCRYPTION_KEY");
  }

  throw new BiometricEncryptionConfigError(
    `No biometric encryption key found for keyVersion "${keyVersion}".`
  );
}

function buildAad(context: BiometricTemplateContext, keyVersion: string): Buffer {
  if (!Number.isInteger(context.tenantId) || context.tenantId <= 0) {
    throw new Error("Invalid tenantId for biometric template AAD.");
  }
  if (!Number.isInteger(context.employeeId) || context.employeeId <= 0) {
    throw new Error("Invalid employeeId for biometric template AAD.");
  }
  return Buffer.from(
    `stratahr:face_template:tenant=${context.tenantId}:employee=${context.employeeId}:key=${keyVersion}`,
    "utf8"
  );
}

/**
 * Returns true if the active biometric encryption key is present and valid.
 */
export function isBiometricEncryptionConfigured(): boolean {
  try {
    resolveKeyForVersion(getActiveKeyVersion());
    return true;
  } catch {
    return false;
  }
}

/**
 * Encrypts a numeric face embedding vector using AES-256-GCM.
 */
export function encryptFaceTemplate(
  embedding: number[],
  context: BiometricTemplateContext
): EncryptedFaceTemplate {
  if (!Array.isArray(embedding) || embedding.length === 0) {
    throw new Error("Face embedding must be a non-empty numeric array.");
  }
  for (let i = 0; i < embedding.length; i++) {
    if (typeof embedding[i] !== "number" || !Number.isFinite(embedding[i])) {
      throw new Error("Face embedding contains non-finite values.");
    }
  }

  const keyVersion = getActiveKeyVersion();
  const key = resolveKeyForVersion(keyVersion);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const aad = buildAad(context, keyVersion);

  // Serialize as compact IEEE-754 Float32Array buffer (canonical representation)
  const floatView = Float32Array.from(embedding);
  const plaintext = Buffer.from(
    floatView.buffer,
    floatView.byteOffset,
    floatView.byteLength
  );

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  cipher.setAAD(aad);

  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedTemplate: encrypted.toString("base64"),
    templateIv: iv.toString("base64"),
    templateAuthTag: authTag.toString("base64"),
    keyVersion,
  };
}

/**
 * Decrypts and authenticates a stored face template. Rejects tampered ciphertexts,
 * mismatched auth tags, or cross-tenant/cross-employee context mismatches.
 */
export function decryptFaceTemplate(
  record: EncryptedFaceTemplate,
  context: BiometricTemplateContext
): number[] {
  const key = resolveKeyForVersion(record.keyVersion);
  const iv = Buffer.from(record.templateIv, "base64");
  const authTag = Buffer.from(record.templateAuthTag, "base64");
  const ciphertext = Buffer.from(record.encryptedTemplate, "base64");

  if (iv.length !== IV_LENGTH_BYTES) {
    throw new BiometricDecryptionError("Invalid biometric template IV length.");
  }
  if (authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new BiometricDecryptionError("Invalid biometric template authentication tag length.");
  }

  const aad = buildAad(context, record.keyVersion);

  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    decipher.setAAD(aad);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    if (decrypted.byteLength === 0 || decrypted.byteLength % 4 !== 0) {
      throw new BiometricDecryptionError("Decrypted biometric template has invalid byte length.");
    }

    const floatView = new Float32Array(
      decrypted.buffer,
      decrypted.byteOffset,
      decrypted.byteLength / 4
    );
    return Array.from(floatView);
  } catch (err) {
    if (err instanceof BiometricDecryptionError || err instanceof BiometricEncryptionConfigError) {
      throw err;
    }
    throw new BiometricDecryptionError(
      "Biometric template decryption or authentication tag verification failed."
    );
  }
}
