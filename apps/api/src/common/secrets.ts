export function getDevSecret(name: string, devDefault: string): string {
  const value = process.env[name];
  if (value && value.length > 0) {
    return value;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return devDefault;
}
