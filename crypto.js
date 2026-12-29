/**
 * Vynk - Two-Tier Zero-Knowledge Cryptography Engine
 * Conforms to plan.md Architecture (Sections 12, 13, 14, 27)
 *
 * 1. Master Password + Salt -> Key Encryption Key (KEK) via PBKDF2 (SHA-256, 600,000 iters)
 * 2. Cryptographically random 256-bit AES-GCM Vault Key (Kasa Anahtarı)
 * 3. KEK encrypts the raw Vault Key -> stored as encryptedVaultKey
 * 4. Vault Key encrypts records and the auth verification token
 * 5. Master Password Change: re-encrypts ONLY the Vault Key with a new KEK
 *
 * The in-memory session Vault Key is imported as non-extractable; raw key bytes are zeroed after use.
 * Older payloads (v2 without `kdf`, 250k iterations, and v1 single-key vaults) still open and are
 * flagged with `needsUpgrade` so the app can migrate them via `upgradeVault`.
 */

const cryptoApi = globalThis.crypto;

class CryptoEngine {
  constructor() {
    this.PBKDF2_ITERATIONS = 600000;
    this.LEGACY_PBKDF2_ITERATIONS = 250000;
    this.MIN_PBKDF2_ITERATIONS = 100000;
    this.MAX_PBKDF2_ITERATIONS = 2000000;
    this.SALT_BYTE_LENGTH = 16;
    this.IV_BYTE_LENGTH = 12;
    this.VAULT_KEY_BYTE_LENGTH = 32;
    this.AUTH_TOKEN = 'VYNK_VAULT_AUTHENTICATED_V2';
    this.COMPAT_V2_TOKENS = new Set(['VYNK_VAULT_AUTHENTICATED_V2', 'AEGIS_VAULT_AUTHENTICATED_V2']);
    this.LEGACY_AUTH_TOKEN = 'AEGIS_VAULT_AUTHENTICATED_V1';
    this.UNLOCK_ERROR_MESSAGE = 'Kasayı açamadık. Ana şifrenizi kontrol edin.';
  }

  // Convert string to Uint8Array (UTF-8)
  strToBuf(str) {
    return new TextEncoder().encode(str);
  }

  // Convert ArrayBuffer to string (UTF-8)
  bufToStr(buf) {
    return new TextDecoder().decode(buf);
  }

