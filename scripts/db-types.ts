import type { PGlite } from '@electric-sql/pglite';

interface ColumnInfo {
  table_name: string;
  column_name: string;
  type_name: string;
  type_kind: string;
  elem_name: string | null;
  elem_kind: string | null;
  not_null: boolean;
  has_default: boolean;
  generated: boolean;
  identity_always: boolean;
}

interface RelationshipInfo {
  constraint_name: string;
  table_name: string;
  columns: string[];
  referenced_table: string;
  referenced_columns: string[];
  one_to_one: boolean;
}

interface FunctionInfo {
  name: string;
  arg_names: string[] | null;
  arg_types: string[];
  arg_modes: string[] | null;
  num_defaults: number;
  return_type: string;
  returns_set: boolean;
}

const NUMBER_TYPES = new Set(['int2', 'int4', 'int8', 'float4', 'float8', 'numeric']);
const STRING_TYPES = new Set([
  'text',
  'varchar',
  'bpchar',
  'uuid',
  'date',
  'time',
  'timetz',
  'timestamp',
  'timestamptz',
  'citext',
  'tsvector',
  'bytea',
  'interval',
  'inet',
]);

function scalarType(name: string, kind: string | null): string {
  if (kind === 'e') return `Database['public']['Enums']['${name}']`;
  if (name === 'bool') return 'boolean';
  if (NUMBER_TYPES.has(name)) return 'number';
  if (STRING_TYPES.has(name)) return 'string';
  if (name === 'json' || name === 'jsonb') return 'Json';
  if (name === 'void') return 'undefined';
  return 'unknown';
}

function columnType(c: Pick<ColumnInfo, 'type_name' | 'type_kind' | 'elem_name' | 'elem_kind'>): string {
  if (c.elem_name) return `${scalarType(c.elem_name, c.elem_kind)}[]`;
  return scalarType(c.type_name, c.type_kind);
}

const indent = (level: number) => '  '.repeat(level);

