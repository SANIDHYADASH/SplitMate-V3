import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { createTestDb } from '../tests/db/harness.ts';
import { generateDatabaseTypes } from './db-types.ts';

const target = path.resolve(import.meta.dirname, '..', 'src', 'types', 'database.ts');
const db = await createTestDb();
mkdirSync(path.dirname(target), { recursive: true });
writeFileSync(target, await generateDatabaseTypes(db), 'utf8');
await db.close();
console.log(`Wrote ${path.relative(process.cwd(), target)}`);