  // Convert ArrayBuffer/Uint8Array to Base64
  bufToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  // Convert Base64 to Uint8Array
  base64ToBuf(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  // Generate cryptographically secure random bytes
  getRandomBytes(length) {
    const bytes = new Uint8Array(length);
    cryptoApi.getRandomValues(bytes);
    return bytes;
  }

  kdfRecord() {
    return { name: 'PBKDF2', hash: 'SHA-256', iterations: this.PBKDF2_ITERATIONS };
  }

  // Payloads written before the kdf field existed used the legacy iteration count.
  // Reject malformed, overly weak, or DoS-sized iteration counts before invoking WebCrypto.
  iterationsOf(vaultPayload) {
    if (!vaultPayload || !vaultPayload.kdf) {
      return this.LEGACY_PBKDF2_ITERATIONS;
    }
    const { name, hash, iterations } = vaultPayload.kdf;
    if (name !== undefined && name !== 'PBKDF2') {
      throw new Error('INVALID_KDF');
    }
    if (hash !== undefined && hash !== 'SHA-256') {
      throw new Error('INVALID_KDF');
    }
    if (
      typeof iterations !== 'number' ||
      !Number.isSafeInteger(iterations) ||
      iterations < this.MIN_PBKDF2_ITERATIONS ||
      iterations > this.MAX_PBKDF2_ITERATIONS
    ) {
      throw new Error('INVALID_KDF');
    }
    return iterations;
  }

  // Derive Key Encryption Key (KEK) from Master Password and Salt
  async deriveKEK(masterPassword, salt, iterations = this.PBKDF2_ITERATIONS) {
    const baseKey = await cryptoApi.subtle.importKey(
      'raw',
      this.strToBuf(masterPassword),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    return await cryptoApi.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  // Import raw key bytes as a non-extractable session key, then wipe the raw bytes in place
  async importSessionKey(rawBytes) {
    const bytes = ArrayBuffer.isView(rawBytes) ? rawBytes : new Uint8Array(rawBytes);
    try {
      return await cryptoApi.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    } finally {
      bytes.fill(0);
    }
  }

  // Encrypt plaintext string using CryptoKey
  async encrypt(plaintext, key) {
    return this.encryptBinary(this.strToBuf(plaintext), key);
  }

  // Decrypt ciphertext using CryptoKey and IV
  async decrypt(encryptedObj, key) {
    return this.bufToStr(await this.decryptBinary(encryptedObj, key));
  }

  // Encrypt binary buffer (e.g. raw vault key)
  async encryptBinary(binaryBuffer, key) {
    const iv = this.getRandomBytes(this.IV_BYTE_LENGTH);
    const cipherBuffer = await cryptoApi.subtle.encrypt({ name: 'AES-GCM', iv }, key, binaryBuffer);

    return {
      iv: this.bufToBase64(iv),
      ciphertext: this.bufToBase64(cipherBuffer)
    };
  }

  // Decrypt binary buffer (e.g. raw vault key)
  async decryptBinary(encryptedObj, key) {
    const iv = this.base64ToBuf(encryptedObj.iv);
    const cipherBuffer = this.base64ToBuf(encryptedObj.ciphertext);
    return await cryptoApi.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBuffer);
  }

  // Wrap raw vault key bytes under a fresh salt/KEK derived from the master password
  async wrapVaultKey(rawVaultKey, masterPassword) {
    const salt = this.getRandomBytes(this.SALT_BYTE_LENGTH);
    const kek = await this.deriveKEK(masterPassword, salt);
    return {
      salt: this.bufToBase64(salt),
      kdf: this.kdfRecord(),
      encryptedVaultKey: await this.encryptBinary(rawVaultKey, kek)
    };
  }

  // Decrypt the raw vault key bytes of a v2 payload (caller must zero them)
  async unwrapRawVaultKey(vaultPayload, masterPassword) {
    const salt = this.base64ToBuf(vaultPayload.salt);
    const kek = await this.deriveKEK(masterPassword, salt, this.iterationsOf(vaultPayload));
    return new Uint8Array(await this.decryptBinary(vaultPayload.encryptedVaultKey, kek));
  }

  // Create a brand new vault: returns the payload to store and the session vault key
  async createVault(masterPassword, initialItems = [], createdAt = new Date().toISOString()) {
    const rawVaultKey = this.getRandomBytes(this.VAULT_KEY_BYTE_LENGTH);
    try {
      const wrapped = await this.wrapVaultKey(rawVaultKey, masterPassword);
      const vaultKey = await this.importSessionKey(rawVaultKey);

      const payload = {
        version: 2,
        createdAt,
        updatedAt: new Date().toISOString(),
        ...wrapped,
        auth: await this.encrypt(this.AUTH_TOKEN, vaultKey),
        data: await this.encrypt(JSON.stringify(initialItems), vaultKey)
      };
      return { payload, vaultKey };
    } finally {
      rawVaultKey.fill(0);
    }
  }

  isValidAuthToken(token) {
    return this.COMPAT_V2_TOKENS.has(token);
  }

  // Unlock vault using Master Password
  async unlockVault(vaultPayload, masterPassword) {
    try {
      if (vaultPayload.version === 1 || !vaultPayload.encryptedVaultKey) {
        return await this.unlockLegacyV1(vaultPayload, masterPassword);
      }

      const rawVaultKey = await this.unwrapRawVaultKey(vaultPayload, masterPassword);
      const vaultKey = await this.importSessionKey(rawVaultKey);

      const decryptedAuth = await this.decrypt(vaultPayload.auth, vaultKey);
      if (!this.isValidAuthToken(decryptedAuth)) {
        throw new Error('AUTH_FAILED');
      }

      const items = JSON.parse(await this.decrypt(vaultPayload.data, vaultKey));
      const needsUpgrade = this.iterationsOf(vaultPayload) < this.PBKDF2_ITERATIONS;
      return { vaultKey, items, needsUpgrade };
    } catch (err) {
      // User-friendly error conforming to plan.md section 28 & 29
      throw new Error(this.UNLOCK_ERROR_MESSAGE);
    }
  }

  // v1: the password-derived key encrypted records directly (no separate vault key)
  async unlockLegacyV1(vaultPayload, masterPassword) {
    const salt = this.base64ToBuf(vaultPayload.salt);
    const key = await this.deriveKEK(masterPassword, salt, this.iterationsOf(vaultPayload));
    const decryptedAuth = await this.decrypt(vaultPayload.auth, key);
    if (decryptedAuth !== this.LEGACY_AUTH_TOKEN) {
      throw new Error('AUTH_FAILED');
    }
    const items = JSON.parse(await this.decrypt(vaultPayload.data, key));
    return { vaultKey: key, items, needsUpgrade: true };
  }

  // Migrate an old payload to the current format. Returns the new payload and session key.
  async upgradeVault(vaultPayload, masterPassword, items) {
    if (vaultPayload.version === 1 || !vaultPayload.encryptedVaultKey) {
      // v1 -> v2: new random vault key, records re-encrypted once
      return this.createVault(masterPassword, items, vaultPayload.createdAt);
    }

    // v2 with weak KDF: keep the vault key, only re-wrap it with a stronger KEK
    const rawVaultKey = await this.unwrapRawVaultKey(vaultPayload, masterPassword);
    try {
      const wrapped = await this.wrapVaultKey(rawVaultKey, masterPassword);
      const vaultKey = await this.importSessionKey(rawVaultKey);
      const payload = { ...vaultPayload, ...wrapped, updatedAt: new Date().toISOString() };
      return { payload, vaultKey };
    } finally {
      rawVaultKey.fill(0);
    }
  }

  // Save updated items using active Vault Key
  async saveVaultItems(items, vaultKey, existingVaultPayload) {
    const encryptedData = await this.encrypt(JSON.stringify(items), vaultKey);

    return {
      ...existingVaultPayload,
      updatedAt: new Date().toISOString(),
      data: encryptedData
    };
  }

  // Change master password: decrypts the Vault Key with the current password, re-encrypts ONLY the
  // Vault Key under a new salt/KEK. Records are not re-encrypted (plan.md Section 27).
  // Rejects if the current password is wrong.
  async changeMasterPassword(currentPassword, newMasterPassword, existingVaultPayload) {
    if (existingVaultPayload.version !== 2 || !existingVaultPayload.encryptedVaultKey) {
      throw new Error('UPGRADE_REQUIRED');
    }

    const rawVaultKey = await this.unwrapRawVaultKey(existingVaultPayload, currentPassword);
    try {
      const wrapped = await this.wrapVaultKey(rawVaultKey, newMasterPassword);
      return {
        ...existingVaultPayload,
        ...wrapped,
        updatedAt: new Date().toISOString()
      };
    } finally {
      rawVaultKey.fill(0);
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CryptoEngine };
} else {
  window.cryptoEngine = new CryptoEngine();
}
