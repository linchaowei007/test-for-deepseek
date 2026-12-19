import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { cleanupOrphanUploads } from '../integrations/storage/local-orphan-cleanup';
import { resolveLocalUploadDir } from '../integrations/storage/local-storage.driver';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const DEFAULT_MIN_AGE_MINUTES = 24 * 60;

function parseOptions(argv: string[]): { dryRun: boolean; minAgeMinutes: number } {
  const args = argv.filter((arg) => arg !== '--');
  const dryRun = args.includes('--dry-run');
  const configuredArg = args.find((arg) => arg.startsWith('--min-age-minutes='));
  const raw = configuredArg
    ? configuredArg.slice('--min-age-minutes='.length)
    : process.env.ORPHAN_UPLOAD_MIN_AGE_MINUTES ?? String(DEFAULT_MIN_AGE_MINUTES);
  const minAgeMinutes = Number(raw);
  if (!Number.isFinite(minAgeMinutes) || minAgeMinutes < 0) {
    throw new Error(`无效的最小保留分钟数: ${raw}`);
  }
  return { dryRun, minAgeMinutes };
}

async function main(): Promise<void> {
  const driverName = (process.env.STORAGE_DRIVER ?? 'local').trim().toLowerCase();
  if (driverName !== '' && driverName !== 'local') {
    throw new Error('本地孤儿文件清理仅支持 STORAGE_DRIVER=local');
  }
  const { dryRun, minAgeMinutes } = parseOptions(process.argv.slice(2));
  const prisma = new PrismaClient();
  try {
    const summary = await cleanupOrphanUploads({
      prisma,
      baseDir: resolveLocalUploadDir(),
      minAgeMs: minAgeMinutes * 60 * 1000,
      dryRun,
    });
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
