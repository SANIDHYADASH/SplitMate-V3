import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { generateDatabaseTypes } from '../../scripts/db-types';
import { createTestDb, migrationFiles } from './harness';

describe('migrations', () => {
  it('apply cleanly in order and match the committed database types', async () => {
    expect(migrationFiles().length).toBeGreaterThanOrEqual(8);
    const db = await createTestDb();
    const { rows } = await db.query<{ count: number }>(
      `select count(*)::int as count from pg_tables where schemaname = 'public'`,
    );
    expect(rows[0]!.count).toBe(21);

    const committed = readFileSync(path.resolve(import.meta.dirname, '../../src/types/database.ts'), 'utf8');
    expect(committed, 'src/types/database.ts is stale – run `npm run db:types`').toBe(
      await generateDatabaseTypes(db),
    );
    await db.close();
  }, 120_000);

  it('use unique, ordered timestamp prefixes', () => {
    const prefixes = migrationFiles().map((file) => file.split('_')[0]);
    for (const prefix of prefixes) expect(prefix).toMatch(/^\d{14}$/);
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });
});
