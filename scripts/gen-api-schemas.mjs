// Generates src/api/schemas.gen.ts (zod schemas + types) from the backend's
// OpenAPI document, src/api/openapi.json. Run `npm run gen:api` after copying
// a new openapi.json from the API repo; never edit the output by hand.
//
// Mapping (OpenAPI 3.1 → zod 4):
//   enum                     → z.enum([...])            closed: an unknown value fails loudly
//                              …except the OPEN word lists below, which the API grows
//                              (numbers: z.union of z.literal, since z.enum takes strings only)
//   anyOf [X, {type: null}]  → X.nullable()
//   not in `required`        → .optional()
//   integer / minimum / max  → z.number().int().min().max()
//   format: date-time        → z.iso.datetime({ offset: true })
//                            …but a wall-clock time the contract says is "without offset" (scheduled_local_time)
//                              also accepts no offset: z.iso.datetime({ offset: true, local: true })
//   format: uuid             → z.string()               ids are opaque here; the server owns their format
//   additionalProperties     → z.record(z.string(), …)  when there are no named properties
//   objects                  → z.object (unknown extra fields are dropped, so additive API changes do not break the app)
import { readFileSync, writeFileSync } from 'node:fs';

const SRC = 'src/api/openapi.json';
const OUT = 'src/api/schemas.gen.ts';
const doc = JSON.parse(readFileSync(SRC, 'utf8'));
const schemas = doc.components.schemas;

/**
 * Word lists the API adds to as it grows (a new role, permission, channel, post format or
 * reason). Read closed, one new word would fail the whole answer, and a person could not even
 * sign in. So these are read calmly instead:
 *   in a list of words (capabilities: [...])  → an unknown word is left out
 *   as a single word (code: "...")            → an unknown word is kept as its text, so a
 *                                               blocker the web does not know yet still blocks
 * EXTRA holds the words open API PRs already add, so the screens can name them before the PRs
 * merge. Drop a word from here once it is in openapi.json.
 */
const OPEN = new Set(['AccessEventAction', 'AccountChannel', 'BlockerCode', 'Capability', 'Channel', 'PostFormat', 'Role', 'SuggestionFailure', 'ValidationInputKind']);
const EXTRA = {
  AccessEventAction: ['ACCOUNT_DATA_DELETED'], // API #107
  AccountChannel: ['x'], // API main 13c10f8 (NRC-31): X accounts fit the model; no connector until NRC-71
  BlockerCode: [
    'ACCOUNT_FORMAT_NOT_SUPPORTED', 'CHANNEL_RULES_NOT_CHECKED', // API #93
    'ASSET_ARCHIVED', 'MEDIA_ITEMS_NOT_SUPPORTED', // API #100
    'CAPTION_TOO_LONG', // API #98
    'VIDEO_MISSING', 'VIDEO_NOT_VALIDATED', // API #110
  ],
  Capability: ['job:operate', 'policy_alert:manage'], // API #124, #126
  Channel: ['linkedin', 'threads', 'x'], // API #98
  PostFormat: ['short_video'], // API #110
  Role: ['operator'], // API #124
  SuggestionFailure: ['VALIDATION_COST_LIMIT', 'VALIDATION_DAILY_BUDGET_REACHED'], // API #115
};

const refName = (ref) => ref.replace('#/components/schemas/', '');
/** A schema name as a TypeScript name: FastAPI splits some into "X-Input" / "X-Output". */
const ident = (name) => name.replace(/[^A-Za-z0-9_$]/g, '_');
const isNull = (s) => s && s.type === 'null';

function deps(s, out = new Set()) {
  if (!s || typeof s !== 'object') return out;
  if (Array.isArray(s)) { for (const x of s) deps(x, out); return out; }
  if (s.$ref) out.add(refName(s.$ref));
  for (const v of Object.values(s)) deps(v, out);
  return out;
}