/** Emits Supabase-CLI-compatible `Database` types for the `public` schema of a migrated database. */
export async function generateDatabaseTypes(db: PGlite): Promise<string> {
  const tables = (
    await db.query<{ name: string }>(
      `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' order by 1`,
    )
  ).rows.map((r) => r.name);

  const columns = (
    await db.query<ColumnInfo>(
      `select c.relname as table_name, a.attname as column_name,
              t.typname as type_name, t.typtype as type_kind,
              et.typname as elem_name, et.typtype as elem_kind,
              a.attnotnull as not_null, a.atthasdef as has_default,
              a.attgenerated <> '' as generated, a.attidentity = 'a' as identity_always
         from pg_attribute a
         join pg_class c on c.oid = a.attrelid
         join pg_namespace n on n.oid = c.relnamespace
         join pg_type t on t.oid = a.atttypid
         left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'
        where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
        order by c.relname, a.attname`,
    )
  ).rows;

  const relationships = (
    await db.query<RelationshipInfo>(
      `select con.conname as constraint_name, src.relname as table_name,
              array(select attname from unnest(con.conkey) with ordinality k(n, i)
                      join pg_attribute on attrelid = con.conrelid and attnum = k.n order by k.i) as columns,
              dst.relname as referenced_table,
              array(select attname from unnest(con.confkey) with ordinality k(n, i)
                      join pg_attribute on attrelid = con.confrelid and attnum = k.n order by k.i) as referenced_columns,
              exists (
                select 1 from pg_constraint u
                 where u.conrelid = con.conrelid and u.contype in ('p', 'u')
                   and (select array_agg(x order by x) from unnest(u.conkey) x)
                     = (select array_agg(x order by x) from unnest(con.conkey) x)
              ) as one_to_one
         from pg_constraint con
         join pg_class src on src.oid = con.conrelid
         join pg_class dst on dst.oid = con.confrelid
         join pg_namespace sn on sn.oid = src.relnamespace
         join pg_namespace dn on dn.oid = dst.relnamespace
        where con.contype = 'f' and sn.nspname = 'public' and dn.nspname = 'public'
        order by src.relname, con.conname`,
    )
  ).rows;

  const enums = (
    await db.query<{ name: string; labels: string[] }>(
      `select t.typname as name, array_agg(e.enumlabel order by e.enumsortorder) as labels
         from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
        where n.nspname = 'public' group by t.typname order by 1`,
    )
  ).rows;

  const functions = (
    await db.query<FunctionInfo>(
      `select p.proname as name, p.proargnames as arg_names,
              array(select t.typname from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) with ordinality a(oid, i)
                      join pg_type t on t.oid = a.oid order by a.i) as arg_types,
              p.proargmodes::text[] as arg_modes, p.pronargdefaults as num_defaults,
              rt.typname as return_type, p.proretset as returns_set
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         join pg_type rt on rt.oid = p.prorettype
        where n.nspname = 'public' and p.prokind = 'f' and rt.typname <> 'trigger'
        order by p.proname`,
    )
  ).rows;

  const typeKinds = new Map(
    (
      await db.query<{ name: string; kind: string; elem: string | null; elem_kind: string | null }>(
        `select t.typname as name, t.typtype as kind, et.typname as elem, et.typtype as elem_kind
           from pg_type t left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'`,
      )
    ).rows.map((r) => [r.name, r]),
  );
  const pgType = (name: string) => {
    const info = typeKinds.get(name);
    return columnType({
      type_name: name,
      type_kind: info?.kind ?? 'b',
      elem_name: info?.elem ?? null,
      elem_kind: info?.elem_kind ?? null,
    });
  };

  const out: string[] = [];
  out.push('// Generated by `npm run db:types` from supabase/migrations. Do not edit by hand.');
  out.push('');
  out.push(
    'export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];',
  );
  out.push('');
  out.push('export type Database = {');
  out.push(`${indent(1)}__InternalSupabase: {`);
  out.push(`${indent(2)}PostgrestVersion: '13';`);
  out.push(`${indent(1)}};`);
  out.push(`${indent(1)}public: {`);
  out.push(`${indent(2)}Tables: {`);

  for (const table of tables) {
    const cols = columns.filter((c) => c.table_name === table);
    out.push(`${indent(3)}${table}: {`);

    out.push(`${indent(4)}Row: {`);
    for (const c of cols) {
      out.push(`${indent(5)}${c.column_name}: ${columnType(c)}${c.not_null ? '' : ' | null'};`);
    }
    out.push(`${indent(4)}};`);

    out.push(`${indent(4)}Insert: {`);
    for (const c of cols) {
      if (c.generated || c.identity_always) {
        out.push(`${indent(5)}${c.column_name}?: never;`);
        continue;
      }
      const optional = !c.not_null || c.has_default;
      out.push(
        `${indent(5)}${c.column_name}${optional ? '?' : ''}: ${columnType(c)}${c.not_null ? '' : ' | null'};`,
      );
    }
    out.push(`${indent(4)}};`);

    out.push(`${indent(4)}Update: {`);
    for (const c of cols) {
      if (c.generated || c.identity_always) {
        out.push(`${indent(5)}${c.column_name}?: never;`);
        continue;
      }
      out.push(`${indent(5)}${c.column_name}?: ${columnType(c)}${c.not_null ? '' : ' | null'};`);
    }
    out.push(`${indent(4)}};`);

    const rels = relationships.filter((r) => r.table_name === table);
    if (rels.length === 0) {
      out.push(`${indent(4)}Relationships: [];`);
    } else {
      out.push(`${indent(4)}Relationships: [`);
      for (const r of rels) {
        out.push(`${indent(5)}{`);
        out.push(`${indent(6)}foreignKeyName: '${r.constraint_name}';`);
        out.push(`${indent(6)}columns: [${r.columns.map((c) => `'${c}'`).join(', ')}];`);
        out.push(`${indent(6)}isOneToOne: ${r.one_to_one};`);
        out.push(`${indent(6)}referencedRelation: '${r.referenced_table}';`);
        out.push(`${indent(6)}referencedColumns: [${r.referenced_columns.map((c) => `'${c}'`).join(', ')}];`);
        out.push(`${indent(5)}},`);
      }
      out.push(`${indent(4)}];`);
    }
    out.push(`${indent(3)}};`);
  }
  out.push(`${indent(2)}};`);
  out.push(`${indent(2)}Views: {`);
  out.push(`${indent(3)}[_ in never]: never;`);
  out.push(`${indent(2)}};`);

  if (functions.length === 0) {
    out.push(`${indent(2)}Functions: {`);
    out.push(`${indent(3)}[_ in never]: never;`);
    out.push(`${indent(2)}};`);
  } else {
    out.push(`${indent(2)}Functions: {`);
    for (const f of functions) {
      const modes = f.arg_modes ?? f.arg_types.map(() => 'i');
      const names = f.arg_names ?? [];
      const inputs: Array<{ name: string; type: string }> = [];
      const outputs: Array<{ name: string; type: string }> = [];
      f.arg_types.forEach((type, i) => {
        const entry = { name: names[i] ?? `arg${i}`, type: pgType(type) };
        if (modes[i] === 'i' || modes[i] === 'b') inputs.push(entry);
        if (modes[i] === 'o' || modes[i] === 'b' || modes[i] === 't') outputs.push(entry);
      });
      out.push(`${indent(3)}${f.name}: {`);
      if (inputs.length === 0) {
        out.push(`${indent(4)}Args: never;`);
      } else {
        out.push(`${indent(4)}Args: {`);
        inputs.forEach((arg, i) => {
          const optional = i >= inputs.length - f.num_defaults;
          out.push(`${indent(5)}${arg.name}${optional ? '?' : ''}: ${arg.type};`);
        });
        out.push(`${indent(4)}};`);
      }
      let returns: string;
      if (outputs.length > 0) {
        const fields = outputs.map((o) => `${o.name}: ${o.type}`).join('; ');
        returns = `{ ${fields} }${f.returns_set ? '[]' : ''}`;
      } else {
        returns = `${pgType(f.return_type)}${f.returns_set ? '[]' : ''}`;
      }
      out.push(`${indent(4)}Returns: ${returns};`);
      out.push(`${indent(3)}};`);
    }
    out.push(`${indent(2)}};`);
  }

  out.push(`${indent(2)}Enums: {`);
  for (const e of enums) {
    out.push(`${indent(3)}${e.name}: ${e.labels.map((l) => `'${l}'`).join(' | ')};`);
  }
  out.push(`${indent(2)}};`);
  out.push(`${indent(2)}CompositeTypes: {`);
  out.push(`${indent(3)}[_ in never]: never;`);
  out.push(`${indent(2)}};`);
  out.push(`${indent(1)}};`);
  out.push('};');
  out.push('');
  out.push("type PublicSchema = Database['public'];");
  out.push('');
  out.push("export type Tables<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Row'];");
  out.push(
    "export type TablesInsert<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Insert'];",
  );
  out.push(
    "export type TablesUpdate<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Update'];",
  );
  out.push("export type Enums<T extends keyof PublicSchema['Enums']> = PublicSchema['Enums'][T];");
  out.push('');
  out.push('export const Constants = {');
  out.push(`${indent(1)}public: {`);
  out.push(`${indent(2)}Enums: {`);
  for (const e of enums) {
    out.push(`${indent(3)}${e.name}: [${e.labels.map((l) => `'${l}'`).join(', ')}],`);
  }
  out.push(`${indent(2)}},`);
  out.push(`${indent(1)}},`);
  out.push('} as const;');
  out.push('');
  return out.join('\n');
}
