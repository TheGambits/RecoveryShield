/**
 * Local cryptographic helpers for Recovery Shield PIN lock and WebAuthn capability checks.
 * PINs are never stored in plaintext — only salted SHA-256 hashes are saved locally.
 */

export function generateSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}:recovery-shield-v1`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyPin(pin: string, salt: string | null, expectedHash: string | null): Promise<boolean> {
  if (!salt || !expectedHash) return true;
  const computed = await hashPin(pin, salt);
  return computed === expectedHash;
}

export async function checkBiometricSupport(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}
