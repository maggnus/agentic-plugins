#!/usr/bin/env node
// Rebuild, verify, or re-index the craft-design library.
//
//   node craft-design/scripts/sync-library.mjs <upstream checkout>
//   node craft-design/scripts/sync-library.mjs --rebuild-catalog
//   node craft-design/scripts/sync-library.mjs --check [library-dir]
//
// The curated selection, preserved paths, rebrand rules, and post-sync hygiene
// checks live in craft-design/sync.config.json.
//
// IMPORTANT: Paths listed in config.preservedPaths (library/craft/,
// library/directions.md, library/skills/design-system/) are hand-curated
// craft-design sources. Syncing from upstream NEVER deletes or overwrites
// them — it only refreshes upstream-synced skills, design-systems, frames,
// and catalog.tsv.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pluginRoot = resolve(import.meta.dirname, '..');
const skillRoot = join(pluginRoot, 'skills/craft-design');
const libraryRoot = join(skillRoot, 'library');
const overlaysRoot = join(pluginRoot, 'overlays');
const config = JSON.parse(readFileSync(join(pluginRoot, 'sync.config.json'), 'utf8'));

// ---------------------------------------------------------------- frontmatter

function parseYaml(text) {
  const lines = text.split('\n');
  let i = 0;
  const indentOf = line => line.match(/^ */)[0].length;
  const skip = () => { while (i < lines.length && /^\s*(#.*)?$/.test(lines[i])) i++; };
  const scalar = raw => {
    const v = raw.trim();
    if (v === '') return '';
    if (/^".*"$/.test(v)) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
    if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
    if (/^\[.*\]$/.test(v)) return v.slice(1, -1).split(',').map(s => scalar(s)).filter(s => s !== '');
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    return v.replace(/\s+#.*$/, '');
  };
  const block = (style, parentIndent) => {
    const out = [];
    let indent = null;
    while (i < lines.length) {
      const line = lines[i];
      if (line.trim() === '') { out.push(''); i++; continue; }
      const n = indentOf(line);
      if (n <= parentIndent) break;
      indent ??= n;
      out.push(line.slice(indent));
      i++;
    }
    while (out.length && out.at(-1) === '') out.pop();
    return style.startsWith('>') ? out.join(' ').replace(/\s+/g, ' ').trim() : out.join('\n');
  };
  const node = indent => {
    skip();
    if (i >= lines.length) return null;
    const first = lines[i];
    if (indentOf(first) < indent) return null;
    if (first.trim().startsWith('- ') || first.trim() === '-') {
      const list = [];
      const at = indentOf(first);
      while (i < lines.length) {
        skip();
        if (i >= lines.length) break;
        const line = lines[i];
        if (indentOf(line) !== at || !line.trim().startsWith('-')) break;
        const rest = line.trim().slice(1).trim();
        if (/^[\w.-]+:(\s|$)/.test(rest)) {
          lines[i] = ' '.repeat(at + 2) + rest;
          list.push(map(at + 2));
        } else { i++; list.push(scalar(rest)); }
      }
      return list;
    }
    return map(indentOf(first));
  };
  const map = at => {
    const out = {};
    while (i < lines.length) {
      skip();
      if (i >= lines.length) break;
      const line = lines[i];
      const n = indentOf(line);
      if (n < at) break;
      if (n > at) { i++; continue; }
      const m = line.trim().match(/^([^:]+?):(?:\s+(.*))?$/);
      if (!m) { i++; continue; }
      const [, key, value = ''] = m;
      i++;
      if (/^[|>][+-]?$/.test(value.trim())) out[key] = block(value.trim(), at);
      else if (value.trim() === '') out[key] = node(at + 1);
      else out[key] = scalar(value);
    }
    return out;
  };
  return map(0);
}

function splitFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, front: '', body: text };
  let meta = {};
  try { meta = parseYaml(m[1]) ?? {}; } catch { meta = {}; }
  return { meta, front: m[0], body: text.slice(m[0].length) };
}

// ---------------------------------------------------------------- helpers

const oneLine = value => String(value ?? '').replace(/\s+/g, ' ').replace(/\t/g, ' ').trim();
const list = value => (Array.isArray(value) ? value : value ? [value] : []).map(v => oneLine(v)).filter(Boolean);
const slug = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'section';
const clip = (text, n) => (text.length > n ? text.slice(0, n - 1).trimEnd() + '…' : text);

function walk(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

// ---------------------------------------------------------------- rebrand

const rebrand = config.rebrand;
const rebrandRules = rebrand.rules.map(rule => ({
  re: new RegExp(rule.match, rule.flags ?? 'g'),
  to: rule.to,
  only: rule.only ? new RegExp(rule.only) : null,
}));
const textFile = new RegExp(rebrand.textFiles);
const dropFile = (rebrand.dropFiles ?? []).map(pattern => new RegExp(pattern));
const forbidden = new RegExp(rebrand.forbidden, 'i');

function rebrandText(text, relPath) {
  const payloads = [];
  text = text.replace(/base64,[A-Za-z0-9+/=]{200,}/g, match => `\u0000${payloads.push(match) - 1}\u0000`);
  for (const rule of rebrandRules) if (!rule.only || rule.only.test(relPath)) text = text.replace(rule.re, rule.to);
  return text.replace(/\u0000(\d+)\u0000/g, (_, n) => payloads[Number(n)]);
}

const pathRules = (rebrand.pathRules ?? []).map(rule => ({ re: new RegExp(rule.match, rule.flags ?? 'g'), to: rule.to }));
const rebrandPath = relPath => pathRules.reduce((path, rule) => path.replace(rule.re, rule.to), relPath);

export function rebrandTree(dir, root = dir) {
  for (const path of walk(dir)) {
    const rel = relative(root, path).replaceAll('\\', '/');
    if (dropFile.some(pattern => pattern.test(rel))) { rmSync(path); continue; }
    if (!textFile.test(rel)) continue;
    const text = readFileSync(path, 'utf8');
    const out = rebrandText(text, rel);
    if (out !== text) writeFileSync(path, out);
  }
  for (const path of walk(dir)) {
    const rel = relative(root, path).replaceAll('\\', '/');
    const renamed = rebrandPath(rel);
    if (renamed === rel) continue;
    mkdirSync(dirname(join(root, renamed)), { recursive: true });
    renameSync(path, join(root, renamed));
  }
}

export function applyCraftRequiresOverride(entryText, extras) {
  const additions = [...new Set(list(extras))];
  if (!additions.length) return entryText;
  const fmMatch = entryText.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/);
  if (!fmMatch) return entryText;

  const nl = entryText.includes('\r\n') ? '\r\n' : '\n';
  const lines = fmMatch[1].split(/\r?\n/);
  const body = entryText.slice(fmMatch[0].length);
  const indentOf = line => line.match(/^ */)[0].length;
  const isBlankOrComment = line => /^\s*(#.*)?$/.test(line);

  let topStart = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^(?:craft|od):\s*(?:#.*)?$/.test(lines[i])) {
      topStart = i;
      break;
    }
  }

  if (topStart === -1) {
    const out = [
      ...lines,
      'craft:',
      '  craft:',
      `    requires: [${additions.join(', ')}]`,
    ];
    return `---${nl}${out.join(nl)}${nl}---${fmMatch[2]}${body}`;
  }

  let topEnd = lines.length;
  for (let i = topStart + 1; i < lines.length; i++) {
    if (isBlankOrComment(lines[i])) continue;
    if (indentOf(lines[i]) === 0) {
      topEnd = i;
      break;
    }
  }

  let topInsertAt = topEnd;
  while (topInsertAt > topStart + 1 && lines[topInsertAt - 1].trim() === '') topInsertAt--;

  let childIndent = 2;
  for (let i = topStart + 1; i < topEnd; i++) {
    if (!isBlankOrComment(lines[i])) {
      childIndent = indentOf(lines[i]);
      break;
    }
  }

  let nestedStart = -1;
  for (let i = topStart + 1; i < topEnd; i++) {
    if (isBlankOrComment(lines[i])) continue;
    if (indentOf(lines[i]) === childIndent && /^craft:\s*(?:#.*)?$/.test(lines[i].trim())) {
      nestedStart = i;
      break;
    }
  }

  if (nestedStart === -1) {
    const pad = ' '.repeat(childIndent);
    lines.splice(topInsertAt, 0, `${pad}craft:`, `${pad}  requires: [${additions.join(', ')}]`);
    return `---${nl}${lines.join(nl)}${nl}---${fmMatch[2]}${body}`;
  }

  let nestedEnd = topEnd;
  for (let i = nestedStart + 1; i < topEnd; i++) {
    if (isBlankOrComment(lines[i])) continue;
    if (indentOf(lines[i]) <= childIndent) {
      nestedEnd = i;
      break;
    }
  }

  let nestedInsertAt = nestedEnd;
  while (nestedInsertAt > nestedStart + 1 && lines[nestedInsertAt - 1].trim() === '') nestedInsertAt--;

  let reqIndent = childIndent + 2;
  for (let i = nestedStart + 1; i < nestedEnd; i++) {
    if (!isBlankOrComment(lines[i])) {
      reqIndent = indentOf(lines[i]);
      break;
    }
  }

  let reqLine = -1;
  for (let i = nestedStart + 1; i < nestedEnd; i++) {
    if (isBlankOrComment(lines[i])) continue;
    if (indentOf(lines[i]) === reqIndent && /^requires:\s*/.test(lines[i].trim())) {
      reqLine = i;
      break;
    }
  }

  if (reqLine === -1) {
    lines.splice(nestedInsertAt, 0, `${' '.repeat(reqIndent)}requires: [${additions.join(', ')}]`);
    return `---${nl}${lines.join(nl)}${nl}---${fmMatch[2]}${body}`;
  }

  const afterKey = lines[reqLine].trim().slice('requires:'.length).trim();

  const inlineMatch = afterKey.match(/^\[([\s\S]*)\](\s*#.*)?$/);
  if (inlineMatch) {
    const existing = inlineMatch[1]
      .split(',')
      .map(s => s.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
    const missing = additions.filter(item => !existing.includes(item));
    if (!missing.length) return entryText;
    const comment = inlineMatch[2] ?? '';
    lines[reqLine] = `${' '.repeat(reqIndent)}requires: [${[...existing, ...missing].join(', ')}]${comment}`;
    return `---${nl}${lines.join(nl)}${nl}---${fmMatch[2]}${body}`;
  }

  if (afterKey === '' || afterKey.startsWith('#')) {
    const existing = [];
    let itemIndent = reqIndent + 2;
    let lastItemLine = reqLine;
    for (let i = reqLine + 1; i < nestedEnd; i++) {
      if (isBlankOrComment(lines[i])) continue;
      const ind = indentOf(lines[i]);
      if (ind <= reqIndent) break;
      const trimmed = lines[i].trim();
      if (trimmed.startsWith('-')) {
        itemIndent = ind;
        lastItemLine = i;
        const val = trimmed.slice(1).trim().replace(/\s+#.*$/, '').replace(/^['"]|['"]$/g, '');
        if (val) existing.push(val);
      }
    }
    const missing = additions.filter(item => !existing.includes(item));
    if (!missing.length) return entryText;
    const pad = ' '.repeat(itemIndent);
    lines.splice(lastItemLine + 1, 0, ...missing.map(item => `${pad}- ${item}`));
    return `---${nl}${lines.join(nl)}${nl}---${fmMatch[2]}${body}`;
  }

  const existingVal = afterKey.replace(/\s+#.*$/, '').replace(/^['"]|['"]$/g, '');
  const existing = existingVal ? [existingVal] : [];
  const missing = additions.filter(item => !existing.includes(item));
  if (!missing.length) return entryText;
  lines[reqLine] = `${' '.repeat(reqIndent)}requires: [${[...existing, ...missing].join(', ')}]`;
  return `---${nl}${lines.join(nl)}${nl}---${fmMatch[2]}${body}`;
}

const normalizeSectionPrefix = value => {
  const raw = oneLine(value);
  if (!raw) return '';
  return /^\d+$/.test(raw) ? raw.padStart(2, '0') : raw;
};

export function applyEntryOverlay(entryText, overlayText) {
  const cleanOverlay = String(overlayText ?? '').trim();
  if (!cleanOverlay) return entryText;
  const { front, body } = splitFrontmatter(entryText);
  const trimmedBody = body.replace(/^\n+/, '');
  if (trimmedBody === cleanOverlay || trimmedBody.startsWith(cleanOverlay + '\n\n') || trimmedBody.startsWith(cleanOverlay + '\n')) {
    return entryText;
  }
  const existingMatch = trimmedBody.match(/^(> \*\*craft-design adaptation[^\n]*(?:\n>[^\n]*)*)\n*/);
  const rest = existingMatch ? trimmedBody.slice(existingMatch[0].length) : trimmedBody;
  return front + '\n' + cleanOverlay + '\n\n' + rest;
}

export function applyCoreSectionsOverride(entryText, sections) {
  const normalized = [...new Set(list(sections).map(normalizeSectionPrefix).filter(Boolean))];
  if (!normalized.length) return entryText;
  const fmMatch = entryText.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/);
  if (!fmMatch) return entryText;

  const nl = entryText.includes('\r\n') ? '\r\n' : '\n';
  const lines = fmMatch[1].split(/\r?\n/);
  const body = entryText.slice(fmMatch[0].length);
  const indentOf = line => line.match(/^ */)[0].length;
  const isBlankOrComment = line => /^\s*(#.*)?$/.test(line);
  const formattedList = `[${normalized.map(s => JSON.stringify(s)).join(', ')}]`;

  let topStart = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^(?:craft|od):\s*(?:#.*)?$/.test(lines[i])) {
      topStart = i;
      break;
    }
  }
  if (topStart === -1) {
    lines.push('craft:', `  core_sections: ${formattedList}`);
    return `---${nl}${lines.join(nl)}${nl}---${fmMatch[2]}${body}`;
  }

  let topEnd = lines.length;
  for (let i = topStart + 1; i < lines.length; i++) {
    if (isBlankOrComment(lines[i])) continue;
    if (indentOf(lines[i]) === 0) {
      topEnd = i;
      break;
    }
  }
  let topInsertAt = topEnd;
  while (topInsertAt > topStart + 1 && lines[topInsertAt - 1].trim() === '') topInsertAt--;

  let childIndent = 2;
  for (let i = topStart + 1; i < topEnd; i++) {
    if (!isBlankOrComment(lines[i])) {
      childIndent = indentOf(lines[i]);
      break;
    }
  }
  const pad = ' '.repeat(childIndent);

  let csLine = -1;
  for (let i = topStart + 1; i < topEnd; i++) {
    if (isBlankOrComment(lines[i])) continue;
    if (indentOf(lines[i]) === childIndent && /^core_sections:\s*/.test(lines[i].trim())) {
      csLine = i;
      break;
    }
  }

  if (csLine === -1) {
    lines.splice(topInsertAt, 0, `${pad}core_sections: ${formattedList}`);
    return `---${nl}${lines.join(nl)}${nl}---${fmMatch[2]}${body}`;
  }

  const afterKey = lines[csLine].trim().slice('core_sections:'.length).trim();
  let blockEnd = csLine + 1;
  let existing = [];
  const inlineMatch = afterKey.match(/^\[([\s\S]*)\](\s*#.*)?$/);
  if (inlineMatch) {
    existing = inlineMatch[1]
      .split(',')
      .map(s => normalizeSectionPrefix(s.trim().replace(/^['"]|['"]$/g, '')))
      .filter(Boolean);
  } else if (afterKey === '' || afterKey.startsWith('#')) {
    for (let i = csLine + 1; i < topEnd; i++) {
      if (isBlankOrComment(lines[i])) { blockEnd = i + 1; continue; }
      if (indentOf(lines[i]) <= childIndent) break;
      blockEnd = i + 1;
      const trimmed = lines[i].trim();
      if (trimmed.startsWith('-')) {
        const val = normalizeSectionPrefix(trimmed.slice(1).trim().replace(/\s+#.*$/, '').replace(/^['"]|['"]$/g, ''));
        if (val) existing.push(val);
      }
    }
  }
  if (JSON.stringify(existing) === JSON.stringify(normalized)) return entryText;
  lines.splice(csLine, blockEnd - csLine, `${pad}core_sections: ${formattedList}`);
  return `---${nl}${lines.join(nl)}${nl}---${fmMatch[2]}${body}`;
}

export function applyFrontmatterOverrides(entryText, override) {
  if (!override || typeof override !== 'object') return entryText;
  const fmMatch = entryText.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/);
  if (!fmMatch) return entryText;
  const nl = entryText.includes('\r\n') ? '\r\n' : '\n';
  const lines = fmMatch[1].split(/\r?\n/);
  const body = entryText.slice(fmMatch[0].length);
  const replaceTopLevelKey = (key, replacementLines) => {
    const start = lines.findIndex(line => new RegExp(`^${key}:\\s*`).test(line));
    if (start === -1) {
      lines.push(...replacementLines);
      return;
    }
    let end = start + 1;
    while (end < lines.length) {
      const l = lines[end];
      if (l.trim() !== '' && !/^\s/.test(l)) break;
      end++;
    }
    while (end > start + 1 && lines[end - 1].trim() === '') end--;
    lines.splice(start, end - start, ...replacementLines);
  };
  if (typeof override.description === 'string' && override.description.trim()) {
    const descLines = override.description.trim().split(/\r?\n/).map(l => `  ${l}`);
    replaceTopLevelKey('description', ['description: |', ...descLines]);
  }
  if (Array.isArray(override.triggers) && override.triggers.length) {
    const trigLines = override.triggers.map(t => `  - ${JSON.stringify(String(t))}`);
    replaceTopLevelKey('triggers', ['triggers:', ...trigLines]);
  }
  return `---${nl}${lines.join(nl)}${nl}---${fmMatch[2]}${body}`;
}

export function unsplitEntry(dir, entryText, thresholdBytes = config.splitThresholdBytes) {
  const sectionsDir = join(dir, 'sections');
  if (!existsSync(sectionsDir) || !statSync(sectionsDir).isDirectory()) return entryText;
  const markerMatch = entryText.match(/\n*## Sections\n\nThis entry was split by craft-design[\s\S]*$/);
  if (!markerMatch) return entryText;
  const tail = markerMatch[0];
  const links = [...tail.matchAll(/\]\((sections\/[^)]+)\)/g)].map(m => m[1]);
  if (!links.length) return entryText;
  const actualFiles = readdirSync(sectionsDir).filter(n => !n.startsWith('.')).sort();
  const linkedNames = links.map(l => basename(l)).sort();
  if (JSON.stringify(actualFiles) !== JSON.stringify(linkedNames)) return entryText;
  const parts = [];
  for (const rel of links) {
    const abs = join(dir, rel);
    if (!existsSync(abs)) return entryText;
    parts.push(readFileSync(abs, 'utf8').trimEnd());
  }
  const preamble = entryText.slice(0, markerMatch.index).trimEnd();
  const merged = `${preamble}\n\n${parts.join('\n\n')}\n`;
  if (Buffer.byteLength(merged) > thresholdBytes) return entryText;
  rmSync(sectionsDir, { recursive: true, force: true });
  return merged;
}

// ---------------------------------------------------------------- post-checks

export function assertRebranded(root) {
  const left = [];
  for (const path of walk(root)) {
    const rel = relative(root, path);
    const data = readFileSync(path);
    if (data.subarray(0, 8192).includes(0)) continue;
    const lines = data.toString('utf8').replace(/base64,[A-Za-z0-9+/=]{200,}/g, 'base64,').split('\n');
    lines.forEach((line, n) => { if (forbidden.test(line)) left.push(`${rel}:${n + 1}: ${line.trim().slice(0, 140)}`); });
    if (forbidden.test(rel)) left.push(`${rel}: file name`);
  }
  if (left.length) {
    throw new Error(`rebrand left ${left.length} upstream mention(s):\n${left.slice(0, 80).join('\n')}`);
  }
}

export function assertCleanLibrary(root) {
  const issues = [];
  const checks = config.postChecks ?? {};
  const maxBase64Bytes = checks.maxBase64Bytes ?? 30720;
  const globalPatterns = (checks.forbiddenPatterns ?? [
    '<\\/?artifact\\b',
    'the studio daemon|studio daemon',
    '\\/api\\/craft\\/',
    '(?<!__)CRAFT_[A-Z0-9_]+',
  ]).map(p => new RegExp(p, 'i'));
  const dsPatterns = (checks.forbiddenDesignSystemPatterns ?? [
    'preview\\/',
    'tailwind-v4\\.css',
    'components\\.html',
    'components\\.manifest\\.json',
    'design-tokens\\.json',
  ]).map(p => new RegExp(p, 'i'));
  const allowedDsFiles = new Set(config.designSystemFiles ?? ['DESIGN.md', 'tokens.css']);

  // 1. Preserved paths must exist.
  for (const preserved of config.preservedPaths ?? ['craft', 'directions.md']) {
    if (!existsSync(join(root, preserved))) {
      issues.push(`missing preserved path: ${preserved}`);
    }
  }

  // 2. Scan all files for phantom tokens, broken DS refs, and oversized base64.
  for (const path of walk(root)) {
    const rel = relative(root, path).replaceAll('\\', '/');
    const data = readFileSync(path);
    if (data.subarray(0, 8192).includes(0)) continue;
    const text = data.toString('utf8');

    for (const m of text.matchAll(/base64,([A-Za-z0-9+/=\s]{1000,})/g)) {
      const compact = m[1].replace(/\s+/g, '');
      const decodedBytes = Math.floor((compact.length * 3) / 4);
      if (compact.length > maxBase64Bytes || decodedBytes > maxBase64Bytes) {
        issues.push(`${rel}: embedded base64 payload exceeds ${maxBase64Bytes} bytes (${compact.length} chars / ~${decodedBytes} decoded bytes)`);
      }
    }

    const scrubbed = text.replace(/base64,[A-Za-z0-9+/=]{200,}/g, 'base64,');
    const lines = scrubbed.split('\n');
    const isDs = rel.startsWith('design-systems/');

    if (isDs && !rel.startsWith('design-systems/_schema/')) {
      const fileName = basename(rel);
      if (!allowedDsFiles.has(fileName)) {
        issues.push(`${rel}: disallowed design-system file (allowed: ${[...allowedDsFiles].join(', ')})`);
      }
      if (fileName === 'DESIGN.md' && text.includes('Token from style foundations')) {
        issues.push(`${rel}: templated design system stub must not be bundled`);
      }
    }

    lines.forEach((line, idx) => {
      for (const re of globalPatterns) {
        if (re.test(line)) issues.push(`${rel}:${idx + 1}: forbidden pattern ${re.source}: ${line.trim().slice(0, 120)}`);
      }
      if (isDs) {
        for (const re of dsPatterns) {
          if (re.test(line)) issues.push(`${rel}:${idx + 1}: broken design-system reference ${re.source}: ${line.trim().slice(0, 120)}`);
        }
      }
    });
  }

  // 3. Validate catalog.tsv against the directory tree.
  const catalogPath = join(root, 'catalog.tsv');
  if (!existsSync(catalogPath)) {
    issues.push('missing catalog.tsv');
  } else {
    const rows = readFileSync(catalogPath, 'utf8').trimEnd().split('\n').map(l => l.split('\t'));
    const expectedHeader = ['kind', 'id', 'mode', 'platform', 'scenario', 'design_system', 'craft', 'path', 'summary'];
    if (JSON.stringify(rows[0]) !== JSON.stringify(expectedHeader)) {
      issues.push(`catalog.tsv header mismatch: ${rows[0]?.join('\t')}`);
    }
    const craftSlugs = new Set(
      existsSync(join(root, 'craft'))
        ? readdirSync(join(root, 'craft')).filter(n => n.endsWith('.md') && n !== 'README.md').map(n => n.replace(/\.md$/, ''))
        : [],
    );
    for (const row of rows.slice(1)) {
      if (row.length !== 9) { issues.push(`catalog.tsv row ${row[1]} has ${row.length} columns (expected 9)`); continue; }
      const relTarget = row[7].replace(/^library\//, '');
      if (!existsSync(join(root, relTarget))) issues.push(`catalog.tsv missing path: ${row[7]}`);
      if (row[0] === 'skill') {
        for (const c of row[6].split(',').filter(Boolean)) {
          if (!craftSlugs.has(c)) issues.push(`catalog.tsv unknown craft slug ${c} in skill ${row[1]}`);
        }
      }
    }
    const catalogSkillRows = new Map(rows.slice(1).filter(r => r[0] === 'skill').map(r => [r[1], r]));
    for (const [skillId, rawExtras] of Object.entries(config.craftRequiresOverrides ?? {})) {
      const extras = list(rawExtras);
      for (const c of extras) {
        if (!craftSlugs.has(c)) issues.push(`sync.config.json craftRequiresOverrides.${skillId}: unknown craft slug ${c}`);
      }
      const entryPath = join(root, 'skills', skillId, 'ENTRY.md');
      if (!existsSync(entryPath)) {
        issues.push(`sync.config.json craftRequiresOverrides.${skillId}: missing skills/${skillId}/ENTRY.md`);
        continue;
      }
      const { meta } = splitFrontmatter(readFileSync(entryPath, 'utf8'));
      const metaBlock = meta.craft ?? meta.od ?? {};
      const entryReq = new Set(list(metaBlock.craft?.requires));
      for (const c of extras) {
        if (!entryReq.has(c)) issues.push(`skills/${skillId}/ENTRY.md missing required craft override: ${c}`);
      }
      const catRow = catalogSkillRows.get(skillId);
      const catReq = new Set((catRow?.[6] ?? '').split(',').filter(Boolean));
      for (const c of extras) {
        if (!catReq.has(c)) issues.push(`catalog.tsv skill ${skillId} missing required craft override: ${c}`);
      }
    }
    for (const [skillId, rawSections] of Object.entries(config.coreSections ?? {})) {
      const expected = [...new Set(list(rawSections).map(normalizeSectionPrefix).filter(Boolean))];
      const entryPath = join(root, 'skills', skillId, 'ENTRY.md');
      if (!existsSync(entryPath)) {
        issues.push(`sync.config.json coreSections.${skillId}: missing skills/${skillId}/ENTRY.md`);
        continue;
      }
      const { meta } = splitFrontmatter(readFileSync(entryPath, 'utf8'));
      const metaBlock = meta.craft ?? meta.od ?? {};
      const actual = new Set(list(metaBlock.core_sections).map(normalizeSectionPrefix).filter(Boolean));
      for (const prefix of expected) {
        if (!actual.has(prefix)) issues.push(`skills/${skillId}/ENTRY.md missing core_sections prefix: ${prefix}`);
      }
      const secDir = join(root, 'skills', skillId, 'sections');
      if (existsSync(secDir) && statSync(secDir).isDirectory()) {
        const secFiles = readdirSync(secDir).filter(n => n.endsWith('.md')).sort();
        for (const prefix of expected) {
          const hit = secFiles.some(n => n === prefix || n === `${prefix}.md` || n.startsWith(`${prefix}-`));
          if (!hit) issues.push(`skills/${skillId}/sections/ has no file matching core_sections prefix: ${prefix}`);
        }
      }
    }
    const skillsDir = join(root, 'skills');
    if (existsSync(skillsDir)) {
      for (const skillId of readdirSync(skillsDir).sort()) {
        const secDir = join(skillsDir, skillId, 'sections');
        const entryPath = join(skillsDir, skillId, 'ENTRY.md');
        if (!existsSync(secDir) || !statSync(secDir).isDirectory() || !existsSync(entryPath)) continue;
        const entryText = readFileSync(entryPath, 'utf8');
        const markerMatch = entryText.match(/\n*## Sections\n\nThis entry was split by craft-design[\s\S]*$/);
        if (!markerMatch) continue;
        const secFiles = readdirSync(secDir).filter(n => n.endsWith('.md'));
        const preambleBytes = Buffer.byteLength(entryText.slice(0, markerMatch.index).trimEnd());
        const secBytes = secFiles.reduce((sum, n) => sum + statSync(join(secDir, n)).size, 0);
        if (preambleBytes + secBytes <= config.splitThresholdBytes) {
          issues.push(`skills/${skillId} is split into sections/ (${preambleBytes + secBytes} B <= splitThresholdBytes ${config.splitThresholdBytes}); run --rebuild-catalog to merge`);
        }
      }
    }
  }

  if (issues.length) {
    throw new Error(`library hygiene check failed with ${issues.length} issue(s):\n${issues.slice(0, 80).join('\n')}`);
  }
}

// ---------------------------------------------------------------- catalog builders

function parseDirectionsFile(directionsPath) {
  const text = readFileSync(directionsPath, 'utf8');
  const rows = [];
  const sections = text.split(/^###\s+/m).slice(1);
  for (const section of sections) {
    const headerLine = section.split('\n')[0] ?? '';
    const m = headerLine.match(/^(.+?)\s+`\(id:\s*([^)]+)\)`/);
    if (!m) continue;
    const label = m[1].trim();
    const id = m[2].trim();
    const mood = (section.match(/^\*\*Mood:\*\*\s*(.+)$/m)?.[1] ?? '').trim();
    rows.push(['direction', id, 'direction', '', '', '', '', 'library/directions.md', clip(rebrandText(oneLine(`${label}. ${mood}`), 'catalog.tsv'), 400)]);
  }
  return rows;
}

function buildCraftCatalogRows(craftDir) {
  const rows = [];
  for (const name of readdirSync(craftDir).sort()) {
    if (!name.endsWith('.md') || name === 'README.md' || config.craftExclude.includes(name)) continue;
    const text = readFileSync(join(craftDir, name), 'utf8');
    const title = (text.match(/^#\s+(.+)$/m)?.[1] ?? name).trim();
    rows.push(['craft', name.replace(/\.md$/, ''), 'craft', '', '', '', '', `library/craft/${name}`, clip(rebrandText(oneLine(title), 'catalog.tsv'), 400)]);
  }
  return rows;
}

function buildFrameCatalogRows(framesDir) {
  const rows = [];
  if (!existsSync(framesDir)) return rows;
  for (const name of readdirSync(framesDir).filter(n => n.endsWith('.html')).sort()) {
    rows.push(['frame', name.replace(/\.html$/, ''), 'frame', '', '', '', '', `library/frames/${name}`,
      'Shared device frame; embeds ?screen=<relative path> inside the device chrome.']);
  }
  return rows;
}

function buildSystemCatalogRow(id, systemDir, upstreamManifest = {}) {
  const design = readFileSync(join(systemDir, 'DESIGN.md'), 'utf8');
  const rawHeading = (design.match(/^#\s+(.+)$/m)?.[1] ?? id).replace(/^Design System Inspired by\s+/i, '').trim();
  const name = upstreamManifest.name ?? rawHeading;
  const category = upstreamManifest.category ?? design.match(/^> Category:\s*(.+)$/m)?.[1] ?? '';
  const blurb = design.match(/^> (?!Category:)(.+)$/m)?.[1]
    ?? design.match(/^##\s+1\.\s+Visual Theme[^\n]*\n+(?:[^\n]*\n)?([^\n#>-][^\n]+)/m)?.[1]
    ?? upstreamManifest.description
    ?? '';
  const parts = existsSync(join(systemDir, 'tokens.css')) ? 'tokens' : 'prose';
  const suggested = list(upstreamManifest.craft?.suggested);
  const craftCol = suggested.length ? suggested.join(',') : 'color,accessibility-baseline';
  return [
    'system', id, 'design-system', '', oneLine(category), parts, craftCol,
    `library/design-systems/${id}/`,
    clip(rebrandText(oneLine(blurb ? `${name}. ${blurb}` : name), 'catalog.tsv'), 400),
  ];
}

function buildSkillCatalogRow(id, entryPath, craftDir, upstreamEntryRel = '') {
  const text = readFileSync(entryPath, 'utf8');
  const { meta } = splitFrontmatter(text);
  const metaBlock = meta.craft ?? meta.od ?? {};
  const description = oneLine(meta.en_description || meta.description);
  const triggers = list(meta.triggers);
  const overrides = list(config.craftRequiresOverrides?.[id]);
  const craftReq = [...new Set([...list(metaBlock.craft?.requires), ...overrides])]
    .filter(name => existsSync(join(craftDir, `${name}.md`)))
    .join(',');
  return [
    'skill', id,
    oneLine(metaBlock.mode) || (upstreamEntryRel.startsWith('design-templates/') ? 'template' : 'utility'),
    oneLine(metaBlock.platform || metaBlock.surface),
    oneLine(metaBlock.scenario),
    metaBlock.design_system?.requires === true ? 'ds' : '',
    craftReq,
    `library/skills/${id}/ENTRY.md`,
    clip(rebrandText([description, triggers.join('; ')].filter(Boolean).join(' Triggers: '), 'catalog.tsv'), 400),
  ];
}

const CATALOG_HEADER = ['kind', 'id', 'mode', 'platform', 'scenario', 'design_system', 'craft', 'path', 'summary'];

export function rebuildCatalog(root = libraryRoot, { overlaysDir = overlaysRoot, splitThresholdBytes = config.splitThresholdBytes } = {}) {
  const craftDir = join(root, 'craft');
  const skillsDir = join(root, 'skills');
  const dsDir = join(root, 'design-systems');
  const framesDir = join(root, 'frames');
  const directionsPath = join(root, 'directions.md');

  // Preserve curated system descriptions/metadata from existing catalog.tsv if present.
  const prevSystems = new Map();
  if (existsSync(join(root, 'catalog.tsv'))) {
    for (const line of readFileSync(join(root, 'catalog.tsv'), 'utf8').trim().split('\n').slice(1)) {
      const cols = line.split('\t');
      if (cols[0] === 'system' && cols.length === 9) prevSystems.set(cols[1], cols);
    }
  }

  const entryMap = new Map(config.entries.map(e => [basename(e), e]));
  const rows = [];

  for (const id of readdirSync(skillsDir).sort()) {
    const skillDir = join(skillsDir, id);
    const entryPath = join(skillDir, 'ENTRY.md');
    if (!existsSync(entryPath)) continue;
    const original = readFileSync(entryPath, 'utf8');
    let updated = unsplitEntry(skillDir, original, splitThresholdBytes);
    const overlay = overlaysDir ? join(overlaysDir, `${id}.md`) : null;
    if (overlay && existsSync(overlay)) {
      updated = applyEntryOverlay(updated, readFileSync(overlay, 'utf8'));
    }
    const overrides = config.craftRequiresOverrides?.[id];
    if (overrides?.length) {
      updated = applyCraftRequiresOverride(updated, overrides);
    }
    const coreSecs = config.coreSections?.[id];
    if (coreSecs?.length) {
      updated = applyCoreSectionsOverride(updated, coreSecs);
    }
    const fmOverride = config.frontmatterOverrides?.[id];
    if (fmOverride) {
      updated = applyFrontmatterOverrides(updated, fmOverride);
    }
    if (updated !== original) writeFileSync(entryPath, updated);
    rows.push(buildSkillCatalogRow(id, entryPath, craftDir, entryMap.get(id) ?? ''));
  }
  rows.push(...buildCraftCatalogRows(craftDir));
  for (const id of readdirSync(dsDir).filter(n => !n.startsWith('_')).sort()) {
    const dir = join(dsDir, id);
    if (!statSync(dir).isDirectory() || !existsSync(join(dir, 'DESIGN.md'))) continue;
    const prev = prevSystems.get(id);
    rows.push(prev ?? buildSystemCatalogRow(id, dir));
  }
  rows.push(...buildFrameCatalogRows(framesDir));
  rows.push(...parseDirectionsFile(directionsPath));

  writeFileSync(join(root, 'catalog.tsv'), [CATALOG_HEADER, ...rows].map(r => r.join('\t')).join('\n') + '\n');
  const counts = Object.fromEntries(['skill', 'craft', 'system', 'direction', 'frame'].map(k => [k, rows.filter(r => r[0] === k).length]));
  return counts;
}

// ---------------------------------------------------------------- sync helpers

const hasSips = (() => {
  try { execFileSync('sips', ['--help'], { stdio: 'ignore' }); return true; } catch { return false; }
})();

function downscaleImages(dir, warnings) {
  for (const path of walk(dir)) {
    if (!/\.(png|jpe?g)$/i.test(path) || statSync(path).size <= config.downscaleImagesOverBytes) continue;
    if (!hasSips) { warnings.push(`kept large image (no sips): ${basename(dir)}/${relative(dir, path)}`); continue; }
    execFileSync('sips', ['-Z', String(config.downscaleMaxPixels), path], { stdio: 'ignore' });
  }
}

function splitEntry(dir, text) {
  const { front, body } = splitFrontmatter(text);
  const lines = body.split('\n');
  const sections = [];
  let preamble = [];
  let current = null;
  let fence = null;
  for (const line of lines) {
    const f = line.match(/^\s*(```+|~~~+)/);
    if (f) fence = fence === null ? f[1][0] : (line.trim().startsWith(fence) ? null : fence);
    if (fence === null && !f && /^## \S/.test(line)) {
      current = { title: line.slice(3).trim(), lines: [line] };
      sections.push(current);
    } else if (current) current.lines.push(line);
    else preamble.push(line);
  }
  if (sections.length < 3) return text;
  mkdirSync(join(dir, 'sections'), { recursive: true });
  const toc = sections.map((section, n) => {
    const file = `sections/${String(n + 1).padStart(2, '0')}-${slug(section.title)}.md`;
    const content = section.lines.join('\n').trimEnd() + '\n';
    writeFileSync(join(dir, file), content);
    return `| [${section.title.replace(/\|/g, '\\|')}](${file}) | ${Math.ceil(content.length / 1024)} KB |`;
  });
  return front + preamble.join('\n').trimEnd() + `

## Sections

This entry was split by craft-design so that only the needed parts are read.
Read every section the task depends on before building; the list keeps the
original order, and the final checks are part of the contract.

| Section | Size |
|---|---|
${toc.join('\n')}
`;
}

// ---------------------------------------------------------------- full sync

export function syncFromUpstream(upstreamRoot) {
  const stage = mkdtempSync(join(tmpdir(), 'craft-design-library-'));
  const warnings = [];
  const catalog = [];
  const seen = new Set();

  try {
    // 1. Preserve local hand-curated craft/ and directions.md into stage so they
    //    are never lost or overwritten by upstream. Bootstrap from upstream only
    //    when absent locally.
    const localCraft = join(libraryRoot, 'craft');
    const stageCraft = join(stage, 'craft');
    if (existsSync(localCraft)) {
      cpSync(localCraft, stageCraft, { recursive: true });
    } else {
      warnings.push('local library/craft/ missing — bootstrapping from upstream');
      mkdirSync(stageCraft, { recursive: true });
      for (const name of readdirSync(join(upstreamRoot, 'craft'))) {
        if (!name.endsWith('.md') || config.craftExclude.includes(name)) continue;
        cpSync(join(upstreamRoot, 'craft', name), join(stageCraft, name));
      }
    }

    const localDirections = join(libraryRoot, 'directions.md');
    const stageDirections = join(stage, 'directions.md');
    if (existsSync(localDirections)) {
      cpSync(localDirections, stageDirections);
    } else {
      throw new Error('local library/directions.md is missing (directions.md is maintained locally and preserved across syncs)');
    }

    // 2. Sync curated skill entries and preserve local hand-curated skills.
    const skillRows = [];
    for (const entry of config.entries) {
      const source = join(upstreamRoot, entry);
      const id = basename(entry);
      if (seen.has(id)) throw new Error(`duplicate entry id: ${id}`);
      seen.add(id);
      if (!existsSync(join(source, 'SKILL.md'))) throw new Error(`missing entry: ${entry}`);
      const target = join(stage, 'skills', id);
      cpSync(source, target, { recursive: true, filter: path => !/(^|\/)(node_modules|\.DS_Store|__pycache__)(\/|$)/.test(path) });
      for (const path of walk(target)) if (basename(path) === 'SKILL.md') renameSync(path, join(dirname(path), 'ENTRY.md'));
      const entryPath = join(target, 'ENTRY.md');
      let text = readFileSync(entryPath, 'utf8');
      const overlay = join(overlaysRoot, `${id}.md`);
      if (existsSync(overlay)) {
        text = applyEntryOverlay(text, readFileSync(overlay, 'utf8'));
      }
      text = rebrandText(text, `skills/${id}/ENTRY.md`);
      text = applyCraftRequiresOverride(text, config.craftRequiresOverrides?.[id]);
      text = applyCoreSectionsOverride(text, config.coreSections?.[id]);
      text = applyFrontmatterOverrides(text, config.frontmatterOverrides?.[id]);
      if (Buffer.byteLength(text) > config.splitThresholdBytes) text = splitEntry(target, text);
      writeFileSync(entryPath, text);
      downscaleImages(target, warnings);
      skillRows.push(buildSkillCatalogRow(id, entryPath, stageCraft, entry));
    }

    const preservedSkillIds = new Set();
    for (const preserved of (config.preservedPaths ?? []).filter(p => p.startsWith('skills/'))) {
      const id = basename(preserved);
      const localSkill = join(libraryRoot, preserved);
      const localEntry = join(localSkill, 'ENTRY.md');
      if (!existsSync(localEntry)) throw new Error(`missing preserved skill entry: ${preserved}/ENTRY.md`);
      if (seen.has(id)) throw new Error(`preserved skill collides with upstream entry: ${id}`);
      seen.add(id);
      preservedSkillIds.add(id);
      const target = join(stage, preserved);
      cpSync(localSkill, target, { recursive: true, filter: path => !/(^|\/)(node_modules|\.DS_Store|__pycache__)(\/|$)/.test(path) });
      skillRows.push(buildSkillCatalogRow(id, join(target, 'ENTRY.md'), stageCraft, ''));
    }
    skillRows.sort((a, b) => a[1].localeCompare(b[1]));
    catalog.push(...skillRows);

    // 3. Index preserved craft rulebooks.
    catalog.push(...buildCraftCatalogRows(stageCraft));

    // 4. Sync curated studied design systems — DESIGN.md + tokens.css only.
    const allowedSystems = Array.isArray(config.designSystems) ? new Set(config.designSystems) : null;
    const allowedFiles = config.designSystemFiles ?? ['DESIGN.md', 'tokens.css'];
    for (const id of readdirSync(join(upstreamRoot, 'design-systems')).sort()) {
      if (id.startsWith('_')) continue;
      if (allowedSystems && !allowedSystems.has(id)) continue;
      const source = join(upstreamRoot, 'design-systems', id);
      if (!statSync(source).isDirectory() || !existsSync(join(source, 'DESIGN.md'))) continue;
      const designText = readFileSync(join(source, 'DESIGN.md'), 'utf8');
      if (designText.includes('Token from style foundations')) {
        warnings.push(`skipped templated design system: ${id}`);
        continue;
      }
      const target = join(stage, 'design-systems', id);
      mkdirSync(target, { recursive: true });
      for (const file of allowedFiles) {
        if (existsSync(join(source, file))) cpSync(join(source, file), join(target, file));
      }
      const upstreamManifestPath = join(source, 'manifest.json');
      const upstreamManifest = existsSync(upstreamManifestPath) ? JSON.parse(readFileSync(upstreamManifestPath, 'utf8')) : {};
      catalog.push(buildSystemCatalogRow(id, target, upstreamManifest));
    }
    if (existsSync(join(upstreamRoot, 'design-systems/_schema/defaults.css'))) {
      mkdirSync(join(stage, 'design-systems/_schema'), { recursive: true });
      cpSync(join(upstreamRoot, 'design-systems/_schema/defaults.css'), join(stage, 'design-systems/_schema/defaults.css'));
    }

    // 5. Shared device frames.
    if (existsSync(join(upstreamRoot, 'assets/frames'))) {
      cpSync(join(upstreamRoot, 'assets/frames'), join(stage, 'frames'), { recursive: true });
      catalog.push(...buildFrameCatalogRows(join(stage, 'frames')));
    }

    // 6. Index preserved directions.md.
    catalog.push(...parseDirectionsFile(stageDirections));

    writeFileSync(join(stage, 'catalog.tsv'), [CATALOG_HEADER, ...catalog].map(row => row.join('\t')).join('\n') + '\n');

    // Rebrand upstream-generated trees only (do NOT rewrite preserved local craft/, directions.md, or preserved skills).
    if (existsSync(join(stage, 'skills'))) {
      for (const id of readdirSync(join(stage, 'skills'))) {
        if (preservedSkillIds.has(id)) continue;
        rebrandTree(join(stage, 'skills', id), stage);
      }
    }
    for (const generatedSub of ['design-systems', 'frames']) {
      if (existsSync(join(stage, generatedSub))) rebrandTree(join(stage, generatedSub), stage);
    }

    // Mandatory post-sync verification gates.
    assertRebranded(stage);
    assertCleanLibrary(stage);

    // Replace ONLY generated subdirectories and catalog.tsv — never rmSync libraryRoot
    // so preserved local library/craft/ and library/directions.md stay untouched on disk.
    mkdirSync(libraryRoot, { recursive: true });
    for (const generatedSub of ['skills', 'design-systems', 'frames']) {
      const dst = join(libraryRoot, generatedSub);
      rmSync(dst, { recursive: true, force: true });
      if (existsSync(join(stage, generatedSub))) cpSync(join(stage, generatedSub), dst, { recursive: true });
    }
    cpSync(join(stage, 'catalog.tsv'), join(libraryRoot, 'catalog.tsv'));

    const commit = execFileSync('git', ['-C', upstreamRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const version = JSON.parse(readFileSync(join(upstreamRoot, 'package.json'), 'utf8')).version;
    const counts = Object.fromEntries(['skill', 'craft', 'system', 'direction', 'frame'].map(k => [k, catalog.filter(r => r[0] === k).length]));

    writeFileSync(join(pluginRoot, 'library-source.json'), JSON.stringify({
      repository: 'https://github.com/nexu-io/open-design',
      version, commit, license: 'Apache-2.0', counts,
    }, null, 2) + '\n');

    console.log(`craft-design library rebuilt from upstream ${version} (${commit.slice(0, 12)}):`, counts);
    for (const w of warnings) console.warn('warning:', w);
    return counts;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------- CLI entry

const realpathOrResolve = p => { try { return realpathSync(p); } catch { return resolve(p); } };
if (process.argv[1] && realpathOrResolve(resolve(process.argv[1])) === realpathOrResolve(fileURLToPath(import.meta.url))) {
  const arg = process.argv[2];
  try {
    if (arg === '--check') {
      const target = process.argv[3] ? resolve(process.argv[3]) : libraryRoot;
      assertRebranded(target);
      assertCleanLibrary(target);
      console.log(`sync-library: hygiene checks passed (${target})`);
    } else if (arg === '--rebuild-catalog') {
      const counts = rebuildCatalog(libraryRoot);
      assertRebranded(libraryRoot);
      assertCleanLibrary(libraryRoot);
      console.log('sync-library: catalog rebuilt and verified:', counts);
    } else {
      const upstreamRoot = resolve(arg ?? '');
      if (!arg || !existsSync(join(upstreamRoot, 'design-systems')) || !existsSync(join(upstreamRoot, 'craft'))) {
        console.error('usage: sync-library.mjs <upstream checkout> | --rebuild-catalog | --check [dir]');
        process.exit(2);
      }
      syncFromUpstream(upstreamRoot);
    }
  } catch (error) {
    console.error(`sync-library: ${error.message}`);
    process.exit(1);
  }
}
