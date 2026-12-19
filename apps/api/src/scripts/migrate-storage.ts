import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { LocalStorageDriver, resolveLocalUploadDir } from '../integrations/storage/local-storage.driver';
import { migrateLocalUploadsToDriver } from '../integrations/storage/storage-migration';
import { createStorageDriverFromEnv } from '../integrations/storage/storage.service';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const dryRun = args.includes('--dry-run');
  const driver = createStorageDriverFromEnv();
  if (driver instanceof LocalStorageDriver) {
    throw new Error('请先设置 STORAGE_DRIVER=cos 并配置 COS_* 环境变量，再执行本地图片迁移');
  }
  const prisma = new PrismaClient();
  try {
    const summary = await migrateLocalUploadsToDriver({
      prisma,
      sourceDir: resolveLocalUploadDir(),
      targetDriver: driver,
      dryRun,
    });
    console.log(JSON.stringify(summary, null, 2));
    if (summary.missingObjects.length > 0) {
      console.error(
        `有 ${summary.missingObjects.length} 个对象在本地目录缺失，对应订单快照保持原 URL 未回填`,
      );
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
