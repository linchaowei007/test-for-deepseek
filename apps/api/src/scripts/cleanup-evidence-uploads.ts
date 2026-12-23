import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { cleanupExpiredEvidenceUploads } from '../refunds/evidence-upload-cleanup';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const DEFAULT_RETENTION_HOURS = 24;

function parseOptions(argv: string[]): {
  dryRun: boolean;
  retentionHours: number;
} {
  const args = argv.filter((arg) => arg !== '--');
  const dryRun = args.includes('--dry-run');
  const configuredArg = args.find((arg) => arg.startsWith('--retention-hours='));
  const raw = configuredArg
    ? configuredArg.slice('--retention-hours='.length)
    : process.env.EVIDENCE_UPLOAD_RETENTION_HOURS ?? String(DEFAULT_RETENTION_HOURS);
  const retentionHours = Number(raw);
  if (!Number.isFinite(retentionHours) || retentionHours < 0) {
    throw new Error(`无效的配额记录保留小时数: ${raw}`);
  }
  return { dryRun, retentionHours };
}

async function main(): Promise<void> {
  const { dryRun, retentionHours } = parseOptions(process.argv.slice(2));
  const prisma = new PrismaClient();
  try {
    const summary = await cleanupExpiredEvidenceUploads(prisma, {
      retentionMs: retentionHours * 60 * 60 * 1000,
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
