import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { World } from '../game/World.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultSaveDirectory = path.resolve(__dirname, '../../saves');

export class WorldStore {
  constructor({ directory = defaultSaveDirectory, filename = 'aloterra_world.json', keepBackups = 20 } = {}) {
    this.directory = directory;
    this.filename = filename;
    this.keepBackups = keepBackups;
    this.savePath = path.join(directory, filename);
    this.backupDirectory = path.join(directory, 'backups');
    this.saveInProgress = null;
  }

  async load(registry) {
    let content;
    try {
      content = await readFile(this.savePath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    const snapshot = JSON.parse(content);
    return World.fromSnapshot(snapshot, registry);
  }

  async save(world) {
    if (this.saveInProgress) return this.saveInProgress;
    this.saveInProgress = this.writeAtomically(world);
    try {
      return await this.saveInProgress;
    } finally {
      this.saveInProgress = null;
    }
  }

  async writeAtomically(world) {
    await mkdir(this.directory, { recursive: true });
    const snapshot = world.toSnapshot();
    snapshot.savedAt = new Date().toISOString();
    const temporaryPath = `${this.savePath}.${process.pid}.${Date.now()}.tmp`;
    try {
      await writeFile(temporaryPath, `${JSON.stringify(snapshot)}\n`, { encoding: 'utf8', mode: 0o600 });
      await rename(temporaryPath, this.savePath);
    } catch (error) {
      await rm(temporaryPath, { force: true }).catch(() => undefined);
      throw error;
    }
    const details = await stat(this.savePath);
    return { path: this.savePath, bytes: details.size, savedAt: snapshot.savedAt };
  }

  async backup(world) {
    await this.save(world);
    await mkdir(this.backupDirectory, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(this.backupDirectory, `aloterra_world_${timestamp}.json`);
    await copyFile(this.savePath, backupPath);
    await this.pruneBackups();
    return backupPath;
  }

  async pruneBackups() {
    const files = (await readdir(this.backupDirectory, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name)
      .sort()
      .reverse();
    for (const filename of files.slice(this.keepBackups)) {
      await rm(path.join(this.backupDirectory, filename), { force: true });
    }
  }
}
