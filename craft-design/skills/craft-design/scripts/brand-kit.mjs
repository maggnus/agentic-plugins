#!/usr/bin/env node
// craft-design brand kit: render brand.html from a (possibly partial) brand.json
// with the brand-extract template, the way a desktop design app previews a brand.
//
//   node brand-kit.mjs <dir>/brand.json [--status extracting|ready|draft|failed] [--lang en] [--out <dir>/brand.html]
//
// While the status is `extracting` the page reloads itself, so each pass shows
// up live in the craft-design preview.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), '../library/skills/brand-extract/templates/brand-kit.html');
const STATUSES = ['extracting', 'ready', 'draft', 'failed'];
const LANG_RE = /^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/;
const USAGE = `usage: node brand-kit.mjs <brand.json> [--status ${STATUSES.join('|')}] [--lang en] [--out brand.html]`;

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  if (args[i + 1] === undefined || args[i + 1].startsWith('--')) {
    console.error(`missing value for ${name}`);
    console.error(USAGE);
    process.exit(2);
  }
  return args.splice(i, 2)[1];
};
const status = flag('--status', 'extracting');
const langFlag = flag('--lang');
const outFlag = flag('--out');
const unknown = args.filter(a => a.startsWith('-'));
const input = args[0];
if (unknown.length || !input || args.length > 1 || !STATUSES.includes(status) || (langFlag !== undefined && !LANG_RE.test(langFlag))) {
  if (unknown.length) console.error(`unknown option: ${unknown.join(' ')}`);
  console.error(USAGE);
  process.exit(2);
}
const brandPath = resolve(input);
const dir = dirname(brandPath);
const out = resolve(outFlag ?? join(dir, 'brand.html'));

let brand;
try { brand = JSON.parse(readFileSync(brandPath, 'utf8')); } catch (err) { console.error(`cannot read ${input}: ${err.message}`); process.exit(1); }
if (!brand || typeof brand !== 'object' || Array.isArray(brand)) {
  console.error(`invalid ${input}: expected a JSON object`);
  process.exit(1);
}

const brandLocale = typeof brand.locale === 'string' && LANG_RE.test(brand.locale.trim()) ? brand.locale.trim() : null;
const lang = langFlag ?? brandLocale ?? 'en';

function hostOf(value) {
  try { return value.sourceUrl ? new URL(value.sourceUrl).hostname.replace(/^www\./i, '') : 'Brand'; } catch { return 'Brand'; }
}

const payload = {
  status,
  host: hostOf(brand),
  brand,
  assets: [],
  system: null,
  brandMd: existsSync(join(dir, 'BRAND.md')) ? { href: 'BRAND.md' } : null,
  locale: lang,
};
// Escape `</` and U+2028/U+2029 so the JSON cannot break out of its script tag.
const json = JSON.stringify(payload).replace(/<\//g, '<\\/').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const fontFace = existsSync(join(dir, 'fonts/fonts.css')) ? '@import url("fonts/fonts.css");' : '';

const html = readFileSync(TEMPLATE, 'utf8')
  .split('__CRAFT_BRAND_PAYLOAD__').join(json)
  .split('__CRAFT_BRAND_FONTFACE__').join(fontFace)
  .split('__CRAFT_BRAND_LANG__').join(lang)
  .split('__CRAFT_BRAND_TITLE__').join('Brand Kit');
writeFileSync(out, html);
console.log(out);
