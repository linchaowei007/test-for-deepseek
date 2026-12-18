import { describe, expect, it } from 'vitest';
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from './password';

describe('password hashing', () => {
  it('hashes a password with scrypt and a random salt', () => {
    const first = hashPassword('CorrectHorse123!');
    const second = hashPassword('CorrectHorse123!');

    expect(first).not.toContain('CorrectHorse123!');
    expect(first.startsWith('scrypt$')).toBe(true);
    expect(first).not.toBe(second);
    expect(verifyPassword('CorrectHorse123!', first)).toBe(true);
    expect(verifyPassword('CorrectHorse123!', second)).toBe(true);
  });

  it('rejects a wrong password or malformed stored hash', () => {
    const stored = hashPassword('CorrectHorse123!');

    expect(verifyPassword('wrong-password', stored)).toBe(false);
    expect(verifyPassword('CorrectHorse123!', 'plain-text')).toBe(false);
    expect(verifyPassword('CorrectHorse123!', 'scrypt$salt$')).toBe(false);
    expect(verifyPassword('CorrectHorse123!', 'bcrypt$salt$hash')).toBe(false);
  });

  it('provides a fixed scrypt dummy hash that always fails verification', () => {
    expect(DUMMY_PASSWORD_HASH.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('anything', DUMMY_PASSWORD_HASH)).toBe(false);
    expect(verifyPassword('', DUMMY_PASSWORD_HASH)).toBe(false);
  });
});
