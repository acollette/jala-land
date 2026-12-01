// One launcher at a time: a lock file that holds the process id of the launcher that runs. A lock left by a
// launcher that is gone is taken over.

import { open, readFile, unlink, mkdir } from 'node:fs/promises';
import path from 'node:path';

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

/** Take the lock, or throw if another launcher holds it. Returns { release }. */
export async function acquireLock(file, pid = process.pid) {
  await mkdir(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const handle = await open(file, 'wx');
      await handle.writeFile(`${pid}\n`);
      await handle.close();
      return { release: () => unlink(file).catch(() => {}) };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const holder = Number((await readFile(file, 'utf8').catch(() => '')).trim());
      if (Number.isInteger(holder) && holder > 0 && alive(holder)) throw new Error(`another launcher is running (process ${holder}, lock ${file})`);
      await unlink(file).catch(() => {}); // left by a launcher that is gone
    }
  }
  throw new Error(`the lock ${file} could not be taken`);
}
