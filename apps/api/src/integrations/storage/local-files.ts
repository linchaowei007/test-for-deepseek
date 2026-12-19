import { readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

export async function listLocalUploadFiles(baseDir: string): Promise<string[]> {
  const files: string[] = [];

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return;
      }
      throw error;
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile()) {
        files.push(relative(baseDir, fullPath).split(sep).join('/'));
      }
    }
  }

  await walk(baseDir);
  return files.sort();
}
