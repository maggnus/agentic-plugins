#!/usr/bin/env node
// Check the craft-design package: manifests, JSON schemas, the single router skill,
// library integrity, token import/export roundtrips, parallel child suites and a
// shared-browser end-to-end smoke run of the bundled scripts.

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { exportTokens, importTokens, inspectHtml, runTokensCheck, themeRange } from '../skills/craft-design/scripts/tokens.mjs';
import { findBrowser, launchBrowser } from '../skills/craft-design/scripts/cdp.mjs';
import { parseShotArgs, runShot } from '../skills/craft-design/scripts/shot.mjs';
import { parseCraftRequires, parseCoreSections } from '../skills/craft-design/scripts/craft-guide.mjs';
import { applyCoreSectionsOverride, applyCraftRequiresOverride, applyEntryOverlay, applyFrontmatterOverrides, rebuildCatalog, rebrandTree, unsplitEntry } from './sync-library.mjs';

const plugin = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(plugin, '..');
const skill = join(plugin, 'skills/craft-design');
const library = join(skill, 'library');
const read = path => readFileSync(path, 'utf8');
const json = path => JSON.parse(read(path));

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out); else out.push(path);
  }
  return out;
}

// Read actual screenshot pixels: a successful capture can still omit images or
// crop the footer. Chrome writes 8-bit RGB/RGBA PNGs with standard row filters.
function screenshot(path) {
  const png = readFileSync(path);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  assert.equal(png[24], 8, '8-bit screenshot');
  assert.ok([2, 6].includes(png[25]), 'RGB or RGBA screenshot');
  const channels = png[25] === 6 ? 4 : 3, chunks = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset), type = png.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  const raw = inflateSync(Buffer.concat(chunks)), stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    assert.ok(filter <= 4, 'known PNG row filter');
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const left = x >= channels ? pixels[i - channels] : 0;
      const up = y ? pixels[i - stride] : 0;
      const corner = y && x >= channels ? pixels[i - stride - channels] : 0;
      const p = left + up - corner;
      const paeth = Math.abs(p - left) <= Math.abs(p - up) && Math.abs(p - left) <= Math.abs(p - corner)
        ? left : Math.abs(p - up) <= Math.abs(p - corner) ? up : corner;
      const prediction = [0, left, up, Math.floor((left + up) / 2), paeth][filter];
      pixels[i] = (raw[y * (stride + 1) + 1 + x] + prediction) & 255;
    }
  }
  return { width, height, pixel: (x, y) => [...pixels.subarray((y * width + x) * channels, (y * width + x) * channels + 3)] };
}