function zod(s, outerDescription = '') {
  if (s.$ref) return OPEN.has(refName(s.$ref)) ? `openWord(${ident(refName(s.$ref))})` : ident(refName(s.$ref));
  if (s.anyOf || s.oneOf) {
    const parts = s.anyOf ?? s.oneOf;
    const nonNull = parts.filter((p) => !isNull(p));
    const inner = nonNull.length === 1 ? zod(nonNull[0], s.description ?? outerDescription) : `z.union([${nonNull.map(zod).join(', ')}])`;
    return nonNull.length < parts.length ? `${inner}.nullable()` : inner;
  }
  if (s.enum) {
    // z.enum takes strings only; a number list (page_size: 10, 20, 30, 50) is a union of literals.
    if (s.enum.every((v) => typeof v === 'string')) return `z.enum([${s.enum.map((v) => JSON.stringify(v)).join(', ')}])`;
    const lits = s.enum.map((v) => `z.literal(${JSON.stringify(v)})`);
    return lits.length === 1 ? lits[0] : `z.union([${lits.join(', ')}])`;
  }
  if (s.const !== undefined) return `z.literal(${JSON.stringify(s.const)})`;
  switch (s.type) {
    case 'string': {
      if (s.format === 'date-time') return /without offset/i.test(s.description ?? outerDescription) ? 'z.iso.datetime({ offset: true, local: true })' : 'z.iso.datetime({ offset: true })';
      let z = 'z.string()';
      if (s.minLength != null) z += `.min(${s.minLength})`;
      if (s.maxLength != null) z += `.max(${s.maxLength})`;
      return z;
    }
    case 'integer':
    case 'number': {
      let z = s.type === 'integer' ? 'z.number().int()' : 'z.number()';
      if (s.minimum != null) z += `.min(${s.minimum})`;
      if (s.maximum != null) z += `.max(${s.maximum})`;
      return z;
    }
    case 'boolean': return 'z.boolean()';
    case 'null': return 'z.null()';
    case 'array':
      if (s.items?.$ref && OPEN.has(refName(s.items.$ref))) return `knownWords(${ident(refName(s.items.$ref))})`;
      return `z.array(${s.items ? zod(s.items) : 'z.unknown()'})`;
    case 'object':
    case undefined: {
      const props = s.properties ?? {};
      const names = Object.keys(props);
      if (!names.length) {
        const ap = s.additionalProperties;
        return `z.record(z.string(), ${ap && typeof ap === 'object' && Object.keys(ap).length ? zod(ap) : 'z.unknown()'})`;
      }
      const required = new Set(s.required ?? []);
      const fields = names.map((n) => {
        const key = /^[A-Za-z_$][\w$]*$/.test(n) ? n : JSON.stringify(n);
        return `  ${key}: ${zod(props[n])}${required.has(n) ? '' : '.optional()'},`;
      });
      return `z.object({\n${fields.join('\n')}\n})`;
    }
    default:
      throw new Error(`Unsupported schema type ${s.type}`);
  }
}

// Dependencies first, so every schema is declared before it is used.
const order = [];
const seen = new Set();
function visit(name, stack = []) {
  if (seen.has(name)) return;
  if (stack.includes(name)) throw new Error(`Circular schema reference: ${[...stack, name].join(' → ')}`);
  for (const d of deps(schemas[name])) if (d !== name) visit(d, [...stack, name]);
  seen.add(name);
  order.push(name);
}
for (const name of Object.keys(schemas).sort()) visit(name);

const lines = [
  '// Generated by scripts/gen-api-schemas.mjs from src/api/openapi.json',
  `// (${doc.info.title} ${doc.info.version}). Do not edit by hand: run \`npm run gen:api\`.`,
  "import { z } from 'zod';",
  '',
  '/**',
  ' * A word from a list the API grows (scripts/gen-api-schemas.mjs, OPEN). An unknown one is kept as its',
  ' * text rather than failing the answer; it is typed as the known words, so every label lookup of these',
  ' * lists falls back to the text itself (see the label maps that read them).',
  ' */',
  'const openWord = <T extends z.ZodEnum>(known: T) => known.or(z.string()) as unknown as z.ZodType<z.infer<T>, z.infer<T>>;',
  '/** A list of such words: the ones this web does not know yet are left out. */',
  'const knownWords = <T extends z.ZodEnum>(known: T) =>',
  '  z.array(z.unknown()).transform((words) => words.filter((w): w is z.infer<T> => known.safeParse(w).success));',
  '',
];
for (const name of order) {
  const s = schemas[name];
  if (s.description) lines.push(`/** ${s.description.replace(/\*\//g, '*\\/').replace(/\s*\n\s*/g, ' ')} */`);
  if (OPEN.has(name)) {
    const extra = (EXTRA[name] ?? []).filter((w) => !s.enum.includes(w));
    lines.push(`export const ${ident(name)} = ${zod({ ...s, enum: [...s.enum, ...extra] })};`);
    lines.push(`export type ${ident(name)} = z.infer<typeof ${ident(name)}>;`);
    lines.push('');
    continue;
  }
  lines.push(`export const ${ident(name)} = ${zod(s)};`);
  lines.push(`export type ${ident(name)} = z.infer<typeof ${ident(name)}>;`);
  lines.push('');
}
lines.push('/** Every schema type by name, as `components["schemas"]` was in the OpenAPI types. */');
lines.push('export interface Schemas {');
for (const name of order) lines.push(ident(name) === name ? `  ${name}: ${name};` : `  '${name}': ${ident(name)};`);
lines.push('}');
lines.push('');
writeFileSync(OUT, lines.join('\n'));
console.log(`Wrote ${OUT}: ${order.length} schemas.`);
