// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
/**
 * backend/scripts/backup.sh, run against a stand-in pg_dump.
 *
 * The script sets umask 077, which covers only what it creates. A backups
 * folder that already existed, and the dumps an earlier version wrote into it
 * readable by every account, kept their modes, and each holds every password
 * hash and MFA secret on the instance.
 */
import { spawnSync } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

const SCRIPT = path.resolve(__dirname, '../../scripts/backup.sh');

const describeOnPosix = process.platform === 'win32' ? describe.skip : describe;

describeOnPosix('backup.sh', () => {
  let root: string;
  let bin: string;
  let backups: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'cozyvtt-backup-script-'));
    bin = path.join(root, 'bin');
    backups = path.join(root, 'backups');
    await fs.mkdir(bin);
    // Writes a dump the way pg_dump does, whatever it is asked.
    await fs.writeFile(path.join(bin, 'pg_dump'), '#!/bin/sh\necho "-- PostgreSQL database dump complete"\n', { mode: 0o755 });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const run = () =>
    spawnSync('bash', [SCRIPT], {
      cwd: root,
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH ?? ''}`,
        DATABASE_URL: 'postgresql://cozyvtt:secret@localhost:5432/cozyvtt',
        BACKUP_DIR: backups,
      },
    });

  const modeOf = async (p: string) => (await fs.stat(p)).mode & 0o777;

  it('makes a backups folder that already existed, and the dumps already in it, private', async () => {
    await fs.mkdir(backups);
    await fs.chmod(backups, 0o755);
    const older = path.join(backups, 'cozyvtt_20260901_030000.sql.gz');
    await fs.writeFile(older, 'an older dump');
    await fs.chmod(older, 0o644);

    const result = run();

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(await modeOf(backups)).toBe(0o700);
    expect(await modeOf(older)).toBe(0o600);
    const written = (await fs.readdir(backups)).filter((f) => f !== path.basename(older));
    expect(written).toEqual([expect.stringMatching(/^mistwarden_\d{8}_\d{6}\.sql\.gz$/)]);
    expect(await modeOf(path.join(backups, written[0]))).toBe(0o600);
  });

  it('creates a missing backups folder private', async () => {
    const result = run();

    expect(result.status).toBe(0);
    expect(await modeOf(backups)).toBe(0o700);
  });

  // A password with characters a URL cannot hold as they are is written
  // percent-encoded in DATABASE_URL, and the script passed it on still
  // encoded, so pg_dump was refused. An address with no port gave pg_dump the
  // whole address as the port.
  it('decodes a percent-encoded password, and uses port 5432 when the address names none', async () => {
    const seen = path.join(root, 'seen.txt');
    await fs.writeFile(
      path.join(bin, 'pg_dump'),
      `#!/bin/sh\nprintf '%s\\n' "$PGPASSWORD" "$@" > "${seen}"\necho "-- PostgreSQL database dump complete"\n`,
      { mode: 0o755 }
    );

    const result = spawnSync('bash', [SCRIPT], {
      cwd: root,
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH ?? ''}`,
        DATABASE_URL: 'postgresql://cozy%2Badmin:p%40ss%25w0rd@db.internal/cozyvtt?schema=public',
        BACKUP_DIR: backups,
      },
    });

    expect(result.status).toBe(0);
    const [password, ...args] = (await fs.readFile(seen, 'utf8')).trimEnd().split('\n');
    expect(password).toBe('p@ss%w0rd');
    expect(args).toEqual(expect.arrayContaining(['-h', 'db.internal', '-p', '5432', '-U', 'cozy+admin', '-d', 'cozyvtt']));
  });

  // The backend reads a password holding a `%` that encodes nothing as it is
  // written, and connected, while the script turned `%ss` into other bytes.
  it.each(['pa%ss', '100%', 'a%4z'])('passes the password %s, whose %% encodes nothing, as it is written', async (written) => {
    const seen = path.join(root, 'seen.txt');
    await fs.writeFile(path.join(bin, 'pg_dump'), `#!/bin/sh\nprintf '%s\\n' "$PGPASSWORD" > "${seen}"\necho "-- PostgreSQL database dump complete"\n`, { mode: 0o755 });

    const result = spawnSync('bash', [SCRIPT], {
      cwd: root,
      encoding: 'utf8',
      env: { PATH: `${bin}:${process.env.PATH ?? ''}`, DATABASE_URL: `postgresql://cozyvtt:${written}@db.internal/cozyvtt`, BACKUP_DIR: backups },
    });

    expect(result.status).toBe(0);
    expect((await fs.readFile(seen, 'utf8')).trimEnd()).toBe(written);
  });

  // The script dumps the public schema. On an install whose DATABASE_URL names
  // another, that dump holds none of the app's data and everything else in
  // the database, and the script reported success.
  it.each([
    ['?schema=cozy', 'cozy'],
    ['?sslmode=require&schema=My%20Cozy', 'My Cozy'],
  ])('refuses an address ending %s, which names another schema, and dumps nothing', async (query, schema) => {
    const seen = path.join(root, 'seen.txt');
    await fs.writeFile(path.join(bin, 'pg_dump'), `#!/bin/sh\ntouch "${seen}"\n`, { mode: 0o755 });

    const result = spawnSync('bash', [SCRIPT], {
      cwd: root,
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH ?? ''}`,
        DATABASE_URL: `postgresql://cozyvtt:secret@localhost:5432/cozyvtt${query}`,
        BACKUP_DIR: backups,
      },
    });

    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`DATABASE_URL names the database schema "${schema}"`);
    expect(result.stdout).toContain('Restore in the Admin Panel, which keep to the schema DATABASE_URL names.');
    expect(result.stdout).not.toContain('Admin Dashboard');
    await expect(fs.access(seen)).rejects.toThrow();
    expect((await fs.readdir(backups)).filter((f) => f.endsWith('.sql.gz'))).toEqual([]);
  });

  describe('uploads', () => {
    const runWith = (extra: Record<string, string>) =>
      spawnSync('bash', [SCRIPT], {
        cwd: root,
        encoding: 'utf8',
        env: { PATH: `${bin}:${process.env.PATH ?? ''}`, DATABASE_URL: 'postgresql://cozyvtt:secret@localhost:5432/cozyvtt', BACKUP_DIR: backups, ...extra },
      });

    it('archives the uploads folder next to the dump under the same timestamp', async () => {
      await fs.mkdir(path.join(root, 'backend/uploads/maps'), { recursive: true });
      await fs.writeFile(path.join(root, 'backend/uploads/maps/a.png'), 'png');

      const result = runWith({});

      expect(result.status).toBe(0);
      const files = (await fs.readdir(backups)).sort();
      expect(files).toHaveLength(2);
      const stamp = files[0].replace('.sql.gz', '');
      expect(files[1]).toBe(`${stamp}.uploads.tar.gz`);
      const listing = spawnSync('tar', ['-tzf', path.join(backups, files[1])], { encoding: 'utf8' }).stdout;
      expect(listing).toContain('uploads/maps/a.png');
      expect(await modeOf(path.join(backups, files[1]))).toBe(0o600);
    });

    it('skips the uploads with BACKUP_UPLOADS=no', async () => {
      await fs.mkdir(path.join(root, 'backend/uploads'), { recursive: true });
      const result = runWith({ BACKUP_UPLOADS: 'no' });
      expect(result.status).toBe(0);
      expect((await fs.readdir(backups)).filter((f) => f.endsWith('.uploads.tar.gz'))).toEqual([]);
    });

    it('prunes old dumps and uploads archives, under the name before the rename too', async () => {
      await fs.mkdir(backups);
      const longAgo = new Date('2020-01-01');
      const old = ['mistwarden_20200101_000000.sql.gz', 'mistwarden_20200101_000000.uploads.tar.gz', 'cozyvtt_20200101_000000.sql.gz', 'cozyvtt_20200101_000000.uploads.tar.gz'];
      for (const name of old) {
        await fs.writeFile(path.join(backups, name), 'x');
        await fs.utimes(path.join(backups, name), longAgo, longAgo);
      }
      expect(runWith({}).status).toBe(0);
      expect((await fs.readdir(backups)).filter((f) => old.includes(f))).toEqual([]);
    });

    it('under Docker, tars /app/uploads inside the backend container and fails the run if that fails', async () => {
      const seen = path.join(root, 'docker.txt');
      await fs.writeFile(
        path.join(bin, 'docker'),
        `#!/bin/sh\necho "$@" >> "${seen}"\ncase "$*" in\n"compose ps"*) printf 'database\\nbackend\\n';;\n*"exec -T database"*) echo "-- PostgreSQL database dump complete";;\n*"exec -T backend tar"*) [ -n "$FAIL_TAR" ] && exit 1; echo uploads | gzip;;\nesac\n`,
        { mode: 0o755 }
      );
      const env = { DATABASE_URL: '' };

      const ok = runWith(env);
      expect(ok.status).toBe(0);
      expect(await fs.readFile(seen, 'utf8')).toContain('compose exec -T backend tar -czf - -C /app uploads');
      expect((await fs.readdir(backups)).filter((f) => f.endsWith('.uploads.tar.gz'))).toHaveLength(1);

      await fs.rm(backups, { recursive: true });
      const bad = runWith({ ...env, FAIL_TAR: '1' });
      expect(bad.status).toBe(1);
      expect((await fs.readdir(backups)).filter((f) => f.endsWith('.uploads.tar.gz'))).toEqual([]);
    });
  });
});