function runScriptAsync(scriptPath) {
  const started = Date.now();
  return new Promise(resolveRun => {
    const child = spawn(process.execPath, [scriptPath], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', err => resolveRun({ scriptPath, code: 1, signal: null, stdout, stderr: stderr + err.message, ms: Date.now() - started }));
    child.on('close', (code, signal) => resolveRun({ scriptPath, code: code ?? 1, signal, stdout, stderr, ms: Date.now() - started }));
  });
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

// Manifests share the repository version and differ only by the Codex suffix.
const claude = json(join(plugin, '.claude-plugin/plugin.json'));
const codex = json(join(plugin, '.codex-plugin/plugin.json'));
const reference = json(join(repo, 'open-design/.claude-plugin/plugin.json'));
assert.equal(claude.name, 'craft-design');
assert.equal(codex.name, 'craft-design');
assert.equal(claude.version, reference.version, 'Claude Code version follows the shared release');
assert.match(codex.version, new RegExp(`^${claude.version.replace(/\./g, '\\.')}\\+codex\\.\\d{14}$`));
assert.equal(codex.skills, './skills/');
assert.ok(codex.interface?.displayName && codex.interface?.defaultPrompt?.length);
const market = json(join(repo, '.claude-plugin/marketplace.json')).plugins.find(p => p.name === 'craft-design');
assert.equal(market?.source, './craft-design');

// Validate plugin.json, hooks.json, and hooks/hooks.json schemas.
const rootManifest = json(join(plugin, 'plugin.json'));
assert.equal(rootManifest.name, 'craft-design', 'plugin.json name');
assert.ok(typeof rootManifest.description === 'string' && rootManifest.description.trim().length > 20, 'plugin.json description');
assert.ok(typeof rootManifest.author?.name === 'string' && rootManifest.author.name.trim().length > 0, 'plugin.json author.name');
assert.match(String(rootManifest.repository ?? ''), /^https:\/\/github\.com\//, 'plugin.json repository URL');

const topHooks = json(join(plugin, 'hooks.json'));
assert.ok(Array.isArray(topHooks?.['craft-design-guard']?.PreToolUse) && topHooks['craft-design-guard'].PreToolUse.length > 0, 'hooks.json defines craft-design-guard.PreToolUse');
for (const entry of topHooks['craft-design-guard'].PreToolUse) {
  assert.ok(typeof entry.matcher === 'string' && entry.matcher.length > 0, 'hooks.json entry.matcher');
  assert.ok(Array.isArray(entry.hooks) && entry.hooks.length > 0, 'hooks.json entry.hooks');
  for (const h of entry.hooks) {
    assert.equal(h.type, 'command');
    assert.match(String(h.command ?? ''), /guard\.mjs/);
    assert.ok(Number.isInteger(h.timeout) && h.timeout > 0, 'hooks.json positive timeout');
  }
}

const claudeHooks = json(join(plugin, 'hooks/hooks.json'));
assert.ok(Array.isArray(claudeHooks?.hooks?.PreToolUse) && claudeHooks.hooks.PreToolUse.length > 0, 'hooks/hooks.json defines hooks.PreToolUse');
for (const entry of claudeHooks.hooks.PreToolUse) {
  assert.ok(Array.isArray(entry.hooks) && entry.hooks.length > 0, 'hooks/hooks.json entry.hooks');
  for (const h of entry.hooks) {
    assert.equal(h.type, 'command');
    assert.match(String(h.command ?? ''), /guard\.mjs/);
    assert.ok(Number.isInteger(h.timeout) && h.timeout > 0, 'hooks/hooks.json positive timeout');
  }
}

// Exactly one discoverable skill; library entries are ENTRY.md.
const skills = walk(plugin).filter(p => p.endsWith('/SKILL.md')).map(p => relative(plugin, p));
assert.deepEqual(skills, ['skills/craft-design/SKILL.md'], 'only the router is a skill');
const router = read(join(skill, 'SKILL.md'));
const front = router.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
assert.match(front, /^name: craft-design$/m);
const description = front.match(/^description: "(.*)"$/m)?.[1] ?? '';
assert.ok(description.length > 40 && description.length <= 500, 'router description stays short');
assert.ok(Buffer.byteLength(router, 'utf8') < 8000, 'router body stays small (bytes)');
for (const name of readdirSync(join(skill, 'references'))) {
  const bytes = statSync(join(skill, 'references', name)).size;
  assert.ok(bytes < 26000, `references/${name} stays within its source-file budget (${bytes} bytes); guide delivery is bounded separately`);
}
for (const ref of new Set(router.match(/<skill>\/[\w./-]+\.(?:md|mjs|tsv)/g))) {
  assert.ok(existsSync(join(skill, ref.slice('<skill>/'.length))), `router reference exists: ${ref}`);
}
assert.ok(existsSync(join(skill, 'agents/openai.yaml')));

// Catalog rows resolve and match the recorded curated counts.
const source = json(join(plugin, 'library-source.json'));
const rows = read(join(library, 'catalog.tsv')).trimEnd().split('\n').map(line => line.split('\t'));
assert.deepEqual(rows[0], ['kind', 'id', 'mode', 'platform', 'scenario', 'design_system', 'craft', 'path', 'summary']);
const counts = {};
const crafts = new Set(readdirSync(join(library, 'craft')).map(n => n.replace(/\.md$/, '')));
const catalogSystemIds = [];
const catalogDirectionIds = [];
const catalogSkillIds = [];
for (const row of rows.slice(1)) {
  assert.equal(row.length, 9, `catalog row has 9 columns: ${row[1]}`);
  counts[row[0]] = (counts[row[0]] ?? 0) + 1;
  assert.ok(existsSync(join(skill, row[7])), `catalog path exists: ${row[7]}`);
  if (row[0] === 'skill') {
    catalogSkillIds.push(row[1]);
    for (const c of row[6].split(',').filter(Boolean)) assert.ok(crafts.has(c), `craft rule exists: ${c} (${row[1]})`);
  }
  if (row[0] === 'system') catalogSystemIds.push(row[1]);
  if (row[0] === 'direction') catalogDirectionIds.push(row[1]);
}
assert.deepEqual(counts, source.counts);
assert.ok(counts.skill >= 30 && counts.system >= 30, 'curated library meets minimum counts (>=30 skills, >=30 systems)');
assert.ok(crafts.has('composition'), 'composition.md is present in library/craft/');
assert.ok(catalogSkillIds.includes('design-system'), 'design-system skill is indexed in catalog.tsv');
assert.ok(catalogSkillIds.includes('editorial-landing'), 'editorial-landing skill is indexed in catalog.tsv');
assert.ok(existsSync(join(library, 'skills/editorial-landing/ENTRY.md')), 'editorial-landing includes ENTRY.md');
for (const dsRef of ['ENTRY.md', 'references/checklist.md', 'references/token-architecture.md']) {
  assert.ok(existsSync(join(library, 'skills/design-system', dsRef)), `design-system includes ${dsRef}`);
}
const directionsDocIds = [...read(join(library, 'directions.md')).matchAll(/^### .+?`\(id:\s*([^)]+)\)`/gm)].map(m => m[1].trim());
assert.deepEqual(
  [...catalogDirectionIds].sort(),
  [...directionsDocIds].sort(),
  'catalog.tsv indexes every visual direction declared in directions.md'
);
for (const baseDir of ['atmospheric-spatial', 'brutalist-experimental', 'chromatic-swiss', 'dark-precision', 'editorial-cinema', 'editorial-monocle', 'human-approachable', 'modern-minimal', 'nocturnal-tactile', 'tactile-architectural', 'tech-utility']) {
  assert.ok(catalogDirectionIds.includes(baseDir), `catalog.tsv includes baseline direction ${baseDir}`);
}

// Split entries link to existing sections; overlays are applied.
for (const entry of readdirSync(join(library, 'skills'))) {
  const text = read(join(library, 'skills', entry, 'ENTRY.md'));
  for (const [, link] of text.matchAll(/\]\((sections\/[^)]+)\)/g)) {
    assert.ok(existsSync(join(library, 'skills', entry, link)), `section exists: ${entry}/${link}`);
  }
}
const config = json(join(plugin, 'sync.config.json'));
for (const preserved of ['craft', 'directions.md', 'skills/design-system', 'skills/editorial-landing']) {
  assert.ok(config.preservedPaths.includes(preserved), `sync.config.json preserves ${preserved}`);
}
for (const name of readdirSync(join(plugin, 'overlays'))) {
  const id = name.replace(/\.md$/, '');
  assert.ok(config.entries.some(e => e.endsWith(`/${id}`)), `overlay targets a synced entry: ${id}`);
  const overlay = read(join(plugin, 'overlays', name)).trim().split('\n')[0];
  assert.ok(read(join(library, 'skills', id, 'ENTRY.md')).includes(overlay), `overlay applied: ${id}`);
}
for (const system of catalogSystemIds) {
  const sysDir = join(library, 'design-systems', system);
  assert.ok(existsSync(join(sysDir, 'DESIGN.md')), `DESIGN.md exists: ${system}`);
  assert.ok(existsSync(join(sysDir, 'tokens.css')), `tokens.css exists: ${system}`);
  assert.ok(!existsSync(join(sysDir, 'preview')), `no preview bundle: ${system}`);
  for (const forbidden of ['tailwind-v4.css', 'USAGE.md', 'design-tokens.json']) {
    assert.ok(!existsSync(join(sysDir, forbidden)), `no ${forbidden} in curated system: ${system}`);
  }
}
const atelierTokens = read(join(library, 'design-systems/atelier-zero/tokens.css'));
assert.ok(atelierTokens.includes('#efe7d2') && atelierTokens.includes('#ed6f5c'), 'atelier-zero tokens.css matches its DESIGN.md');
const size = walk(library).reduce((sum, p) => sum + statSync(p).size, 0);
assert.ok(size < 5 * 1024 * 1024, `curated library stays under 5 MB (${(size / 1048576).toFixed(2)} MB)`);
assert.ok(statSync(join(skill, 'references/charter-craft.md')).size < 24500, 'charter-craft.md stays under 24.5 KB');
for (const overlayId of ['dashboard', 'mobile-app', 'taste-skill', 'saas-landing', 'web-prototype', 'soft-skill', 'minimalist-skill']) {
  const overlayBody = read(join(plugin, 'overlays', overlayId + '.md')).trim();
  const entryBody = read(join(library, 'skills', overlayId, 'ENTRY.md'));
  assert.ok(overlayBody.length > 50 && entryBody.includes(overlayBody), `${overlayId}/ENTRY.md includes its adaptation overlay`);
}
assert.equal(config.splitThresholdBytes, 32000, 'sync.config.json splitThresholdBytes raised to 32000');
assert.deepEqual(config.coreSections?.['taste-skill'], ['01', '02'], 'sync.config.json declares taste-skill coreSections');
assert.ok(config.frontmatterOverrides?.['taste-skill']?.triggers?.includes('react tailwind landing'), 'C1: sync.config.json persists taste-skill frontmatterOverrides');
{
  const upstreamTaste = '---\nname: design-taste-frontend\ndescription: |\n  Generic upstream landing description.\ntriggers:\n  - "generic"\ncraft:\n  mode: prototype\n---\n# Body\n';
  const once = applyFrontmatterOverrides(upstreamTaste, config.frontmatterOverrides['taste-skill']);
  const twice = applyFrontmatterOverrides(once, config.frontmatterOverrides['taste-skill']);
  assert.equal(once, twice, 'C1: applyFrontmatterOverrides is idempotent');
  assert.ok(once.includes('editorial-landing') && once.includes('"react tailwind landing"'), 'C1: applyFrontmatterOverrides replaces upstream description & triggers');
}
assert.equal(existsSync(join(library, 'skills/emil-design-eng/sections')), false, 'emil-design-eng merged back into whole ENTRY.md without sections/');
const emilMerged = read(join(library, 'skills/emil-design-eng/ENTRY.md'));
assert.ok(Buffer.byteLength(emilMerged) > 25000 && emilMerged.includes('# Design Engineering') && emilMerged.includes('## Review Checklist'), 'emil-design-eng ENTRY.md contains full merged content');
assert.deepEqual(parseCoreSections(read(join(library, 'skills/taste-skill/ENTRY.md'))), ['01', '02'], 'taste-skill ENTRY.md carries craft.core_sections in frontmatter');

// Documentation & workflow surface checks.
assert.ok(read(join(library, 'craft/color.md')).includes('Material Finish beside Photography'), 'color.md documents Material Finish beside Photography');
assert.ok(read(join(library, 'craft/composition.md')).includes('2×2') && read(join(library, 'craft/composition.md')).includes('overview-390.png'), 'composition.md documents mobile 2×2 grids and overview-390.png');
assert.ok(read(join(library, 'craft/anti-ai-slop.md')).includes('Elena Rostova'), 'anti-ai-slop.md flags recycled AI placeholder names');
const visualConceptsDoc = read(join(skill, 'references/visual-concepts.md'));
assert.ok(visualConceptsDoc.includes('image-generator'), 'visual-concepts.md notes sandboxed image-generator hosts');
assert.ok(visualConceptsDoc.includes('images.mjs import'), 'visual-concepts.md documents images.mjs import');
const inspectionDoc = read(join(skill, 'references/inspection.md'));
for (const token of ['overview-390.png', '--only tokens', '--keep-history', 'viewportRatio', 'flaggedStrips', 'non-local-image']) {
  assert.ok(inspectionDoc.includes(token), `references/inspection.md documents ${token}`);
}
for (const token of ['.craft-guide-packet.md', 'overview-390.png', '--only tokens', '--keep-history', 'images.mjs import']) {
  assert.ok(router.includes(token), `SKILL.md mentions ${token}`);
}

// Run sync-library.mjs --check (rebrand & hygiene verification).
execFileSync(process.execPath, [join(plugin, 'scripts/sync-library.mjs'), '--check'], { stdio: 'inherit' });

// Regression (C1): rebrandTree(dir, root) matches stage-relative dropFiles patterns under skills/<id>/.
{
  const stage = mkdtempSync(join(tmpdir(), 'craft-rebrand-test-'));
  try {
    mkdirSync(join(stage, 'skills/mobile-app/assets'), { recursive: true });
    mkdirSync(join(stage, 'skills/clinical-case-report/examples'), { recursive: true });
    mkdirSync(join(stage, 'skills/demo'), { recursive: true });
    mkdirSync(join(stage, 'skills/design-system'), { recursive: true });
    writeFileSync(join(stage, 'skills/mobile-app/assets/template.html'), '<p>drop</p>');
    writeFileSync(join(stage, 'skills/clinical-case-report/examples/example-stemi.html'), '<p>drop</p>');
    writeFileSync(join(stage, 'skills/demo/open-design.json'), '{}');
    writeFileSync(join(stage, 'skills/demo/od-sample.md'), 'Built with OpenDesign.\n');
    writeFileSync(join(stage, 'skills/design-system/keep.md'), 'preserved\n');

    for (const id of ['mobile-app', 'clinical-case-report', 'demo']) {
      rebrandTree(join(stage, 'skills', id), stage);
    }

    assert.equal(existsSync(join(stage, 'skills/mobile-app/assets/template.html')), false, 'rebrandTree drops skills/mobile-app/assets/template.html');
    assert.equal(existsSync(join(stage, 'skills/clinical-case-report/examples/example-stemi.html')), false, 'rebrandTree drops skills/clinical-case-report/examples/example-stemi.html');
    assert.equal(existsSync(join(stage, 'skills/demo/open-design.json')), false, 'rebrandTree drops skills/<id>/open-design.json');
    assert.equal(existsSync(join(stage, 'skills/demo/od-sample.md')), false, 'rebrandTree renames od-* files using stage-relative paths');
    assert.equal(read(join(stage, 'skills/demo/craft-sample.md')), 'Built with craft-design.\n', 'rebrandTree rebrands markdown text and renames path');
    assert.equal(read(join(stage, 'skills/design-system/keep.md')), 'preserved\n', 'preserved skill stays untouched when skipped');
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

// Regression (B1): craftRequiresOverrides injects required craft rules into upstream entries and catalog.tsv idempotently.
{
  assert.ok(
    Array.isArray(config.craftRequiresOverrides?.['web-prototype']) &&
    config.craftRequiresOverrides['web-prototype'].includes('animation-discipline'),
    'sync.config.json declares craftRequiresOverrides for web-prototype'
  );
  const upstreamWebProto = [
    '---',
    'name: web-prototype',
    'description: |',
    '  General-purpose desktop web prototype in a single self-contained HTML file.',
    'triggers:',
    '  - "prototype"',
    'craft:',
    '  mode: prototype',
    '  platform: desktop',
    '  scenario: design',
    '  preview:',
    '    type: html',
    '    entry: index.html',
    '  design_system:',
    '    requires: true',
    '    sections: [color, typography, layout, components]',
    '---',
    '',
    '# Web Prototype Skill',
    '',
  ].join('\n');

  const applied = applyCraftRequiresOverride(upstreamWebProto, ['animation-discipline']);
  assert.deepEqual(parseCraftRequires(applied), ['animation-discipline'], 'applyCraftRequiresOverride injects animation-discipline into web-prototype frontmatter');
  assert.match(applied, /  craft:\n    requires: \[animation-discipline\]\n---/, 'applyCraftRequiresOverride preserves YAML structure');
  assert.equal(applyCraftRequiresOverride(applied, ['animation-discipline']), applied, 'applyCraftRequiresOverride is idempotent on repeat calls');

  const rawOdWebProto = upstreamWebProto.replace('\ncraft:\n', '\nod:\n');
  const appliedOd = applyCraftRequiresOverride(rawOdWebProto, ['animation-discipline']);
  assert.match(appliedOd, /\nod:\n[\s\S]*  craft:\n    requires: \[animation-discipline\]\n---/, 'applyCraftRequiresOverride supports raw upstream od: block');
  assert.equal(applyCraftRequiresOverride(appliedOd, ['animation-discipline']), appliedOd, 'applyCraftRequiresOverride is idempotent on od: block');

  const inlineEntry = '---\nname: demo\ncraft:\n  craft:\n    requires: [typography, color]\n---\nBody\n';
  const inlineUpdated = applyCraftRequiresOverride(inlineEntry, ['color', 'animation-discipline']);
  assert.deepEqual(parseCraftRequires(inlineUpdated), ['typography', 'color', 'animation-discipline'], 'inline requires merges without duplicating existing items');
  assert.equal(applyCraftRequiresOverride(inlineUpdated, ['animation-discipline']), inlineUpdated, 'inline requires override is idempotent');

  const blockEntry = '---\nname: demo\ncraft:\n  craft:\n    requires:\n      - typography\n      - color\n---\nBody\n';
  const blockUpdated = applyCraftRequiresOverride(blockEntry, ['color', 'animation-discipline']);
  assert.deepEqual(parseCraftRequires(blockUpdated), ['typography', 'color', 'animation-discipline'], 'block list requires merges without duplicating existing items');
  assert.equal(applyCraftRequiresOverride(blockUpdated, ['animation-discipline']), blockUpdated, 'block list requires override is idempotent');

  const libStage = mkdtempSync(join(tmpdir(), 'craft-override-catalog-'));
  try {
    mkdirSync(join(libStage, 'skills/web-prototype'), { recursive: true });
    mkdirSync(join(libStage, 'craft'), { recursive: true });
    mkdirSync(join(libStage, 'design-systems'), { recursive: true });
    mkdirSync(join(libStage, 'frames'), { recursive: true });
    writeFileSync(join(libStage, 'skills/web-prototype/ENTRY.md'), upstreamWebProto);
    writeFileSync(join(libStage, 'craft/animation-discipline.md'), '# Animation discipline craft rules\n');
    writeFileSync(join(libStage, 'directions.md'), '# Directions\n');

    rebuildCatalog(libStage);
    const entryAfter1 = read(join(libStage, 'skills/web-prototype/ENTRY.md'));
    const catalogAfter1 = read(join(libStage, 'catalog.tsv'));
    assert.deepEqual(parseCraftRequires(entryAfter1), ['animation-discipline'], 'rebuildCatalog injects craftRequiresOverrides into ENTRY.md');
    const webProtoRow = catalogAfter1.trimEnd().split('\n').slice(1).map(l => l.split('\t')).find(r => r[0] === 'skill' && r[1] === 'web-prototype');
    assert.equal(webProtoRow?.[6], 'animation-discipline', 'rebuildCatalog writes craftRequiresOverrides into catalog.tsv craft column');

    rebuildCatalog(libStage);
    assert.equal(read(join(libStage, 'skills/web-prototype/ENTRY.md')), entryAfter1, 'rebuildCatalog is idempotent on ENTRY.md');
    assert.equal(read(join(libStage, 'catalog.tsv')), catalogAfter1, 'rebuildCatalog is idempotent on catalog.tsv');

    // Overlay, coreSections, and unsplitEntry idempotence regressions.
    const overlaySample = '> **craft-design adaptation — Demo.**\n> - Rule one.\n';
    const rawEntry = '---\nname: sample\ncraft:\n  mode: prototype\n---\n\n# Sample\n\nBody.\n';
    const withOverlay = applyEntryOverlay(rawEntry, overlaySample);
    assert.ok(withOverlay.includes(overlaySample.trim()), 'applyEntryOverlay injects multi-line adaptation blockquote');
    assert.equal(applyEntryOverlay(withOverlay, overlaySample), withOverlay, 'applyEntryOverlay is idempotent');
    const updatedOverlay = '> **craft-design adaptation — Demo v2.**\n> - Rule two.\n';
    const replacedOverlay = applyEntryOverlay(withOverlay, updatedOverlay);
    assert.ok(replacedOverlay.includes('Demo v2') && !replacedOverlay.includes('Rule one'), 'applyEntryOverlay replaces older adaptation blockquote cleanly');

    const withCore = applyCoreSectionsOverride(rawEntry, ['01', '02', '05', '10']);
    assert.deepEqual(parseCoreSections(withCore), ['01', '02', '05', '10'], 'applyCoreSectionsOverride injects craft.core_sections');
    assert.equal(applyCoreSectionsOverride(withCore, ['01', '02', '05', '10']), withCore, 'applyCoreSectionsOverride is idempotent');

    const unsplitDir = join(libStage, 'skills/mini-unsplit');
    mkdirSync(join(unsplitDir, 'sections'), { recursive: true });
    writeFileSync(join(unsplitDir, 'sections/01-a.md'), '## A\nAlpha.\n');
    writeFileSync(join(unsplitDir, 'sections/02-b.md'), '## B\nBeta.\n');
    const splitIndex = '---\nname: mini-unsplit\n---\n\n# Mini\n\n## Sections\n\nThis entry was split by craft-design so that only the needed parts are read.\n\n| Section | Size |\n|---|---|\n| [A](sections/01-a.md) | 1 KB |\n| [B](sections/02-b.md) | 1 KB |\n';
    const unsplitOut = unsplitEntry(unsplitDir, splitIndex, 32000);
    assert.equal(existsSync(join(unsplitDir, 'sections')), false, 'unsplitEntry deletes sections/ when merged size <= threshold');
    assert.ok(unsplitOut.includes('## A\nAlpha.') && unsplitOut.includes('## B\nBeta.') && !unsplitOut.includes('This entry was split by craft-design'), 'unsplitEntry restores complete ENTRY.md');
  } finally {
    rmSync(libStage, { recursive: true, force: true });
  }
}

// Ratchet: the skill directory speaks only in craft-design's own terms.
const upstreamNames = [
  /open ?design|opendesign|open-design|nexu|claude design|data-od-|\$OD_/i,
  /\bOD\b|(?<![A-Za-z0-9])OD_/,
  /(?<![\w.-])od(?=[-:])/i,
  /(?<![\w.-])od(?= (?:brand|media|tools|plugin|project|daemon|research|browser)\b)/,
];
const leaks = [];
for (const path of walk(skill)) {
  const data = readFileSync(path);
  if (data.subarray(0, 8192).includes(0)) continue;
  data.toString('utf8').replace(/base64,[A-Za-z0-9+/=]{200,}/g, 'base64,').split('\n').forEach((line, n) => {
    if (upstreamNames.some(pattern => pattern.test(line))) leaks.push(`${relative(plugin, path)}:${n + 1}: ${line.trim().slice(0, 120)}`);
  });
}
assert.equal(leaks.length, 0, `upstream names inside the skill directory:\n${leaks.slice(0, 40).join('\n')}`);

// Syntax-check all bundled scripts.
const scripts = join(skill, 'scripts');
for (const name of readdirSync(scripts)) execFileSync(process.execPath, ['--check', join(scripts, name)]);
execFileSync(process.execPath, ['--check', join(plugin, 'scripts/sync-library.mjs')]);

// Run the 6 independent child test suites in parallel (bounded concurrency = 4; longest first).
const childSuites = [
  'check-review-fixes.mjs',
  'check-p1-export-preview.mjs',
  'check-contract.mjs',
  'check-inspection.mjs',
  'check-guide.mjs',
  'check-scenario.mjs',
  'check-guard.mjs',
].map(name => join(plugin, 'scripts', name));

const suiteResults = await runPool(childSuites, 4, runScriptAsync);
const failedSuites = [];
for (const res of suiteResults) {
  const label = relative(plugin, res.scriptPath);
  if (res.stdout.trim()) process.stdout.write(res.stdout.endsWith('\n') ? res.stdout : res.stdout + '\n');
  if (res.code !== 0 || res.signal) {
    if (res.stderr.trim()) process.stderr.write(res.stderr.endsWith('\n') ? res.stderr : res.stderr + '\n');
    failedSuites.push(`${label} (exit ${res.code}${res.signal ? ', signal ' + res.signal : ''}, ${res.ms}ms)`);
  }
}
if (failedSuites.length) {
  throw new Error(`Child test suite(s) failed:\n  ${failedSuites.join('\n  ')}`);
}

const work = mkdtempSync(join(tmpdir(), 'craft-design-check-'));
const root = join(work, 'design');
mkdirSync(join(root, 'demo'), { recursive: true });
writeFileSync(join(root, 'demo/index.html'), '<!doctype html><h1 data-craft-id="title">Demo</h1>');

// Theme fixtures live with the screenshot demos and require no installed plugin.
const tokenScript = join(scripts, 'tokens.mjs');
const goodTokens = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>/* tokens:start */
:root {
  --bg: #fcfaf7; --fg: #14232e; --accent: #b12642;
  --font-display: Georgia, serif;
  --text-4xl: clamp(36px, 4vw, 64px); --space-4: 19px; --radius-card: 13px;
}
@media (max-width: 600px) { :root { --text-4xl: 36px; --space-4: 17px; } }
.on-dark { --bg: #19394a; --fg: #fdf0df; }
/* tokens:end */
@font-face { font-family: "Fixture face"; src: local("Georgia"); }
@keyframes example { from { color: red; } to { color: blue; } }
body { margin: 0; color: var(--fg); background: var(--bg); font-family: var(--font-display); }
h1 { font-size: var(--text-4xl); margin: 0; }
.card { padding: var(--space-4); border-radius: var(--radius-card); }
.on-dark { color: var(--fg); background: var(--bg); }
.accent { color: var(--accent); }
/* Strings, selectors and ignored rules must not become declarations. */
.card[data-note="a;b:c"]::before { content: "red; { font-size: 99px; var(--not-a-token) /* text */ }"; }
</style>
<body><h1 id="title">Theme test</h1><p class="accent">Accent</p>
<section class="card on-dark">Local theme</section>
<div style="color:var(--accent);width:100%;display:grid;grid-template-columns:1fr 2fr">Inline</div></body>`;
const badTokens = goodTokens.replace('--bg: #fcfaf7;', '--unused: 22px; --bg: #fcfaf7;').replace('</style>', `
.bad { color: #abcdef; background: var(--missing); }
@media (max-width: 600px) { h1 { font-size: 36px; } }
</style>`).replace('</body>', '<p class="bad" style="font-size:15px">Bad</p></body>');
const goodFile = join(root, 'demo/tokens-good.html'), badFile = join(root, 'demo/tokens-bad.html');
writeFileSync(goodFile, goodTokens);
writeFileSync(badFile, badTokens);
assert.deepEqual(inspectHtml(goodTokens).warnings, [], 'good theme passes static checks, including local themes and ignored rules');
const badWarnings = inspectHtml(badTokens).warnings;
assert.ok(badWarnings.some(w => w.code === 'literal' && /color/.test(w.message) && w.selector === '.bad' && w.line > 1));
assert.ok(badWarnings.some(w => w.code === 'literal' && /font-size/.test(w.message) && /@media.*h1/.test(w.selector)), 'responsive literals retain their location');
assert.ok(badWarnings.some(w => w.code === 'literal' && /\[style\]/.test(w.selector)), 'inline styles are checked');
assert.ok(badWarnings.some(w => w.code === 'undefined-token' && /--missing/.test(w.message)));
assert.ok(badWarnings.some(w => w.code === 'unused-token' && /--unused/.test(w.message)));
assert.ok(inspectHtml('<style>h1{color:red}</style>').warnings.some(w => w.code === 'theme-markers'));
assert.ok(inspectHtml('<style>/* tokens:start */ /* tokens:end */</style>').warnings.some(w => w.code === 'theme-registry'), 'empty markers do not constitute a theme');
const svgWarnings = inspectHtml(goodTokens.replace('</body>', '<svg><path fill="#123456"/><path stroke="red"/></svg></body>')).warnings;
assert.equal(svgWarnings.length, 1);
assert.match(svgWarnings[0].message, /^2 literal color occurrence/);
assert.equal(svgWarnings[0].code, 'svg-colors');
assert.ok(inspectHtml(goodTokens.replace('color: var(--accent);', '--local-color: red; color: var(--local-color);')).warnings.some(w => w.code === 'literal' && /--local-color/.test(w.message)), 'literal local aliases cannot hide decorative values');
assert.deepEqual(inspectHtml(goodTokens.replace('color: var(--accent);', 'color: oklch(from var(--accent) l c h / .8);')).warnings, [], 'derived colors remain valid');
assert.deepEqual(inspectHtml(goodTokens.replace('--accent: #b12642;', '--accent: #b12642; --animation-color: red;').replace('from { color: red;', 'from { color: var(--animation-color);')).warnings, [], 'references in ignored keyframes still count as use');
assert.throws(() => themeRange(goodTokens.replace('/* tokens:end */', '/* tokens:start */')), /exactly one ordered/);
assert.throws(() => themeRange('<style>p{content:"/* tokens:start */ :root{} /* tokens:end */"}</style>'), /exactly one ordered/, 'quoted marker text cannot be used for extract or sync');
assert.deepEqual(inspectHtml(goodTokens.replace('--accent: #b12642;', '--accent: #b12642; --illustration: #123456;').replace('</body>', '<svg><path fill="var(--illustration)"/></svg></body>')).warnings, [], 'SVG presentation attributes can reference tokens');
const scripted = goodTokens.replace('--accent: #b12642;', '--accent: #b12642; --flora-rose: #c34; --flora-sky: #8ac; --chart: #123;')
  .replace('</body>', '<script>const v = c => `var(--flora-${c})`; el.style.setProperty("--chart", "1");</script></body>');
assert.deepEqual(inspectHtml(scripted).warnings, [], 'tokens referenced from scripts, including built names, count as used');

const runTokensCli = (args, options = {}) => spawnSync(process.execPath, [tokenScript, ...args], { encoding: 'utf8', timeout: 60000, ...options });
const noBrowser = { env: { ...process.env, CHROME_PATH: join(work, 'no-browser') } };
const staticGood = runTokensCli(['check', goodFile, '--strict'], noBrowser);
assert.equal(staticGood.status, 3, staticGood.stderr);
assert.match(staticGood.stdout, /browser unavailable: static checks only/);
const staticBad = runTokensCli(['check', badFile, '--strict'], noBrowser);
assert.equal(staticBad.status, 1, 'strict static warnings take precedence over no browser');
assert.match(staticBad.stdout, /undefined-token/);
assert.equal(read(goodFile), goodTokens, 'check does not change HTML');

const sharedTokens = join(root, 'demo/tokens.css');
let operation = runTokensCli(['extract', goodFile, '--out', sharedTokens]);
assert.equal(operation.status, 0, operation.stderr);
const range = themeRange(goodTokens), originalTheme = goodTokens.slice(range.start, range.end);
assert.equal(read(sharedTokens), originalTheme, 'extract preserves theme contents exactly');
const copyFile = join(root, 'demo/tokens-copy.html');
writeFileSync(copyFile, goodTokens);
operation = runTokensCli(['sync', sharedTokens, copyFile]);
assert.equal(operation.status, 0, operation.stderr);
assert.equal(read(copyFile), goodTokens, 'unchanged round trip is byte-identical');
const updatedTheme = originalTheme.replace('#b12642', '#bc2345');
writeFileSync(sharedTokens, updatedTheme);
operation = runTokensCli(['sync', sharedTokens, copyFile, join(root, 'demo/index.html')]);
assert.equal(operation.status, 2, 'missing markers are reported without changing that file');
assert.match(operation.stdout, /updated:/);
assert.match(operation.stderr, /not changed:.*index.html/);
assert.equal(read(join(root, 'demo/index.html')), '<!doctype html><h1 data-craft-id="title">Demo</h1>');
assert.equal(read(copyFile), goodTokens.slice(0, range.start) + updatedTheme + goodTokens.slice(range.end), 'sync preserves all content outside the theme');
operation = runTokensCli(['extract', copyFile, '--out', sharedTokens]);
assert.equal(operation.status, 0, operation.stderr);
assert.equal(read(sharedTokens), updatedTheme, 'updated theme also survives extract');

// import: DTCG, Style Dictionary and plain JSON merge into one theme with a dark scope.
const dtcg = { color: { $type: 'color', ink: { 0: { $value: '#ffffff' }, 950: { $value: '#0b0b0c', $description: 'Darkest ink.' } },
  accent: { $root: { $value: { colorSpace: 'oklch', components: [0.62, 0.17, 262] } }, hover: { $value: { colorSpace: 'srgb', components: [0.2, 0.4, 0.8], alpha: 0.8, hex: '#3366cc' } } },
  page: { $value: { light: '{color.ink.0}', dark: '{color.ink.950}' } }, veil: { $value: { colorSpace: 'hsl', components: [210, 50, 40], alpha: 0.5 } } },
  font: { sans: { $type: 'fontFamily', $value: ['Inter Tight', 'system-ui', 'sans-serif'] }, weight: { $type: 'fontWeight', strong: { $value: 'semi-bold' } } },
  size: { $type: 'dimension', base: { $value: { value: 16, unit: 'px' } }, lg: { $value: '{size.base} * 1.5' } },
  ease: { out: { $type: 'cubicBezier', $value: [0.2, 0, 0, 1] } }, time: { fast: { $type: 'duration', $value: { value: 150, unit: 'ms' } } },
  shadow: { card: { $type: 'shadow', $value: [{ offsetX: '0px', offsetY: '2px', blur: '6px', color: '{color.ink.950}' }, { offsetX: '0px', offsetY: '0px', blur: '0px', spread: '1px', color: '#00000022', inset: true }] } },
  stroke: { $type: 'border', $value: { width: { value: 1, unit: 'px' }, style: 'solid', color: '{color.ink.950}' } },
  move: { $type: 'transition', $value: { duration: '{time.fast}', timingFunction: '{ease.out}', delay: '0ms' } },
  text: { body: { $type: 'typography', $value: { fontFamily: '{font.sans}', fontSize: '{size.base}', fontWeight: 400, lineHeight: 1.5, letterSpacing: { value: 0.1, unit: 'px' } } } },
  wash: { $type: 'gradient', $value: [{ color: '{color.ink.0}', position: 0 }, { color: '#000', position: 1 }] },
  named: { $value: '4px', $extensions: { 'craft-design': { name: '--gap-named' } } }, $extensions: { ignored: true } };
const styleDictionary = { space: { md: { value: '8px', type: 'dimension', comment: 'Base step.' }, lg: { value: '{space.md.value}*2' } },
  radius: { control: { value: { px: 10, rem: 0.625 }, purpose: 'Buttons and fields.', token: '--radius-ctl' } },
  motion: { token: '--motion-ctl', duration: { value: '120ms', type: 'duration' } } };
const plain = { ink: { 900: '#111' }, copy: '{ink.900}', stack: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji'",
  areas: '"head head"\n"side main"', tracking: -0.01, ratio: '12px/1.5', pair: '8px -4px', diff: '{space.lg}-{space.md}', sum: '16px+4px', half: '{space.md}/2',
  weight: { light: 300, regular: 400, bold: 700 }, border: { light: '#eee', strong: '#999' }, canvas: { light: '#fff', dark: '#000' },
  spacing: { px: '1px', 0: '0px' }, surface: { page: { token: '--page', value: '#fdfdfc' } }, '色': '#abcdef' };
const modeSplit = { light: { panel: '#f4f4f4' }, dark: { panel: '#202020' } };
const darkSet = { color: { accent: { $root: { $value: '#7aa2ff' } } }, surface: { page: { value: '#101010' } } };
const registryMap = { '--bg': '{color.page}', '--fg': { light: '{color.ink.950}', dark: '{color.ink.0}' }, '--accent': '{color.accent}', '--font-body': '{font.sans}', '--space-4': '{space.md}', '--text-lg': '{size.lg}', '--page': '{surface.page}', '--muted': '#777' };
const imported = importTokens({ sources: [{ file: 'dtcg.json', json: dtcg }, { file: 'sd.json', json: styleDictionary }, { file: 'plain.json', json: plain }, { json: modeSplit }], dark: [{ json: darkSet }], map: registryMap });
assert.deepEqual(imported.warnings, [], 'clean sources import without warnings');
const rootBlock = imported.css.slice(0, imported.css.indexOf('[data-theme=dark] {')), darkBlock = imported.css.slice(imported.css.indexOf('[data-theme=dark] {'));
for (const line of ['--color-ink-950: #0b0b0c;', '--color-accent: oklch(0.62 0.17 262);', '--color-accent-hover: rgb(51 102 204 / 0.8);', '--color-page: var(--color-ink-0);', '--color-veil: hsl(210 50% 40% / 0.5);',
  '--font-sans: "Inter Tight", system-ui, sans-serif;', '--font-weight-strong: 600;', '--size-base: 16px;', '--size-lg: calc(var(--size-base) * 1.5);', '--ease-out: cubic-bezier(0.2, 0, 0, 1);', '--time-fast: 150ms;',
  '--shadow-card: 0px 2px 6px var(--color-ink-950), inset 0px 0px 0px 1px #00000022;', '--stroke: 1px solid var(--color-ink-950);', '--move: var(--time-fast) var(--ease-out) 0ms;',
  '--text-body: 400 var(--size-base)/1.5 var(--font-sans);', '--text-body-letter-spacing: 0.1px;', '--wash: linear-gradient(var(--color-ink-0) 0%, #000 100%);', '--gap-named: 4px;',
  '--space-lg: calc(var(--space-md) * 2);', '--radius-ctl: 10px;', '--motion-ctl-duration: 120ms;',
  '--copy: var(--ink-900);', '--stack: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, \'Helvetica Neue\', Arial, \'Noto Sans\', sans-serif, \'Apple Color Emoji\', \'Segoe UI Emoji\';',
  '--areas: "head head"\n"side main";', '--tracking: -0.01;', '--ratio: 12px/1.5;', '--pair: 8px -4px;', '--diff: calc(var(--space-lg) - var(--space-md));', '--sum: calc(16px + 4px);', '--half: calc(var(--space-md) / 2);',
  '--weight-light: 300;', '--weight-bold: 700;', '--border-light: #eee;', '--border-strong: #999;', '--canvas: #fff;', '--spacing-px: 1px;', '--page: #fdfdfc;', '--色: #abcdef;', '--panel: #f4f4f4;',
  '--bg: var(--color-page);', '--text-lg: var(--size-lg);', '--muted: #777;']) {
  assert.ok(rootBlock.includes(`\n  ${line}\n`), `import emits ${line}`);
}
assert.ok(!/ignored|Darkest|Base step|purpose|--motion-ctl-token/.test(imported.css), 'format metadata and explicit names are not tokens');
assert.ok(!/light-\$value|--color-page-light/.test(imported.css), 'a mode pair is one token, not two');
for (const line of ['--color-page: var(--color-ink-950);', '--color-accent: #7aa2ff;', '--canvas: #000;', '--panel: #202020;', '--page: #101010;', '--fg: var(--color-ink-0);',
  '--bg: var(--color-page);']) {
  assert.ok(darkBlock.includes(`\n  ${line}\n`), `dark scope emits ${line}`);
}
assert.ok(!darkBlock.includes('--size-base') && !darkBlock.includes('--stroke') && !darkBlock.includes('--page-'), 'dark scope holds dark values and their dependents only, and never renames');
assert.ok(imported.css.indexOf(':root {') < imported.css.indexOf('[data-theme=dark] {'), 'the registry precedes the dark scope');
const withMapWarning = importTokens({ sources: [{ json: { fg: { $value: '#111' } } }], map: { '--fg': '#222', '--bg': '{fg}' } });
assert.deepEqual(withMapWarning.warnings, ['map --fg replaces the source token of the same name']);
assert.ok(withMapWarning.css.includes('--fg: #222;') && !withMapWarning.css.includes('--fg: #111'), 'the map wins over a source token of the same name, with a warning');
assert.equal(importTokens({ sources: [{ json: { bg: { $value: '#fff' } } }], map: { '--bg': '{bg}' } }).css.split('\n').filter(l => l.startsWith('  --')).join(), '  --bg: #fff;', 'an identity map entry is a no-op');
const mapped = importTokens({ sources: [{ json: dtcg }], map: { '--accent': '{color.accent.hover}', '--bg': '{color.page}' }, mappedOnly: true });
assert.deepEqual([...new Set(mapped.css.match(/^  --[^:]+/gm).map(l => l.trim()))].sort(), ['--accent', '--bg', '--color-accent-hover', '--color-ink-0', '--color-ink-950', '--color-page'], 'mapped-only keeps map targets and their chains');
const sdInput = { color: { brand: { value: 'red' } } };
importTokens({ sources: [{ json: sdInput }, { json: { color: { brand: { value: 'blue' } } } }] });
assert.equal(sdInput.color.brand.value, 'red', 'inputs are not mutated');
assert.throws(() => importTokens({ sources: [{ json: JSON.parse('{"__proto__":{"polluted":"yes"}}') }] }), /__proto__/);
assert.equal(({}).polluted, undefined, 'merge never touches Object.prototype');
for (const [label, options, pattern] of [
  ['alias cycle', { sources: [{ json: { a: { $value: '{b}' }, b: { $value: '{a}' } } }] }, /alias cycle --a → --b → --a/],
  ['self reference', { sources: [{ json: { c: { $value: '{c}' } } }] }, /alias cycle --c → --c/],
  ['unresolved alias', { sources: [{ json: { fg: { $value: '{ink.900}' } } }] }, /fg: unresolved alias \{ink\.900\}/],
  ['alias to a group', { sources: [{ json: { ink: { 900: { $value: '#111' } }, fg: { $value: '{ink}' } } }] }, /fg: unresolved alias \{ink\}/],
  ['unresolved alias inside a composite', { sources: [{ json: { s: { $type: 'shadow', $value: { offsetX: '0px', offsetY: '1px', color: '{nope}' } } } }] }, /unresolved alias \{nope\}/],
  ['dark-only token', { sources: [{ json: { a: { $value: '#fff' } } }], dark: [{ json: { b: { $value: '#000' } } }] }, /b \(dark\): declared only in the dark set/],
  ['dimension without a unit', { sources: [{ json: { size: { base: { value: 16, type: 'dimension' } } } }] }, /size\.base: dimension needs a unit \(16\)/],
  ['dimension string without a unit', { sources: [{ json: { size: { $type: 'dimension', x: { $value: '16' } } } }] }, /size\.x: dimension needs a unit/],
  ['unknown color space', { sources: [{ json: { c: { $type: 'color', $value: { colorSpace: 'cmyk', components: [0, 0, 0, 1] } } } }] }, /c: color needs colorSpace/],
  ['$ref', { sources: [{ json: { size: { $value: { $ref: '#/space/$value' } } } }] }, /size: \$ref is not supported/],
  ['$extends', { sources: [{ json: { ext: { $extends: '{color}', x: { $value: '#123' } } } }] }, /ext\.\$extends: \$extends is not supported/],
  ['unsupported composite', { sources: [{ json: { s: { $type: 'strokeStyle', $value: { dashArray: ['1px'], lineCap: 'round' } } } }] }, /s: unsupported strokeStyle value/],
  ['injected name', { sources: [{ json: { a: { token: '--ok: red; --bad', value: 'blue' } } }] }, /"--ok: red; --bad" is not a custom property name/],
  ['injected map key', { sources: [{ json: { a: { $value: 'blue' } } }], map: { '--bad; color': 'red' } }, /map: "--bad; color" is not a custom property name/],
  ['bad map key', { sources: [{ json: { a: { $value: 'blue' } } }], map: { bad: '1' } }, /map: "bad" is not a custom property name/],
  ['bad dark selector', { sources: [{ json: { a: { $value: 'blue' } } }], darkSelector: '.x{}' }, /not a selector/],
  ['name collision', { sources: [{ json: { fooBar: { $value: 'red' }, 'foo-bar': { $value: 'blue' } } }] }, /foo-bar and fooBar both become --foo-bar/],
  ['value with a semicolon', { sources: [{ json: { d: { value: 'x; y' } } }] }, /d: value contains ; or \}/],
  ['boolean value', { sources: [{ json: { flag: true } }] }, /flag: boolean is not a token value/],
  ['null value', { sources: [{ json: { gone: null } }] }, /gone: null is not a token value/],
  ['key without a CSS name', { sources: [{ json: { '!!': '#fff' } }] }, /!!: key cannot become a CSS name/],
  ['bad cubic bezier', { sources: [{ json: { e: { $type: 'cubicBezier', $value: [1, 2] } } }] }, /e: cubicBezier needs four numbers/],
  ['top level array', { sources: [{ json: { list: [{ a: 1 }] } }] }, /list: an array without \$type is not a token value/],
]) assert.throws(() => importTokens(options), pattern, `import rejects ${label}`);
const laterFile = importTokens({ sources: [{ file: 'a.json', json: { c: { $value: 'red' } } }, { file: 'b.json', json: { c: { $value: 'blue' } } }] });
assert.deepEqual(laterFile.warnings, ['c.$value: redefined by b.json (the later file wins)']);
assert.ok(laterFile.css.includes('--c: blue;'));
assert.deepEqual(importTokens({ sources: [{ json: { a: { $value: 'var(--outside)' } } }] }).warnings, [':root: --a uses --outside, which this import does not declare']);
assert.ok(inspectHtml(goodTokens.replace('--accent: #b12642;', '--accent: var(--loop); --loop: var(--accent);')).warnings.some(w => w.code === 'token-cycle' && /--accent → --loop → --accent/.test(w.message)), 'check reports alias cycles');
for (const badFontUrl of [
  'https://fonts.googleapis.com.evil.com/evil.css',
  'https://fonts.googleapis.com-evil.com/evil.css',
  'https://fonts.googleapis.com@evil.com/evil.css',
  'https://cdn.jsdelivr.net/npm/@fontsource-evil/pkg/index.css',
  'https://cdn.jsdelivr.net/npm/@fontsource/../other/index.css',
]) {
  const htmlWithBadFont = goodTokens.replace('<meta name="viewport"', `<link rel="stylesheet" href="${badFontUrl}"><meta name="viewport"`);
  assert.ok(inspectHtml(htmlWithBadFont).warnings.some(w => w.code === 'external-css'), `rejects bypass font URL: ${badFontUrl}`);
}

const importedTheme = goodTokens.replace(/\/\* tokens:start \*\/[^]*\/\* tokens:end \*\//, `/* tokens:start */\n${imported.css}/* tokens:end */`)
  .replace('var(--text-4xl)', 'var(--text-lg)').replace('var(--font-display)', 'var(--font-body)').replace('var(--radius-card)', 'var(--radius-ctl)');
assert.ok(!inspectHtml(importedTheme).warnings.some(w => w.code !== 'unused-token'), 'an imported theme passes the static checks apart from unused scale steps');
for (const [name, payload] of Object.entries({ 'dtcg.json': dtcg, 'sd.json': styleDictionary, 'plain.json': plain, 'dark.json': darkSet, 'map.json': registryMap, 'cycle.json': { a: { $value: '{b}' }, b: { $value: '{a}' } } })) writeFileSync(join(root, name), JSON.stringify(payload));
operation = runTokensCli(['import', 'dtcg.json', 'sd.json', 'plain.json', '--dark', 'dark.json', '--map', 'map.json', '--out', join(root, 'brand/tokens.css')], { cwd: root });
assert.equal(operation.status, 0, operation.stderr);
assert.match(operation.stdout, /imported: .*brand\/tokens.css \(\d+ token\(s\), \d+ dark, 0 warning\(s\)\)/);
assert.match(operation.stderr, /note: registry names not bound by the map: --surface, --surface-2, --fg-2, --border/, 'the CLI lists registry names the map leaves unbound');
const written = read(join(root, 'brand/tokens.css'));
assert.match(written, /^\/\* Imported by tokens\.mjs import: import dtcg\.json sd\.json plain\.json --dark dark\.json --map map\.json\. /, 'the header records the relative command');
assert.ok(written.includes('--radius-ctl: 10px;') && written.includes('[data-theme=dark] {'), 'the CLI writes the function result');
operation = runTokensCli(['import', join(root, 'cycle.json'), '--out', join(root, 'brand/cycle.css')]);
assert.equal(operation.status, 2, 'an invalid import exits 2');
assert.match(operation.stderr, /nothing written:\n  :root: alias cycle --a → --b → --a/);
assert.ok(!existsSync(join(root, 'brand/cycle.css')), 'an invalid import writes nothing');
operation = runTokensCli(['sync', join(root, 'brand/tokens.css'), copyFile]);
assert.equal(operation.status, 0, 'an imported theme syncs into an artifact');
assert.equal(runTokensCli(['import', join(root, 'dtcg.json'), '--dark']).status, 2, 'a flag without a value is an input error');
assert.equal(runTokensCli(['import', join(root, 'dtcg.json'), '--out', copyFile]).status, 2, 'import refuses to overwrite HTML');
assert.equal(read(copyFile).includes('--radius-ctl: 10px;'), true, 'sync placed the imported theme');

// export: css, dtcg (with import roundtrip!), tailwind-v4, --project-css, --out atomic write and fail-closed errors.
const exportHtmlFile = join(root, 'demo/export-source.html');
writeFileSync(exportHtmlFile, `<!doctype html><style>/* tokens:start */
:root {
  --bg: #ffffff;
  --surface: #f8fafc;
  --ink: #0f172a;
  --ink-0: #ffffff;
  --ink-950: #0b0b0c;
  --border: #e2e8f0;
  --accent: #2563eb;
  --accent-on: #ffffff;
  --font-display: "Inter Tight", system-ui, sans-serif;
  --font-body: Inter, system-ui, sans-serif;
  --text-base: 16px;
  --leading-body: 1.5;
  --space-4: 16px;
  --radius-md: 8px;
  --shadow-card: 0 4px 12px rgba(0, 0, 0, 0.12);
  --elev-flat: none;
  --motion-fast: 150ms;
  --ease-standard: cubic-bezier(0.2, 0, 0, 1);
}
[data-theme="dark"] {
  --bg: var(--ink-950);
  --surface: #1e293b;
  --ink: var(--ink-0);
  --accent: #60a5fa;
}
/* tokens:end */
body { background: var(--bg); color: var(--ink); }</style><body><h1>Export</h1></body>`);

// Pure function exportTokens (from path & parsed object) + CLI tests.
const cssExport = runTokensCli(['export', exportHtmlFile, '--format', 'css']);
assert.equal(cssExport.status, 0, cssExport.stderr);
assert.match(cssExport.stdout, /:root \{[\s\S]*--bg: #ffffff;[\s\S]*\[data-theme="dark"\] \{[\s\S]*--bg: var\(--ink-950\);/);
assert.equal(exportTokens(exportHtmlFile, { format: 'css' }).output, cssExport.stdout, 'CLI stdout matches exportTokens() deterministically');

const dtcgOutPath = join(root, 'exports/tokens.dtcg.json');
const dtcgCli = runTokensCli(['export', exportHtmlFile, '--format', 'dtcg', '--out', dtcgOutPath]);
assert.equal(dtcgCli.status, 0, dtcgCli.stderr);
assert.equal(dtcgCli.stdout.trim(), dtcgOutPath, 'export --out prints the written path');
const dtcgExported = JSON.parse(read(dtcgOutPath));
assert.equal(dtcgExported.$extensions['craft-design'].source, 'export-source.html', 'export outside cwd records clean basename as source without ../ traversal');
assert.ok(!cssExport.stdout.includes('..'), 'CSS export header outside cwd omits ../ path traversal');
assert.equal(dtcgExported.color.bg.$value, '#ffffff');
assert.equal(dtcgExported.color.bg.$type, 'color');
assert.equal(dtcgExported.color.bg.$extensions['craft-design'].modes.dark, '{color.ink-950}');
assert.equal(dtcgExported.font.display.$type, 'fontFamily');
assert.deepEqual(dtcgExported.font.display.$value, ['Inter Tight', 'system-ui', 'sans-serif']);
assert.equal(dtcgExported.typography['leading-body'].$type, 'number');
assert.equal(dtcgExported.typography['leading-body'].$value, 1.5);
assert.equal(dtcgExported.spacing['4'].$type, 'dimension');
assert.equal(dtcgExported.shadow.card.$type, 'shadow');
assert.equal(dtcgExported.motion.fast.$type, 'duration');
assert.equal(dtcgExported.motion['ease-standard'].$type, 'cubicBezier');
assert.deepEqual(dtcgExported.motion['ease-standard'].$value, [0.2, 0, 0, 1]);
assert.equal(dtcgExported.other['elev-flat'].$type, 'string');

// Roundtrip: exported DTCG JSON passes back through tokens.mjs import with 0 warnings!
const roundtripCssPath = join(root, 'exports/roundtrip.css');
const roundtripCli = runTokensCli(['import', dtcgOutPath, '--out', roundtripCssPath]);
assert.equal(roundtripCli.status, 0, roundtripCli.stderr);
assert.match(roundtripCli.stdout, /0 warning\(s\)/);
const roundtripCss = read(roundtripCssPath);
assert.ok(roundtripCss.includes('--bg: #ffffff;') && roundtripCss.includes('--font-display: "Inter Tight", system-ui, sans-serif;'));
assert.ok(roundtripCss.includes('[data-theme=dark] {') && roundtripCss.includes('--bg: var(--ink-950);') && roundtripCss.includes('--accent: #60a5fa;'));

// Tailwind v4 export check.
const twOutPath = join(root, 'exports/theme.tailwind.css');
const twCli = runTokensCli(['export', exportHtmlFile, '--format', 'tailwind-v4', '--out', twOutPath]);
assert.equal(twCli.status, 0, twCli.stderr);
const twCss = read(twOutPath);
assert.ok(twCss.includes(':root {') && twCss.includes('[data-theme="dark"] {') && twCss.includes('@theme inline {'));
for (const expected of [
  '--color-bg: var(--bg);',
  '--color-surface: var(--surface);',
  '--color-ink: var(--ink);',
  '--color-accent: var(--accent);',
  '--font-display: "Inter Tight", system-ui, sans-serif;',
  '--radius-md: 8px;',
  '--spacing-4: var(--space-4);',
  '--shadow-card: 0 4px 12px rgba(0, 0, 0, 0.12);',
  '--ease-standard: cubic-bezier(0.2, 0, 0, 1);',
]) {
  assert.ok(twCss.includes(expected), `tailwind-v4 export includes ${expected}`);
}
assert.ok(!/(--[\w-]+):\s*var\(\1\)/.test(twCss), 'tailwind-v4 export has no self-referencing custom properties');

// B3 regressions: (1) Tailwind v4 dark override on already-prefixed tokens,
// (2) DTCG type inference order for `--font-*-size` / `--font-*-weight`,
// (3) Unsafe JS keys (`--color-constructor`, `--__proto__`, etc.) and dark-only CSS roundtrip.
{
  const cssWithColorBrandDark = join(root, 'demo/brand-dark.css');
  writeFileSync(cssWithColorBrandDark, `:root {
  --color-brand: #2563eb;
  --color-static: #0f766e;
  --bg: #ffffff;
  --radius-md: 8px;
}
[data-theme="dark"] {
  --color-brand: #60a5fa;
  --bg: #0f172a;
}
`);
  const twDarkPrefixed = exportTokens(cssWithColorBrandDark, { format: 'tailwind-v4' }).output;
  const plainThemeMatch = twDarkPrefixed.match(/@theme \{\n([\s\S]*?)\n\}/);
  const inlineThemeMatch = twDarkPrefixed.match(/@theme inline \{\n([\s\S]*?)\n\}/);
  assert.ok(plainThemeMatch && plainThemeMatch[1].includes('--color-brand: #2563eb;'), 'B3: dark-overridden --color-brand goes into plain @theme { ... }');
  assert.ok(inlineThemeMatch && inlineThemeMatch[1].includes('--color-bg: var(--bg);'), 'B3: unprefixed --bg stays in @theme inline { ... }');
  assert.ok(inlineThemeMatch && inlineThemeMatch[1].includes('--color-static: #0f766e;') && inlineThemeMatch[1].includes('--radius-md: 8px;'), 'B3: static prefixed tokens stay in @theme inline { ... }');
  assert.ok(!inlineThemeMatch[1].includes('--color-brand:'), 'B3: dark-overridden --color-brand is NOT baked into @theme inline');
  assert.ok(twDarkPrefixed.includes('[data-theme="dark"] {') && twDarkPrefixed.includes('--color-brand: #60a5fa;'), 'B3: dark override for --color-brand preserved');
  assert.ok(!/(--[\w-]+):\s*var\(\1\)/.test(twDarkPrefixed), 'B3: no self-referencing custom properties');

  const fontTypesCss = join(root, 'demo/font-types.css');
  writeFileSync(fontTypesCss, `:root {
  --font-display: "Inter Tight", sans-serif;
  --font-display-size: 48px;
  --font-heading-weight: 600;
  --font-display-duration: 150ms;
  --font-display-ease: cubic-bezier(0.2, 0, 0, 1);
}
`);
  const fontDtcg = exportTokens(fontTypesCss, { format: 'dtcg' }).json;
  assert.equal(fontDtcg.font.display.$type, 'fontFamily', 'B3: --font-display is fontFamily');
  assert.deepEqual(fontDtcg.font.display.$value, ['Inter Tight', 'sans-serif']);
  assert.equal(fontDtcg.typography['font-display-size'].$type, 'dimension', 'B3: --font-display-size: 48px is dimension');
  assert.equal(fontDtcg.typography['font-display-size'].$value, '48px');
  assert.equal(fontDtcg.typography['font-heading-weight'].$type, 'number', 'B3: --font-heading-weight: 600 is number');
  assert.equal(fontDtcg.typography['font-heading-weight'].$value, 600);
  assert.equal(fontDtcg.motion['font-display-duration'].$type, 'duration', 'B3: --font-display-duration is duration');
  assert.equal(fontDtcg.motion['font-display-ease'].$type, 'cubicBezier', 'B3: --font-display-ease is cubicBezier');
  const fontRoundtrip = importTokens({ sources: [{ file: 'font-types.json', json: fontDtcg }] });
  assert.deepEqual(fontRoundtrip.warnings, [], 'B3: font-types DTCG roundtrips with 0 warnings');
  assert.ok(fontRoundtrip.css.includes('--font-display-size: 48px;') && fontRoundtrip.css.includes('--font-heading-weight: 600;'));

  const unsafeKeysCss = join(root, 'demo/unsafe-keys.css');
  writeFileSync(unsafeKeysCss, `:root {
  --color-constructor: #123456;
  --color-prototype: #654321;
  --color-toString: #abcdef;
  --constructor: #111111;
  --__proto__: #222222;
}
`);
  const unsafeDtcg = exportTokens(unsafeKeysCss, { format: 'dtcg' }).json;
  for (const dangerous of ['constructor', 'prototype', '__proto__', 'toString']) {
    assert.equal(Object.hasOwn(unsafeDtcg.color, dangerous), false, `B3: DTCG group omits unsafe key "${dangerous}"`);
  }
  const unsafeRoundtrip = importTokens({ sources: [{ file: 'unsafe-keys.json', json: unsafeDtcg }] });
  assert.deepEqual(unsafeRoundtrip.warnings, [], 'B3: unsafe-keys DTCG roundtrips with 0 warnings');
  for (const expectedVar of ['--color-constructor: #123456;', '--color-prototype: #654321;', '--color-toString: #abcdef;', '--constructor: #111111;', '--__proto__: #222222;']) {
    assert.ok(unsafeRoundtrip.css.includes(expectedVar), `B3: unsafe key roundtrip restores ${expectedVar}`);
  }

  const darkOnlyCss = join(root, 'demo/dark-only.css');
  writeFileSync(darkOnlyCss, `[data-theme="dark"] {
  --ink-950: #0b0b0c;
  --bg: var(--ink-950);
  --accent: #60a5fa;
}
`);
  const darkOnlyExport = exportTokens(darkOnlyCss, { format: 'dtcg' });
  assert.equal(darkOnlyExport.count, 0);
  assert.equal(darkOnlyExport.darkCount, 3);
  assert.equal(darkOnlyExport.json.color.bg.$type, 'color', 'B3: dark-only alias infers color type');
  assert.equal(darkOnlyExport.json.color.bg.$value, '{color.ink-950}', 'B3: dark-only alias resolves to DTCG ref');
  assert.equal(darkOnlyExport.json.color.bg.$extensions['craft-design'].darkOnly, true);
  assert.equal(darkOnlyExport.json.color.bg.$extensions['craft-design'].modes.dark, '{color.ink-950}');
  const darkOnlyRoundtrip = importTokens({ sources: [{ file: 'dark-only.json', json: darkOnlyExport.json }] });
  assert.deepEqual(darkOnlyRoundtrip.warnings, [], 'B3: dark-only DTCG roundtrips with 0 warnings');
  assert.equal(darkOnlyRoundtrip.count, 0, 'B3: dark-only roundtrip keeps :root empty');
  assert.equal(darkOnlyRoundtrip.darkCount, 3, 'B3: dark-only roundtrip preserves all 3 dark tokens');
  assert.ok(!darkOnlyRoundtrip.css.includes(':root {'), 'B3: dark-only roundtrip emits no :root block');
  assert.ok(
    darkOnlyRoundtrip.css.includes('[data-theme=dark] {') &&
    darkOnlyRoundtrip.css.includes('--ink-950: #0b0b0c;') &&
    darkOnlyRoundtrip.css.includes('--bg: var(--ink-950);') &&
    darkOnlyRoundtrip.css.includes('--accent: #60a5fa;'),
    'B3: dark-only roundtrip preserves exact dark custom properties'
  );
}

// Export from library tokens.css + parsed object + --project-css.
const stripeDtcg = exportTokens(join(library, 'design-systems/stripe/tokens.css'), { format: 'dtcg' });
assert.deepEqual(importTokens({ sources: [{ file: 'stripe.json', json: stripeDtcg.json }] }).warnings, [], 'stripe/tokens.css DTCG roundtrips with 0 warnings');
const parsedExport = exportTokens({ root: { '--bg': '#fff', '--accent': '#111' }, dark: { '--bg': '#000' } }, { format: 'tailwind-v4' });
assert.ok(parsedExport.output.includes('--color-bg: var(--bg);') && parsedExport.output.includes('[data-theme="dark"]'));
mkdirSync(join(root, 'shared-proj'), { recursive: true });
writeFileSync(join(root, 'shared-proj/tokens.css'), ':root{--bg:#faf9f6;--accent:#e11d48}\n');
const projExportHtml = join(root, 'demo/linked-export.html');
writeFileSync(projExportHtml, '<!doctype html><link rel="stylesheet" href="../shared-proj/tokens.css"><style>body{background:var(--bg);color:var(--accent)}</style><body><p>Linked</p></body>');
const projExport = runTokensCli(['export', projExportHtml, '--format', 'css', '--project-css']);
assert.equal(projExport.status, 0, projExport.stderr);
assert.ok(projExport.stdout.includes('--bg: #faf9f6;') && projExport.stdout.includes('--accent: #e11d48;'), 'export --project-css reads linked parent stylesheet');

// tokens.mjs --help prints concise linking and export-grouping guidance and exits 0.
const tokensHelp = runTokensCli(['--help']);
assert.equal(tokensHelp.status, 0, tokensHelp.stderr);
for (const expected of ['--project-css', 'tokens:start', '--bg', '--font-*', '--text-*', '--space-*', '--radius-*', '--shadow-*', '--motion-*', '--ease-*', 'DTCG', '@theme']) {
  assert.ok(tokensHelp.stdout.includes(expected), `tokens.mjs --help mentions ${expected}`);
}

// Export fail-closed error handling (exit 2).
assert.equal(runTokensCli(['export', exportHtmlFile, '--format', 'yaml']).status, 2, 'invalid export format exits 2');
assert.equal(runTokensCli(['export', join(root, 'missing.css'), '--format', 'css']).status, 2, 'missing source exits 2');
assert.equal(runTokensCli(['export', join(root, 'demo/index.html'), '--format', 'css']).status, 2, 'source without tokens exits 2');
assert.equal(runTokensCli(['export', exportHtmlFile, '--format', 'css', '--out', exportHtmlFile]).status, 2, 'export refuses to overwrite source');

writeFileSync(join(root, 'brand.json'), JSON.stringify({ name: 'Demo', sourceUrl: 'https://www.example.com/', note: '</script>\u2028' }));
const kit = execFileSync(process.execPath, [join(scripts, 'brand-kit.mjs'), join(root, 'brand.json'), '--status', 'ready'], { encoding: 'utf8' }).trim();
const kitHtml = read(kit);
assert.ok(!kitHtml.includes('__CRAFT_BRAND_'), 'brand kit tokens replaced');
assert.ok(!kitHtml.includes('</script>\u2028') && kitHtml.includes('"host":"example.com"'), 'brand payload escaped');

const port = 47000 + Math.floor(Math.random() * 2000);
const server = spawn(process.execPath, [join(scripts, 'preview.mjs'), root, '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
try {
  let printed = '';
  const base = await new Promise((resolveBase, rejectBase) => {
    const timer = setTimeout(() => rejectBase(new Error('preview did not start')), 10000);
    server.stdout.on('data', chunk => {
      printed += chunk;
      const url = printed.match(/http:\/\/[\d.]+:\d+\//)?.[0];
      if (url && printed.includes('view/demo/index.html')) { clearTimeout(timer); resolveBase(url); }
    });
  });
  const boardRes = await fetch(base);
  assert.equal(boardRes.status, 200);
  const boardHtml = await boardRes.text();
  assert.match(boardHtml, /demo\/index\.html/);
  assert.match(boardHtml, /Grid 8px/);
  assert.match(boardHtml, /layoutBoards/);
  assert.match(boardHtml, /Theme: Auto/);
  assert.match(boardHtml, /btn-ids/);
  assert.match(boardHtml, /\[hidden\]\{display:none!important\}/);
  const boardApiRes = await fetch(`${base}api/board`);
  assert.equal(boardApiRes.status, 200);
  const boardJson = await boardApiRes.json();
  assert.ok(boardJson.files.includes('demo/index.html'));
  const viewRes = await fetch(`${base}view/demo/index.html`);
  assert.equal(viewRes.status, 200);
  const viewHtml = await viewRes.text();
  assert.ok(!viewHtml.includes('/api/comments'));
  assert.match(viewHtml, /Theme: Auto/);
  assert.match(viewHtml, /btn-ids/);
  mkdirSync(join(root, '.craft-verification/demo-123'), { recursive: true });
  writeFileSync(join(root, '.craft-verification/demo-123/summary.json'), JSON.stringify({ status: 'passed', stage: 'full', clean: true, frames: [{ width: 1440 }] }));
  mkdirSync(join(root, '.craft-verification/demo-456'), { recursive: true });
  writeFileSync(join(root, '.craft-verification/demo-456/summary.json'), JSON.stringify({ status: 'incomplete', stage: 'full', clean: false, frames: [] }));
  try {
    const withVerify = await (await fetch(`${base}api/board`)).json();
    assert.equal(withVerify.verification?.status, 'passed');
  } finally {
    rmSync(join(root, '.craft-verification'), { recursive: true, force: true });
  }
  assert.match(await (await fetch(`${base}raw/demo/index.html`)).text(), /data-craft-id="title"/);
  assert.equal((await fetch(`${base}raw/%2e%2e/%2e%2e/etc/passwd`)).status, 404);
  assert.equal((await fetch(`${base}raw/%E0%A4%A`)).status, 404);
  assert.equal((await fetch(`${base}view/%E0%A4%A`)).status, 404);
  assert.equal((await fetch(`${base}api/info`)).status, 200);
  writeFileSync(join(work, 'outside.html'), '<p>secret</p>');
  symlinkSync(join(work, 'outside.html'), join(root, 'demo/escape.html'));
  try {
    assert.equal((await fetch(`${base}raw/demo/escape.html`)).status, 404);
    assert.equal((await fetch(`${base}view/demo/escape.html`)).status, 404);
  } finally {
    unlinkSync(join(root, 'demo/escape.html'));
  }
  const badFlag = spawnSync(process.execPath, [join(scripts, 'preview.mjs'), '--comments', root], { encoding: 'utf8' });
  assert.equal(badFlag.status, 2);
  writeFileSync(join(root, 'design.json'), JSON.stringify({
    artboards: [
      { id: 'home', title: 'Home', file: 'demo/index.html', width: 1280, height: 800, group: 'Main' },
      { id: 'bad', file: '../../etc/passwd', width: 800 },
    ],
  }));
  try {
    const manifestBoard = await (await fetch(`${base}api/board`)).json();
    assert.equal(manifestBoard.mode, 'manifest');
    assert.equal(manifestBoard.artboards.length, 1);
    assert.equal(manifestBoard.artboards[0].id, 'home');
  } finally {
    unlinkSync(join(root, 'design.json'));
  }

  // Browser checks: reuse 1 shared Chrome across tokens, shot, hover, and preview geometry checks.
  if (!process.env.CI && findBrowser()) {
    const browser = await launchBrowser({ prefix: 'craft-package-check-' });
    const silentLogger = { log: () => {}, error: () => {} };
    const checkTok = async (file, opts = {}) => runTokensCheck({
      file,
      widths: opts.widths ?? [1440, 390],
      mode: opts.mode ?? 'auto',
      strict: opts.strict ?? true,
      json: true,
      logger: silentLogger,
    }, browser);
    const capture = async argv => {
      const lines = [];
      const logger = { log: (...a) => lines.push(a.join(' ')), error: (...a) => lines.push(a.join(' ')) };
      let status = 0, stderr = '';
      try {
        const res = await runShot({ ...parseShotArgs(argv), logger }, browser);
        status = res.exitCode;
      } catch (err) {
        status = err?.exitCode ?? 1;
        stderr = err?.userMessage ?? err.message;
      }
      return { status, stdout: lines.join('\n'), stderr };
    };
    try {
      const checked = await checkTok(goodFile, { widths: [1440, 390], strict: true });
      assert.equal(checked.exitCode, 0, `good theme has no warnings, including mutations: ${checked.logText}`);
      assert.match(checked.logText, /1440px --text-4xl: [1-9]\d* element\(s\) changed; restored/);
      assert.match(checked.logText, /390px --text-4xl: [1-9]\d* element\(s\) changed; restored/);
      assert.match(checked.logText, /tokens: 0 warning/);

      const hiddenFile = join(root, 'demo/tokens-responsive.html');
      writeFileSync(hiddenFile, goodTokens.replace('</style>', '@media(max-width:600px){h1{display:none}}</style>'));
      const responsive = await checkTok(hiddenFile, { widths: [1440, 390], strict: true });
      assert.equal(responsive.exitCode, 0, responsive.logText);
      assert.equal(responsive.report.summary.warnings, 0);
      assert.equal(responsive.report.frames[1].results.find(r => r.token === '--text-4xl').inactiveInThisViewport, true, 'hidden desktop consumer is inactive on phone, with demonstrated desktop binding');

      const onlyPhone = await checkTok(hiddenFile, { widths: [390], strict: true });
      assert.equal(onlyPhone.exitCode, 1, 'no effect anywhere remains unverified');
      assert.ok(onlyPhone.report.findings.some(f => f.code === 'mutation-no-effect'));

      writeFileSync(hiddenFile, goodTokens.replace('h1 { font-size: var(--text-4xl); margin: 0; }', 'h1{margin:0}@media(min-width:600px){h1{font-size:var(--text-4xl)}}'));
      const media = await checkTok(hiddenFile, { widths: [1440, 390], strict: true });
      assert.equal(media.exitCode, 0, media.logText);
      assert.equal(media.report.frames[1].results.find(r => r.token === '--text-4xl').activeConsumers, 0);

      writeFileSync(hiddenFile, goodTokens.replace('font-size: var(--text-4xl);', 'font:var(--text-4xl) var(--font-display);').replace('</style>', '@media(max-width:600px){h1{font-size:36px}}</style>'));
      const shorthand = await checkTok(hiddenFile, { widths: [1440, 390], strict: true });
      assert.equal(shorthand.exitCode, 1);
      assert.ok(shorthand.report.findings.some(f => f.code === 'mutation-no-effect' && f.message.includes('390px --text-4xl')), 'an overridden visible shorthand is not an inactive token');

      const broken = await checkTok(badFile, { widths: [1440, 390], strict: false });
      assert.equal(broken.exitCode, 0, 'warnings are nonblocking by default');
      assert.match(broken.logText, /1440px --text-4xl: [1-9]\d* element\(s\) changed; restored/);
      assert.match(broken.logText, /mutation-no-effect:.*390px --text-4xl/);
      assert.match(broken.logText, /possible-duplicate:.*390px --text-4xl:.*h1#title.*font-size/);
      const strict = await checkTok(badFile, { widths: [390], strict: true });
      assert.equal(strict.exitCode, 1);

      const narrowDesktop = await checkTok(goodFile, { widths: [480], mode: 'desktop', strict: true });
      assert.equal(narrowDesktop.exitCode, 0, narrowDesktop.logText);
      assert.equal(narrowDesktop.report.summary.warnings, 0);

      const fontLinkHtml = goodTokens.replace('<meta name="viewport"', '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter&display=swap"><meta name="viewport"');
      const fontLinkFile = join(root, 'demo/font-link.html');
      writeFileSync(fontLinkFile, fontLinkHtml);
      const fontLinkCheck = await checkTok(fontLinkFile, { widths: [1440], strict: true });
      assert.equal(fontLinkCheck.exitCode, 0, fontLinkCheck.logText);

      const hiddenStateHtml = goodTokens.replace('--space-4: 19px;', '--space-4: 19px; --space-8: 24px;')
        .replace('</style>', '.drawer{padding:var(--space-8)}</style>')
        .replace('</body>', '<div class="drawer" hidden>Drawer</div></body>');
      const hiddenStateFile = join(root, 'demo/hidden-state.html');
      writeFileSync(hiddenStateFile, hiddenStateHtml);
      const hiddenStateCheck = await checkTok(hiddenStateFile, { widths: [1440], strict: true });
      assert.equal(hiddenStateCheck.exitCode, 0, hiddenStateCheck.logText);
      assert.equal(hiddenStateCheck.report.frames[0].results.find(r => r.token === '--space-8').deferredToHiddenState, true);
      assert.equal(read(goodFile), goodTokens, 'browser mutations leave the good file unchanged');
      assert.equal(read(badFile), badTokens, 'browser mutations leave the bad file unchanged');

      // shot.mjs: responsive overflow, lazy full capture + strips, 5350px strips coverage, hover contrast, scroll/click/fragment states.
      writeFileSync(join(root, 'demo/wide.html'), '<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><div data-craft-id="wide" style="width:700px;height:40px"></div>');
      const shot = await capture([join(root, 'demo/wide.html'), '--width', '1440,390', '--wait', '0', '--out', join(work, 'shot.png')]);
      assert.equal(shot.status, 0, `shot.mjs runs: ${shot.stderr}`);
      assert.match(shot.stdout, /1440x900, page height \d+px, no horizontal overflow/);
      assert.match(shot.stdout, /390x844 mobile.*HORIZONTAL OVERFLOW.*\[wide\]/);
      assert.ok(existsSync(join(work, 'shot-390.png')), 'one PNG per width');

      writeFileSync(join(root, 'demo/lazy.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><path fill="#0000ff" d="M0 0h1000v1000H0z"/></svg>');
      writeFileSync(join(root, 'demo/full.html'), `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>html{scroll-behavior:smooth}body{margin:0;background:white}img{display:block;width:100%;height:auto}</style>
        <div style="height:50vh;background:red"></div><div id="target" style="height:80px;background:#ff00ff"></div>
        <div style="height:4200px"></div><img src="lazy.svg" loading="lazy"><footer style="height:80px;background:#00ff00"></footer>`);
      const full = await capture([join(root, 'demo/full.html'), '--width', '1440,390', '--wait', '0', '--full', '--strips', '--out', join(work, 'full.png')]);
      assert.equal(full.status, 0, `full capture runs: ${full.stderr}`);
      assert.ok(existsSync(join(work, 'full-1440-s1.png')), '--strips creates 1:1 viewport strip PNGs');

      writeFileSync(join(root, 'demo/strips-bottom.html'), '<!doctype html><body style="margin:0;background:white"><div style="height:5270px"></div><footer style="height:80px;background:#00ff00"></footer></body>');
      const stripsBottom = await capture([join(root, 'demo/strips-bottom.html'), '--width', '1440', '--wait', '0', '--full', '--strips', '--out', join(work, 'strips5350.png')]);
      assert.equal(stripsBottom.status, 0, stripsBottom.stderr);
      const stripFiles = readdirSync(work).filter(n => /^strips5350-s\d+\.png$/.test(n)).sort((a, b) => Number(a.match(/s(\d+)/)[1]) - Number(b.match(/s(\d+)/)[1]));
      assert.ok(stripFiles.length >= 6, 'continuous 1:1 strips cover 5350px document');
      assert.deepEqual(screenshot(join(work, stripFiles[stripFiles.length - 1])).pixel(10, 899), [0, 255, 0], 'last 1:1 strip reaches bottom of 5350px document');

      writeFileSync(join(root, 'demo/hover-trans.html'), '<!doctype html><style>body{margin:0;background:#fff}button{background:#111;color:#fff;padding:12px 20px;border:0;transition:background-color 0.4s}button:hover{background:#eee}</style><button>Hover me</button>');
      const hoverCheck = await capture([join(root, 'demo/hover-trans.html'), '--width', '1440', '--wait', '0', '--inspect', '--out', join(work, 'hover-trans.png')]);
      assert.equal(hoverCheck.status, 0, hoverCheck.stderr);
      assert.ok(JSON.parse(read(join(work, 'hover-trans.json'))).findings.some(f => f.code === 'hover-contrast-loss'), 'hover-contrast-loss detected despite transition: 0.4s');

      writeFileSync(join(root, 'demo/hover-oklab.html'), '<!doctype html><style>body{margin:0;background:#fff}button{background:#111;color:#fff;padding:12px 20px;border:0}button:hover{background:color-mix(in oklab, #ffffff 95%, #111111)}</style><button>Hover oklab</button>');
      const hoverOklab = await capture([join(root, 'demo/hover-oklab.html'), '--width', '1440', '--wait', '0', '--inspect', '--out', join(work, 'hover-oklab.png')]);
      assert.equal(hoverOklab.status, 0, hoverOklab.stderr);
      assert.ok(JSON.parse(read(join(work, 'hover-oklab.json'))).findings.some(f => f.code === 'hover-contrast-loss'), 'hover-contrast-loss detected with color-mix(in oklab, ...)');

      // Inverting button with CSS transition must settle back to exact rest color after checkHoverContrast (no mid-transition grey frame).
      writeFileSync(join(root, 'demo/hover-invert.html'), '<!doctype html><style>body{margin:0;background:#fff}#inv{display:block;width:200px;height:60px;border:0;background:#ffffff;color:#111111;transition:background-color 0.5s ease,color 0.5s ease}#inv:hover{background:#000000;color:#ffffff}</style><button id="inv" type="button">Invert</button>');
      const hoverInvert = await capture([join(root, 'demo/hover-invert.html'), '--width', '1440', '--wait', '0', '--inspect', '--out', join(work, 'hover-invert.png')]);
      assert.equal(hoverInvert.status, 0, hoverInvert.stderr);
      assert.deepEqual(screenshot(join(work, 'hover-invert.png')).pixel(20, 10), [255, 255, 255], 'inverting button returns cleanly to rest background after hover probe without mid-transition ghosting');

      // Verify preview.mjs .group-title / .board-label / .board geometry at Fit, 100%, 200% and #layout-group hidden in manifest mode using shared CDP page.
      writeFileSync(join(root, 'design.json'), JSON.stringify({
        artboards: [
          { id: 'home', title: 'Home', file: 'demo/index.html', width: 1280, height: 800, group: 'Group One' },
          { id: 'detail', title: 'Detail', file: 'demo/tokens-good.html', width: 1280, height: 800, group: 'Group Two' },
        ],
      }));
      const prevPage = await browser.openPage();
      try {
        await prevPage.send('Page.enable');
        await prevPage.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        const loaded = prevPage.once('Page.loadEventFired', 15000);
        await prevPage.send('Page.navigate', { url: base });
        await loaded;
        await new Promise(r => setTimeout(r, 400));
        const evalRes = await prevPage.send('Runtime.evaluate', {
          returnByValue: true,
          expression: `(() => {
            const layoutHidden = getComputedStyle(document.getElementById('layout-group')).display === 'none';
            const checkMode = label => {
              const titles = [...document.querySelectorAll('.group-title')].map(el => el.getBoundingClientRect());
              const labels = [...document.querySelectorAll('.board-label')].map(el => el.getBoundingClientRect());
              const boardsEl = [...document.querySelectorAll('.board')].map(el => el.getBoundingClientRect());
              if (titles.length !== 2 || labels.length !== 2 || boardsEl.length !== 2) return { ok: false, reason: label + ' counts' };
              for (let i = 0; i < 2; i++) {
                if (titles[i].bottom > labels[i].top + 0.5) return { ok: false, reason: label + ' title-label overlap ' + i + ': ' + titles[i].bottom + ' > ' + labels[i].top };
              }
              if (boardsEl[0].bottom > titles[1].top + 0.5) return { ok: false, reason: label + ' prev-board overlap: ' + boardsEl[0].bottom + ' > ' + titles[1].top };
              return { ok: true };
            };
            document.getElementById('btn-fit').click();
            const fit = checkMode('fit');
            document.getElementById('btn-zoom-reset').click();
            const z100 = checkMode('100%');
            for (let i = 0; i < 6; i++) document.getElementById('btn-zoom-in').click();
            const z200 = checkMode('200%');
            return { layoutHidden, fit, z100, z200 };
          })()`,
        });
        const g = evalRes.result.value;
        assert.equal(g.layoutHidden, true, '#layout-group hidden when design.json is present');
        assert.equal(g.fit.ok, true, g.fit.reason);
        assert.equal(g.z100.ok, true, g.z100.reason);
        assert.equal(g.z200.ok, true, g.z200.reason);
      } finally {
        await prevPage.close();
        unlinkSync(join(root, 'design.json'));
      }

      for (const [width, viewportHeight] of [[1440, 900], [390, 844]]) {
        const png = screenshot(join(work, `full-${width}.png`));
        const expected = viewportHeight / 2 + 80 + 4200 + width + 80;
        assert.equal(png.width, width);
        assert.equal(png.height, expected, `full capture includes decoded image at ${width}px`);
        assert.match(full.stdout, new RegExp(`${width}x${viewportHeight}.*page height ${expected}px, no horizontal overflow`));
        assert.deepEqual(png.pixel(10, viewportHeight / 2 - 1), [255, 0, 0], 'vh uses the original viewport');
        assert.deepEqual(png.pixel(10, viewportHeight / 2 + 1), [255, 0, 255], 'capture does not stretch vh layout');
        assert.deepEqual(png.pixel(10, expected - 90), [0, 0, 255], 'lazy image is visible');
        assert.deepEqual(png.pixel(10, expected - 1), [0, 255, 0], 'footer is not cropped');
      }

      const scrolled = await capture([join(root, 'demo/full.html'), '--width', '390', '--wait', '0', '--at', '#target', '--out', join(work, 'at.png')]);
      assert.equal(scrolled.status, 0, `scrolled capture runs: ${scrolled.stderr}`);
      assert.deepEqual(screenshot(join(work, 'at.png')).pixel(10, 0), [255, 0, 255], 'scroll target is reached even when CSS requests smooth scrolling');

      writeFileSync(join(root, 'demo/state.html'), `<!doctype html><style>body{margin:0}#panel{height:100vh;background:red;transition:background-color .6s}
        .on #panel{background:#0000ff}:target{background:#00ff00!important}</style>
        <button id="open" onclick="document.body.classList.add('on')">open</button><div id="panel"></div>`);
      const clicked = await capture([join(root, 'demo/state.html'), '--width', '390', '--wait', '0', '--click', '#open', '--out', join(work, 'state.png')]);
      assert.equal(clicked.status, 0, `clicked capture runs: ${clicked.stderr}`);
      assert.deepEqual(screenshot(join(work, 'state.png')).pixel(10, 400), [0, 0, 255], 'the click is captured after its transition ends');

      const targeted = await capture([`${join(root, 'demo/state.html')}#panel`, '--width', '390', '--wait', '0', '--out', join(work, 'target.png')]);
      assert.equal(targeted.status, 0, `fragment capture runs: ${targeted.stderr}`);
      assert.deepEqual(screenshot(join(work, 'target.png')).pixel(10, 400), [0, 255, 0], 'a #fragment in the file path opens that state');

      const queryTargeted = await capture([`${join(root, 'demo/state.html')}?view=card#panel`, '--width', '390', '--wait', '0', '--out', join(work, 'query-target.png')]);
      assert.equal(queryTargeted.status, 0, `query+fragment capture runs: ${queryTargeted.stderr}`);
      assert.deepEqual(screenshot(join(work, 'query-target.png')).pixel(10, 400), [0, 255, 0], 'a ?query#fragment in the file path opens that state');

      const missing = await capture([join(root, 'demo/state.html'), '--width', '390', '--wait', '0', '--click', '#nope', '--out', join(work, 'nope.png')]);
      assert.notEqual(missing.status, 0, 'a selector that matches nothing fails the capture');
      assert.match(missing.stderr + missing.stdout, /no element matches #nope/);
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`craft-design package ok: ${JSON.stringify(counts)}, ${(size / 1048576).toFixed(2)} MB`);
