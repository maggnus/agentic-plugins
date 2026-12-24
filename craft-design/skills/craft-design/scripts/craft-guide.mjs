#!/usr/bin/env node
// Bounded instruction delivery & targeted rule compiler. Receipts confirm delivery, not cognition.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, statSync, lstatSync, unlinkSync, readdirSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve, join, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { consumeInvocation, resolveGuidePath, statelessPacketDirectory, isSecureManagedStat } from './guide-runtime.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const skillRoot = resolve(here, '..');
export const PAGE_BYTES = 64000;
export const PACKET_FILENAME = '.craft-guide-packet.md';
export const PACKET_STDOUT_THRESHOLD = 14000;
export const PACKET_FILE_THRESHOLD_BYTES = PACKET_STDOUT_THRESHOLD;
export const FAST_DETAIL_INLINE_BYTES = 28000;
const COMPACT_CARD_MAX_BYTES = 1800;
export const VALID_REGIMES = ['editorial', 'instrument', 'publication'];
const SPLIT_AUTO_ALL_BYTES = 32768;
const PICK_BATCH_LIMIT_BYTES = 128000;
const MOTION_OR_APP_SKILLS = new Set(['animate', 'emil-design-eng', 'webgl-experience', 'mobile-app', 'mobile-onboarding', 'web-prototype', 'design-system']);
const PUBLICATION_SKILLS = new Set([
  'blog-post',
  'docs-page',
  'clinical-case-report',
  'pm-spec',
  'eng-runbook',
  'meeting-notes',
  'data-report',
  'finance-report',
  'release-notes-one-pager',
  'writing-guidelines',
]);
const hash = value => createHash('sha256').update(value).digest('hex');
const read = file => readFileSync(file, 'utf8');
export const capabilities = JSON.parse(read(join(skillRoot, 'references/capabilities.json')));

export function splitText(text, limit = PAGE_BYTES) {
  const parts = []; let part = '';
  for (const paragraph of text.match(/[^]*?(?:\n\n|$)/g).filter(Boolean)) {
    if (Buffer.byteLength(paragraph) <= limit) {
      if (Buffer.byteLength(part + paragraph) > limit) { parts.push(part); part = ''; }
      part += paragraph;
    } else {
      if (part) { parts.push(part); part = ''; }
      let rest = paragraph;
      while (Buffer.byteLength(rest) > limit) {
        let prefix = '';
        for (const char of rest) { if (Buffer.byteLength(prefix + char) > limit) break; prefix += char; }
        const boundary = Math.max(prefix.lastIndexOf('\n'), prefix.lastIndexOf(' '));
        const end = boundary > 0 ? boundary + 1 : prefix.length;
        parts.push(rest.slice(0, end)); rest = rest.slice(end);
      }
      part = rest;
    }
  }
  if (part) parts.push(part);
  return parts;
}

export function findBrowser() {
  if (process.env.CHROME_PATH) return existsSync(process.env.CHROME_PATH) ? process.env.CHROME_PATH : null;
  const mac = ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser', 'Google Chrome Canary']
    .flatMap(app => [`/Applications/${app}.app/Contents/MacOS/${app}`, `${process.env.HOME}/Applications/${app}.app/Contents/MacOS/${app}`]);
  for (const p of mac) if (existsSync(p)) return p;
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser']) {
    try { return execFileSync('which', [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {}
  }
  return null;
}

function catalog() {
  return read(join(skillRoot, 'library/catalog.tsv')).trim().split('\n').slice(1).map(line => {
    const [kind, id, mode, platform, scenario, _system, craft, path, summary] = line.split('\t');
    return { kind, id, mode, platform, scenario, craft, path, summary };
  });
}

const quote = value => /^[\w@%+=:,./-]+$/.test(String(value)) ? String(value) : "'" + String(value).replaceAll("'", "'\"'\"'") + "'";
let unguarded = false;
const guideCommand = (...args) => ['node', join(skillRoot, 'scripts/craft-guide.mjs'), ...(unguarded ? ['--no-guard'] : []), ...args].map(quote).join(' ');

const STOP = new Set('a an and the for with of to in on by my our new page pages site design ui make create build simple modern и в во на для с со из по или страница страницу страницы сделай сделать создай создать нужен нужна нужно новый новая дизайн макет'.split(' '));
const RU = [
  ...Object.entries({ лендинг: 'landing', посадочн: 'landing', сайт: 'website landing', дашборд: 'dashboard', панел: 'dashboard admin', админ: 'admin', аналитик: 'analytics', отчет: 'report', онбординг: 'onboarding', регистрац: 'signup onboarding', авторизац: 'login', логин: 'login', мобильн: 'mobile', десктоп: 'desktop', настольн: 'desktop', приложени: 'app', интерфейс: 'ui app', накопител: 'energy', энерг: 'energy', диспетчер: 'operations dispatch', мониторинг: 'monitoring dashboard', конфигуратор: 'configurator interactive', архитектур: 'architecture studio', мастерск: 'atelier craft studio', студи: 'studio', клуб: 'club venue', шахмат: 'chess club', выставк: 'exhibition cultural venue', галере: 'gallery exhibition', театр: 'cultural venue', отел: 'hospitality', бар: 'hospitality venue', кофе: 'coffee cafe', кафе: 'cafe coffee', ресторан: 'restaurant hospitality', меню: 'menu', магазин: 'ecommerce shop store', каталог: 'catalog directory ecommerce', оплат: 'checkout payment', платеж: 'payment checkout billing', инвойс: 'invoice billing receipt', счет: 'invoice billing receipt', чек: 'receipt checkout invoice', тариф: 'pricing', прайс: 'pricing', постер: 'poster', плакат: 'poster', открытк: 'card', визитк: 'card', карточк: 'card', брошюр: 'brochure', печат: 'print', документ: 'document', резюме: 'resume', портфолио: 'portfolio', блог: 'blog', журнал: 'magazine editorial', бренд: 'brand', логотип: 'logo', анкет: 'form survey', форм: 'form', список: 'list table directory', списк: 'list table directory', лент: 'feed timeline list', настройк: 'settings', профил: 'profile', таблиц: 'table', график: 'chart', диаграм: 'diagram chart', бронирован: 'booking', расписан: 'schedule calendar', календар: 'calendar', письм: 'email', рассылк: 'newsletter email', видео: 'video', анимац: 'animation motion', финанс: 'finance fintech', банк: 'banking fintech', крипт: 'crypto', медицин: 'medical health', клиник: 'clinic health', образован: 'education', курс: 'course education', путешеств: 'travel', мероприят: 'event', конференц: 'conference event', чат: 'chat', темн: 'dark', инфограф: 'infographic', систем: 'system', токен: 'tokens', компонент: 'component', библиотек: 'design system component library' }),
  [/^(?:стать[ийеюя]|стате[йя])/, 'article'],
];
const NON_DESIGN_IDS = new Set(['agent-browser', 'x-research', 'hatch-pet', 'pr-feedback-quality-gate', 'dcf-valuation', 'last30days']);
const isExcludedSeed = row => NON_DESIGN_IDS.has(row.id) || row.id.startsWith('orbit-') || String(row.summary || '').startsWith('Templated palette');

const terms = text => String(text ?? '').toLowerCase().replaceAll('ё', 'е').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const singular = word => word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
const matches = (term, word) => word === term || singular(word) === singular(term) || term.length >= 5 && word.startsWith(term);

export function searchCatalog(query, { includeSeeds = false } = {}) {
  const words = terms(query), groups = [], ignored = [], unknown = [];
  for (const word of words) {
    if (STOP.has(word)) ignored.push(word);
    else if (/\p{Script=Cyrillic}/u.test(word)) { const hit = RU.find(([stem]) => stem instanceof RegExp ? stem.test(word) : word.startsWith(stem)); if (hit) groups.push(hit[1].split(' ')); else unknown.push(word); }
    else groups.push([word]);
  }
  const exact = new Set([words.join('-'), words.filter(w => !STOP.has(w)).join('-')]);
  const allRows = catalog().filter(r => includeSeeds || exact.has(r.id) || words.includes(r.id) || !isExcludedSeed(r));
  const rows = allRows.map((row, order) => ({ row, order, fields: [[4, terms(row.id)], [2, terms([row.kind, row.mode, row.platform, row.scenario].join(' '))], [1, terms(row.summary)]] }));
  const idf = new Map(groups.flat().map(t => [t, Math.log((rows.length + 1) / (rows.filter(r => r.fields.some(([, f]) => f.some(w => matches(t, w)))).length + 1)) + 1]));
  const hasMobile = groups.some(g => g.includes('mobile'));
  const hasDesktop = groups.some(g => g.includes('desktop'));
  const ranked = rows.map(r => {
    let covered = 0, score = 0;
    for (const group of groups) { let best = 0; for (const t of group) for (const [weight, f] of r.fields) if (f.some(w => matches(t, w))) best = Math.max(best, weight * idf.get(t)); if (best) { covered++; score += best; } }
    const mobileBonus = hasMobile && !hasDesktop && r.row.platform === 'mobile' ? 8 : 0;
    return { ...r, covered, score: score + mobileBonus + (exact.has(r.row.id) ? 1000 : 0) + (words.includes(r.row.id) ? 100 : 0) };
  }).filter(r => r.covered).sort((a, b) => b.covered - a.covered || b.score - a.score || a.order - b.order);
  const hasTokensCss = r => existsSync(join(skillRoot, r.path, 'tokens.css'));
  const rankedSystems = ranked.filter(r => r.row.kind === 'system' && !isExcludedSeed(r.row) && hasTokensCss(r.row)).map(r => r.row);
  const fallbackSystems = catalog().filter(r => r.kind === 'system' && !isExcludedSeed(r) && hasTokensCss(r) && !rankedSystems.some(s => s.id === r.id));
  const systems = [...rankedSystems, ...fallbackSystems].slice(0, 4);
  const rankedDirections = ranked.filter(r => r.row.kind === 'direction').map(r => r.row);
  const fallbackDirections = catalog().filter(r => r.kind === 'direction' && !rankedDirections.some(d => d.id === r.id));
  const directions = [...rankedDirections, ...fallbackDirections];
  return { groups, ignored, unknown, complete: ranked.filter(r => r.covered === groups.length).length, rows: ranked.slice(0, 8).map(r => r.row), systems, directions };
}

const READABLE = /\.(md|css|html|json|txt|ya?ml|svg|js|mjs|ts|tsx)$/i;
function normalizeSectionPrefix(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  return /^\d+$/.test(raw) ? raw.padStart(2, '0') : raw;
}
function matchSectionFile(files, rawToken) {
  const token = String(rawToken ?? '').trim();
  if (!token || token.includes('/') || token.includes('\\') || token.includes('..')) {
    throw new Error(`Invalid section selector: "${rawToken}". Use numeric prefixes such as 01, 02, 05 or filenames inside sections/.`);
  }
  const normalized = normalizeSectionPrefix(token);
  const exact = files.find(name => name === token || name === `${token}.md`);
  if (exact) return exact;
  return files.find(name => name.startsWith(`${normalized}-`) || name.startsWith(`${token}-`)) ?? null;
}
function listSectionPrefixes(files) {
  return files.map(name => name.match(/^(\d+)-/)?.[1] ?? name);
}
export function libraryResource(path, { root = join(skillRoot, 'library'), referencesRoot = join(skillRoot, 'references'), pick = null } = {}) {
  const raw = String(path ?? '');
  if (!raw.trim() || isAbsolute(raw) || raw.split(/[\\/]/).includes('..')) {
    throw new Error('read --path takes a path inside library/ or references/, such as skills/ID/, design-systems/ID/DESIGN.md, or references/inspection.md.');
  }
  if (raw === 'references' || raw.startsWith('references/')) {
    if (pick !== null && pick !== undefined) {
      throw new Error('read --pick is only supported for library/ section directories such as skills/ID/sections/.');
    }
    const rel = raw.startsWith('references/') ? raw.slice('references/'.length) : '';
    if (!rel.trim() || rel.includes('\\') || rel.endsWith('/')) {
      throw new Error('read --path references/... takes a canonical .md file inside references/, such as references/inspection.md.');
    }
    const refBase = realpathSync(referencesRoot);
    let real;
    try { real = realpathSync(join(refBase, rel)); } catch { throw new Error('No such reference file: ' + raw); }
    if (real === refBase || !real.startsWith(refBase + sep)) throw new Error('Reference path resolves outside references/: ' + raw);
    if (statSync(real).isDirectory()) throw new Error('read --path references/... takes a canonical .md file inside references/, such as references/inspection.md.');
    if (!/\.md$/i.test(real)) throw new Error('Not a readable reference markdown file: ' + raw);
    const pages = splitText(read(real));
    const label = 'references/' + relative(refBase, real).replaceAll('\\', '/');
    return { label, pages: pages.length ? pages : [''] };
  }
  const label = raw.replace(/^library\//, '');
  if (!label.trim() || isAbsolute(label) || label.split(/[\\/]/).includes('..')) throw new Error('read --path takes a path inside library/, such as skills/ID/ or design-systems/ID/DESIGN.md.');
  const base = realpathSync(root); let real;
  try { real = realpathSync(join(base, label)); } catch { throw new Error('No such library path: ' + label); }
  if (real === base) throw new Error('Search with catalog --query instead of listing the whole library.');
  if (!real.startsWith(base + sep)) throw new Error('Library path resolves outside library/: ' + label);
  if (pick !== null && pick !== undefined) {
    if (!statSync(real).isDirectory()) throw new Error('read --pick requires a directory path such as skills/ID/sections/.');
    const tokens = (Array.isArray(pick) ? pick : String(pick).split(',')).map(s => String(s ?? '').trim()).filter(Boolean);
    if (!tokens.length) throw new Error('read --pick requires a comma-separated list of section prefixes, e.g. --pick 01,02,05,15.');
    const directFiles = [];
    for (const name of readdirSync(real).sort()) {
      let target; try { target = realpathSync(join(real, name)); } catch { continue; }
      if (!target.startsWith(base + sep)) continue;
      if (!statSync(target).isDirectory() && READABLE.test(name)) directFiles.push({ name, target, rel: relative(base, join(real, name)).replaceAll('\\', '/') });
    }
    const fileNames = directFiles.map(f => f.name);
    const byName = new Map(directFiles.map(f => [f.name, f]));
    const picked = [];
    const seen = new Set();
    if (tokens.length === 1 && tokens[0].toLowerCase() === 'all') {
      for (const f of directFiles) { seen.add(f.name); picked.push(f); }
    } else {
      for (const tok of tokens) {
        const hit = matchSectionFile(fileNames, tok);
        if (!hit) {
          throw new Error(`No file matching "${tok}" in ${label}. Available: ${listSectionPrefixes(fileNames).join(', ')}`);
        }
        if (!seen.has(hit)) { seen.add(hit); picked.push(byName.get(hit)); }
      }
    }
    if (!picked.length) throw new Error(`No readable files in ${label}.`);
    const combined = picked.map(f => `=== ${f.rel} ===\n${read(f.target).trimEnd()}\n`).join('\n');
    const pages = Buffer.byteLength(combined) <= PICK_BATCH_LIMIT_BYTES ? [combined] : splitText(combined, PAGE_BYTES);
    return { label, pages, picked: picked.map(f => f.rel) };
  }
  if (statSync(real).isDirectory()) {
    const files = [], seen = new Set();
    const walk = dir => {
      if (seen.has(dir)) return; seen.add(dir);
      for (const name of readdirSync(dir).sort()) {
        let target; try { target = realpathSync(join(dir, name)); } catch { continue; }
        if (!target.startsWith(base + sep)) continue;
        if (statSync(target).isDirectory()) walk(target); else if (READABLE.test(name)) files.push(relative(base, join(dir, name)) + ' (' + statSync(target).size + ' bytes)');
      }
    };
    walk(real);
    return { label, pages: splitText(`Directory ${label}: ${files.length} readable file(s). Read one with read --path FILE --page N (or batch sections with read --path ${label.endsWith('/') ? label : label + '/'} --pick 01,02).\n` + files.join('\n') + '\n') };
  }
  if (real === join(base, 'catalog.tsv')) throw new Error('Search the catalog with catalog --query WORDS.');
  if (!READABLE.test(real)) throw new Error('Not a readable text resource: ' + label);
  const pages = splitText(read(real));
  return { label, pages: pages.length ? pages : [''] };
}

function entry(id) {
  const row = catalog().find(r => r.kind === 'skill' && r.id === id);
  if (!row) throw new Error('Select a skill entry id from the catalog, not a guessed path.');
  return row;
}

export function parseCraftRequires(md) {
  if (!md.startsWith('---\n')) return [];
  const end = md.indexOf('\n---', 4);
  if (end < 0) return [];
  const lines = md.slice(4, end).split('\n');
  const parents = [];
  let inCraft = false, inRequires = false, reqIndent = -1;
  const out = [];
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indent = line.search(/\S/);
    const trimmed = line.trim();
    if (inRequires) {
      if (indent > reqIndent && trimmed.startsWith('-')) {
        const val = trimmed.slice(1).trim().replace(/^['"]|['"]$/g, '');
        if (val) out.push(val);
        continue;
      }
      if (indent <= reqIndent) inRequires = false;
    }
    if (!trimmed.startsWith('-')) {
      while (parents.length && parents[parents.length - 1].indent >= indent) parents.pop();
      inCraft = parents.length > 0 && parents[parents.length - 1].key === 'craft';
    }
    if (trimmed === 'craft:') {
      parents.push({ indent, key: 'craft' });
      inCraft = true;
      continue;
    }
    if (inCraft && trimmed.startsWith('requires:')) {
      const rest = trimmed.slice('requires:'.length).trim();
      if (rest.startsWith('[') && rest.endsWith(']')) {
        return rest.slice(1, -1).split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
      }
      if (!rest) {
        inRequires = true;
        reqIndent = indent;
      }
      continue;
    }
    const keyMatch = trimmed.match(/^([A-Za-z0-9_-]+):\s*(?:[|>][-+]?)?$/);
    if (keyMatch) {
      parents.push({ indent, key: keyMatch[1] });
      inCraft = keyMatch[1] === 'craft';
    }
  }
  return out;
}

export function parseCoreSections(md) {
  if (!md.startsWith('---\n') && !md.startsWith('---\r\n')) return [];
  const end = md.indexOf('\n---', 4);
  if (end < 0) return [];
  const lines = md.slice(4, end).split(/\r?\n/);
  const parents = [];
  let inCraft = false, inCore = false, coreIndent = -1;
  const out = [];
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indent = line.search(/\S/);
    const trimmed = line.trim();
    if (inCore) {
      if (indent > coreIndent && trimmed.startsWith('-')) {
        const val = normalizeSectionPrefix(trimmed.slice(1).trim().replace(/\s+#.*$/, '').replace(/^['"]|['"]$/g, ''));
        if (val) out.push(val);
        continue;
      }
      if (indent <= coreIndent) inCore = false;
    }
    if (!trimmed.startsWith('-')) {
      while (parents.length && parents[parents.length - 1].indent >= indent) parents.pop();
      inCraft = parents.length > 0 && parents[parents.length - 1].key === 'craft';
    }
    if (trimmed === 'craft:') {
      parents.push({ indent, key: 'craft' });
      inCraft = true;
      continue;
    }
    if (inCraft && trimmed.startsWith('core_sections:')) {
      const rest = trimmed.slice('core_sections:'.length).trim();
      const inlineMatch = rest.match(/^\[([\s\S]*)\](?:\s*#.*)?$/);
      if (inlineMatch) {
        return [...new Set(inlineMatch[1].split(',').map(s => normalizeSectionPrefix(s.trim().replace(/^['"]|['"]$/g, ''))).filter(Boolean))];
      }
      if (!rest || rest.startsWith('#')) {
        inCore = true;
        coreIndent = indent;
      }
      continue;
    }
    const keyMatch = trimmed.match(/^([A-Za-z0-9_-]+):\s*(?:[|>][-+]?)?$/);
    if (keyMatch) {
      parents.push({ indent, key: keyMatch[1] });
      inCraft = keyMatch[1] === 'craft';
    }
  }
  return [...new Set(out)];
}

export function sectionsForEntry(row, entrySections = undefined, { root = skillRoot, warnings = null } = {}) {
  const entryDirRel = dirname(row.path);
  const sectionsDir = join(root, entryDirRel, 'sections');
  const hasSections = existsSync(sectionsDir) && statSync(sectionsDir).isDirectory();
  if (!hasSections) {
    if (entrySections !== undefined && entrySections !== null) {
      if (Array.isArray(warnings)) {
        warnings.push(`entrySections ignored for "${row.id}" (not a split skill; ENTRY.md is delivered whole).`);
      }
    }
    return [];
  }
  const files = readdirSync(sectionsDir).filter(n => n.endsWith('.md')).sort();
  if (!files.length) return [];
  const totalBytes = files.reduce((sum, name) => sum + statSync(join(sectionsDir, name)).size, 0);

  if (entrySections === 'all') {
    return files.map(name => `${entryDirRel}/sections/${name}`);
  }
  if (entrySections === undefined || entrySections === null) {
    if (totalBytes <= SPLIT_AUTO_ALL_BYTES) {
      return files.map(name => `${entryDirRel}/sections/${name}`);
    }
    const core = parseCoreSections(read(join(root, row.path)));
    if (core.length) {
      const picked = [], seen = new Set();
      for (const prefix of core) {
        const hit = matchSectionFile(files, prefix);
        if (hit && !seen.has(hit)) { seen.add(hit); picked.push(`${entryDirRel}/sections/${hit}`); }
      }
      if (picked.length) return picked;
    }
    // Defensive fallback if a large split entry has no core_sections declared: never deliver an empty shell.
    const picked = [];
    let acc = 0;
    for (const name of files) {
      const sz = statSync(join(sectionsDir, name)).size;
      if (picked.length && acc + sz > SPLIT_AUTO_ALL_BYTES) break;
      picked.push(`${entryDirRel}/sections/${name}`);
      acc += sz;
    }
    return picked;
  }
  if (entrySections === 'core') {
    const core = parseCoreSections(read(join(root, row.path)));
    if (!core.length) return sectionsForEntry(row, undefined, { root });
    const picked = [], seen = new Set();
    for (const prefix of core) {
      const hit = matchSectionFile(files, prefix);
      if (hit && !seen.has(hit)) { seen.add(hit); picked.push(`${entryDirRel}/sections/${hit}`); }
    }
    return picked;
  }
  if (Array.isArray(entrySections)) {
    if (!entrySections.length) {
      throw new Error('entrySections must be "core", "all", or a non-empty array of section prefixes (e.g. ["01","02"]).');
    }
    const picked = [], seen = new Set();
    for (const tok of entrySections) {
      if (typeof tok !== 'string' && typeof tok !== 'number') {
        throw new Error('entrySections items must be section prefix strings such as "01" or "12".');
      }
      const hit = matchSectionFile(files, tok);
      if (!hit) {
        throw new Error(`Unknown section "${tok}" in ${entryDirRel}/sections/. Available: ${listSectionPrefixes(files).join(', ')}`);
      }
      if (!seen.has(hit)) { seen.add(hit); picked.push(`${entryDirRel}/sections/${hit}`); }
    }
    return picked;
  }
  throw new Error('entrySections must be "core", "all", or a non-empty array of section prefixes (e.g. ["01","02"]).');
}

function entryNeedsConventions(entryMd) {
  const body = entryMd.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const trimmed = body.replace(/^\n+/, '');
  const hasAdaptation = /^> \*\*craft-design adaptation\b/.test(trimmed);
  if (/\bcraft\s+(?:tools|media|brand|export|live-artifacts)\b|\$CRAFT_|\{\{project_id\}\}|<question-form>|Live Artifact|preview iframe|in-app Browser|injected DESIGN\.md/i.test(body)) {
    return true;
  }
  return !hasAdaptation && /\bDESIGN\.md\b/.test(body);
}

function craftFilesForEntry(row, regime = null) {
  let names = (row.craft || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!names.length) {
    try { names = parseCraftRequires(read(join(skillRoot, row.path))); } catch {}
  }
  let existing = names.filter(n => existsSync(join(skillRoot, 'library/craft', n + '.md')));
  if ((regime === 'editorial' || regime === 'publication') && !MOTION_OR_APP_SKILLS.has(row.id)) {
    existing = existing.filter(n => n !== 'animation-discipline');
  }
  if (regime === 'editorial') {
    existing = existing.filter(n => n !== 'laws-of-ux');
  }
  const usePublicationHierarchy =
    regime === 'publication' ||
    (regime !== 'instrument' && (PUBLICATION_SKILLS.has(row.id) || existing.includes('typography-hierarchy-editorial')));
  // Keep auto-injected craft lean so the studio charter drives creative direction;
  // deep optical/spatial craft docs (composition, color, typography, typography-hierarchy,
  // laws-of-ux) remain available on demand via `read --path craft/<name>.md` or when
  // explicitly required by the selected entry.
  const coreCraft = usePublicationHierarchy
    ? ['anti-ai-slop', 'typography-hierarchy-editorial']
    : regime === 'editorial'
      ? ['anti-ai-slop', 'composition']
      : ['anti-ai-slop'];
  let finalNames = [...new Set([...coreCraft, ...existing])];
  if (usePublicationHierarchy) {
    finalNames = finalNames.filter(n => n !== 'typography-hierarchy');
  } else {
    finalNames = finalNames.filter(n => n !== 'typography-hierarchy-editorial');
  }
  return finalNames.map(name => 'library/craft/' + name + '.md');
}

function capabilityMapText() {
  const capLines = capabilities.map(c => `- **${c.id}**: ${c.when} (${c.commands.join(', ') || 'host/library'})`).join('\n');
  return [
    '# craft-design Capability Map',
    '',
    'Know every capability below; select only what the task needs.',
    capLines,
    '',
    'For multi-section pages, check layout rhythm early with `verify.mjs FILE --state STATE --stage sketch --width 1440` (or `--stage calibrate --width 1440,390`), then build remaining sections and run full `verify.mjs`.',
  ].join('\n');
}

function takeChunk(text, maxBytes) {
  if (maxBytes <= 0 || !text) return '';
  let acc = '';
  for (const paragraph of text.match(/[^]*?(?:\n\n|$)/g).filter(Boolean)) {
    if (Buffer.byteLength(acc + paragraph) <= maxBytes) {
      acc += paragraph;
    } else {
      if (!acc) {
        let prefix = '';
        for (const char of paragraph) {
          if (Buffer.byteLength(prefix + char) > maxBytes) break;
          prefix += char;
        }
        const boundary = Math.max(prefix.lastIndexOf('\n'), prefix.lastIndexOf(' '));
        acc = boundary > 0 ? paragraph.slice(0, boundary + 1) : prefix;
      }
      break;
    }
  }
  return acc;
}

export function packSources(sources, limit = PAGE_BYTES) {
  const rawPages = [];
  let buf = '';
  let sourcesInBuf = [];
  const minFill = Math.min(6000, Math.floor(limit / 4));
  for (const [source, text] of sources) {
    const header = `=== ${source} ===\n`;
    const headerBytes = Buffer.byteLength(header);
    const block = header + text;
    const sep = buf ? '\n\n' : '';
    if (Buffer.byteLength(buf + sep + block) <= limit) {
      buf += sep + block;
      sourcesInBuf.push(source);
      continue;
    }
    let rest = text;
    if (buf) {
      const remaining = limit - Buffer.byteLength(buf + sep) - headerBytes;
      const keepIntact = Buffer.byteLength(block) <= limit && remaining < minFill;
      const first = !keepIntact && remaining >= minFill ? takeChunk(rest, remaining) : '';
      if (first) {
        buf += sep + header + first;
        sourcesInBuf.push(source);
        rest = rest.slice(first.length);
      }
      rawPages.push({ source: sourcesInBuf.join('+'), body: buf });
      buf = '';
      sourcesInBuf = [];
    }
    if (!rest) continue;
    const chunks = splitText(rest, Math.max(1000, limit - headerBytes));
    for (let i = 0; i < chunks.length - 1; i++) {
      rawPages.push({ source, body: header + chunks[i] });
    }
    const tail = chunks[chunks.length - 1];
    if (tail !== undefined) {
      buf = header + tail;
      sourcesInBuf = [source];
    }
  }
  if (buf) rawPages.push({ source: sourcesInBuf.join('+'), body: buf });
  const total = rawPages.length;
  return rawPages.map((p, i) => ({ source: p.source, part: i + 1, total, body: p.body }));
}

function refineBriefingText() {
  return [
    '# craft-design Refinement Briefing (--mode refine)',
    '',
    'Use this compact mode for local revisions of an existing artifact without redoing the full design charter. For a new artifact or full redesign, run `begin` without `--mode refine`.',
    '',
    '## Refinement rules',
    '- **Scope discipline & hand-edit preservation:** change only what the user asked for, everywhere it applies, plus direct dependencies (the driving token, interaction states, repeated instances of the same component). Before restyling or rewriting a whole file, read the current artifact carefully and compare against your prior revision: every difference (edited copy, bolding, color, spacing, or deletion) is the user\'s hand edit. Keep or adapt each hand edit, overrule it only where the request explicitly requires it, never silently restore deleted copy, and list any hand edit you touched in your reply. Propose extra improvements in the reply, not in the artifact.',
    '- **Locked visual contract & exact brand values:** preserve existing fonts, palette, density, exact numeric brand values (never snap e.g. 5px to 4/8px) and constraints unless explicitly changed. Keep colors, font families, type sizes, radii and shadows bound to `var(--...)` inside `/* tokens:start */ ... /* tokens:end */` (no raw literals outside the theme; keep `[data-theme="dark"]` / `[data-theme="high-contrast"]` / `.on-dark` scopes consistent).',
    '- **States, contrast & accessibility:** maintain paired hover/focus/active contrast (>= 4.5:1 body, >= 3:1 large text/icons), visible `:focus-visible`, `>= 44x44px` touch targets on `<= 768px` (excluding WCAG 2.5.8 inline text links), and no overlap, clipping or mobile horizontal scroll.',
    '- **Factual integrity:** keep all supplied facts and marked `data-demo` example notes honest; never invent third-party metrics, testimonials or fake image substitutes.',
    '',
    '## Verification & delivery',
    '- After ANY edit, run `verify.mjs <file> --state <state> --width 1440,390` (or the artifact\'s target widths; add `--fit` only for no-scroll frames).',
    '- `errors`, `tokenWarnings` and `unresolvedReviews` (`status: needs-review`) fail with exit 1; non-blocking `advisory` hints do not block `passed` and need no `--resolutions`.',
    '- For confirmed review exceptions, pass `--resolutions FILE` with matching `sourceSha256` and explicit `code`, `selector` (for element-level findings) and `width`. Never weaken checks or hide content to obtain a pass.',
    '- Tiered visual inspection: open `overview-1440.png`, `overview-390.png`, `frame-1440-s1.png`, and `frame-390-s1.png` (plus `overview-dark-*.png` / `overview-tabs.png` if generated), then open `flaggedStrips` from `verify.mjs` and any band that looks suspect on an overview at 1:1. Reconcile facts with the brief and report changed files plus what was verified or left unverified.',
  ].join('\n');
}

function extractDirectionSection(directionsText, id) {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const secMatch = directionsText.match(new RegExp(`^### [^\\n]*\`\\(id:\\s*${escaped}\\)\`[\\s\\S]*?(?=\\n### |\\n## |(?![\\s\\S]))`, 'm'));
  if (!secMatch) return null;
  const compMatch = directionsText.match(/^## (?:Section alternation patterns|Compositional proportions)[\s\S]*/m);
  return compMatch ? `${secMatch[0].trimEnd()}\n\n${compMatch[0].trimEnd()}\n` : `${secMatch[0].trimEnd()}\n`;
}

function readExtraSource(spec) {
  if (spec.startsWith('library/directions.md#')) {
    const id = spec.slice('library/directions.md#'.length);
    const full = read(join(skillRoot, 'library/directions.md'));
    const extracted = extractDirectionSection(full, id);
    return extracted ?? full;
  }
  return read(join(skillRoot, spec));
}

export function curriculum(extra = [], { mode = 'full' } = {}) {
  if (mode === 'refine') {
    const refineSources = [['refine-briefing', refineBriefingText()]];
    const pages = packSources(refineSources, PAGE_BYTES);
    return {
      edition: hash(JSON.stringify(['refine', read(join(skillRoot, 'SKILL.md')), refineSources])),
      baseCount: pages.length,
      pages,
    };
  }
  const baseSources = [
    ['capability-map', capabilityMapText()],
    ['references/charter.md', read(join(skillRoot, 'references/charter.md'))],
    ['references/charter-craft.md', read(join(skillRoot, 'references/charter-craft.md'))],
  ];
  const baseNames = new Set(baseSources.map(([name]) => name));
  const basePages = packSources(baseSources, PAGE_BYTES);
  const extraFiles = extra
    .filter((s, i, a) => a.indexOf(s) === i && !baseNames.has(s))
    .map(p => [p, readExtraSource(p)]);
  const detailPages = extraFiles.length ? packSources(extraFiles, PAGE_BYTES) : [];
  const pages = [...basePages, ...detailPages];
  return {
    edition: hash(JSON.stringify([read(join(skillRoot, 'SKILL.md')), baseSources, extraFiles])),
    baseCount: basePages.length,
    pages,
  };
}

export function loadState(path) {
  const state = JSON.parse(read(path));
  const mode = state.mode === 'refine' ? 'refine' : 'full';
  const expectedExtra = mode === 'refine' ? [] : (state.plan ? validatePlan(state.plan) : []);
  if (state.schema !== 1 || !Array.isArray(state.extra) || JSON.stringify(state.extra) !== JSON.stringify(expectedExtra)) {
    throw new Error('Invalid guide state. Start a new state file.');
  }
  const guide = curriculum(state.extra, { mode });
  if (state.edition !== guide.edition) throw new Error('Instructions changed. Start a new state file and reconsider the route; old receipts are not valid.');
  if (!Number.isInteger(state.acknowledged) || state.acknowledged < 0 || state.acknowledged > guide.pages.length) throw new Error('Invalid guide position.');
  return { state, guide };
}

function save(path, state, initial = false) {
  state.updatedAt = new Date().toISOString();
  state.events ??= [];
  state.events.push({ at: state.updatedAt, phase: state.phase, acknowledged: state.acknowledged });
  mkdirSync(dirname(path), { recursive: true });
  if (initial) writeFileSync(path, JSON.stringify(state, null, 2) + '\n', { flag: 'wx' });
  else { const tmp = path + '.' + randomUUID() + '.tmp'; writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { flag: 'wx' }); renameSync(tmp, path); }
}

export function validatePlan(plan, { warnings = null } = {}) {
  if (!plan || !['direct', 'reference', 'generated'].includes(plan.visualPath)) throw new Error('visualPath must be direct, reference or generated.');
  if (plan.regime !== undefined && plan.regime !== null) {
    if (typeof plan.regime !== 'string' || !VALID_REGIMES.includes(plan.regime)) {
      throw new Error(`regime must be ${VALID_REGIMES.join(', ')} (got ${JSON.stringify(plan.regime)}).`);
    }
  }
  for (const kind of ['generation', 'viewing']) {
    const v = plan.tools?.[kind];
    if (!v || !['available', 'unavailable', 'unknown'].includes(v.status) || typeof v.evidence !== 'string' || !v.evidence.trim()) {
      throw new Error(`tools.${kind} needs status and observed evidence; unknown is allowed but not a claim of absence.`);
    }
    if (v.status === 'unavailable') {
      const ev = v.evidence.trim();
      const notNeededOnly = /^(?:не\s+нужн[аоы]?|не\s+требуется|не\s+используется|not\s+needed|unnecessary|not\s+required)$/i.test(ev);
      const mentionsNotNeeded = /(?:не\s+нужн[аоы]?|не\s+требуется|не\s+используется|без\s+необходимости|not\s+needed|unnecessary|not\s+required)/i.test(ev);
      const hasAbsenceFact = /(?:отсутств|нет\s+инструмент|нет\s+доступа|не\s+обнаруж|не\s+доступ|не\s+установл|не\s+подключ|отключ|missing|not\s+available|no\s+tool|absent|disabled|unavailable|not\s+installed|not\s+configured|denied|failed|error)/i.test(ev);
      if (notNeededOnly || (mentionsNotNeeded && !hasAbsenceFact)) {
        throw new Error(`tools.${kind}.status cannot be "unavailable" when evidence only states it is not needed ("${ev}"). Record actual tool status (available/unknown) when choosing visualPath: "direct", and explain skipping in reason.`);
      }
    }
  }
  if (plan.visualPath === 'generated' && ['generation', 'viewing'].some(k => plan.tools[k].status !== 'available')) throw new Error('Generated proposals require both generation and visual inspection.');
  if (plan.visualPath === 'reference' && plan.tools.viewing.status !== 'available') throw new Error('Visual reference transfer requires visual inspection.');
  if (typeof plan.reason !== 'string' || !plan.reason.trim()) throw new Error('Explain the selected visual path in reason.');

  const allIds = capabilities.map(c => c.id);
  let normalizedCaps;
  if (Array.isArray(plan.use)) {
    for (const id of plan.use) {
      if (!allIds.includes(id)) throw new Error(`Unknown capability in use: ${id}`);
    }
    normalizedCaps = {};
    for (const id of allIds) {
      if (plan.capabilities && plan.capabilities[id]) {
        normalizedCaps[id] = plan.capabilities[id];
      } else if (plan.use.includes(id)) {
        normalizedCaps[id] = { choice: 'use', evidence: plan.reason };
      } else {
        normalizedCaps[id] = { choice: 'skip', evidence: 'Not needed for this task scope' };
      }
    }
  } else {
    if (JSON.stringify(Object.keys(plan.capabilities ?? {}).sort()) !== JSON.stringify([...allIds].sort())) {
      throw new Error('Assess every capability exactly once; use the ids from the capability map.');
    }
    normalizedCaps = plan.capabilities;
  }

  for (const c of capabilities) {
    const v = normalizedCaps[c.id];
    if (!['use', 'skip', 'unavailable'].includes(v?.choice) || typeof v.evidence !== 'string' || !v.evidence.trim()) {
      throw new Error(`Capability ${c.id} needs choice (use/skip/unavailable) and a task-specific reason.`);
    }
  }

  const vc = plan.visualContract;
  const isPlaceholder = v => /^(?:tbd|todo|default|standard|none|n\/a|na|placeholder|\.\.\.|-)$/i.test(String(v ?? '').trim());
  if (!vc || !['project-brand', 'library-system', 'custom-spec'].includes(vc.source)) {
    throw new Error('visualContract.source must be project-brand, library-system, or custom-spec.');
  }
  const extra = capabilities.filter(c => normalizedCaps[c.id].choice === 'use').flatMap(c => c.details);
  if (plan.visualPath !== 'direct' || (plan.regime === 'editorial' && plan.tools?.generation?.status === 'available')) {
    extra.push('references/visual-concepts.md');
  }
  if (vc.source === 'library-system') {
    const sysRow = catalog().find(r => r.kind === 'system' && r.id === vc.systemId);
    if (!sysRow) throw new Error(`visualContract.systemId must be a valid system id from catalog.tsv (got ${vc.systemId}).`);
    if (typeof vc.adaptation !== 'string' || vc.adaptation.trim().length < 10 || isPlaceholder(vc.adaptation)) {
      throw new Error('visualContract.adaptation must explain task-specific adaptation (>= 10 chars, no placeholder).');
    }
    for (const fname of ['DESIGN.md', 'tokens.css', 'USAGE.md']) {
      const rel = `library/design-systems/${vc.systemId}/${fname}`;
      if (existsSync(join(skillRoot, rel))) extra.push(rel);
    }
  } else if (vc.source === 'project-brand') {
    if (typeof vc.brandSource !== 'string' || vc.brandSource.trim().length < 3 || isPlaceholder(vc.brandSource)) {
      throw new Error('visualContract.brandSource must name the project brand source/path (>= 3 chars).');
    }
  } else if (vc.source === 'custom-spec') {
    if (typeof vc.palette !== 'string' || vc.palette.trim().length < 16 || isPlaceholder(vc.palette)) {
      throw new Error('visualContract.palette must describe concrete palette/role tokens (>= 16 chars, no placeholder).');
    }
    if (typeof vc.tonalPlan !== 'string' || vc.tonalPlan.trim().length < 16 || isPlaceholder(vc.tonalPlan)) {
      throw new Error('visualContract.tonalPlan must describe the tonal and color hierarchy for the genre and medium (including all-light/monochrome compositions built on whitespace and scale without dark slabs or a second accent) (>= 16 chars).');
    }
    if (typeof vc.typography !== 'string' || vc.typography.trim().length < 12 || isPlaceholder(vc.typography)) {
      throw new Error('visualContract.typography must specify chosen fonts supporting the target script (>= 12 chars).');
    }
    if (typeof vc.inspiredBy === 'string' && vc.inspiredBy.includes('directions.md') && existsSync(join(skillRoot, 'library/directions.md'))) {
      const frag = vc.inspiredBy.match(/directions\.md#([a-z0-9-]+)/i)?.[1];
      if (frag && extractDirectionSection(read(join(skillRoot, 'library/directions.md')), frag)) {
        extra.push(`library/directions.md#${frag}`);
      } else {
        extra.push('library/directions.md');
      }
    }
  }
  if (normalizedCaps.library.choice === 'use') {
    const row = entry(plan.entryId);
    const entryMd = read(join(skillRoot, row.path));
    if (entryNeedsConventions(entryMd)) extra.push('references/conventions.md');
    extra.push(row.path, ...sectionsForEntry(row, plan.entrySections, { warnings }), ...craftFilesForEntry(row, plan.regime ?? null));
  }
  return [...new Set(extra)];
}

export function requireReady(path) {
  const { state, guide } = loadState(path);
  if (state.phase !== 'ready' || state.acknowledged !== guide.pages.length || !state.plan) {
    throw new Error('Guide incomplete: receive and acknowledge every packet, then decide and read applicable details before implementation/verification.');
  }
  validatePlan(state.plan);
  return state;
}

export function packetFilePath(statePath) {
  return join(dirname(resolve(statePath)), PACKET_FILENAME);
}

function writePacketFile(statePath, content) {
  const target = packetFilePath(statePath);
  const dir = dirname(target);
  mkdirSync(dir, { recursive: true });
  const realDir = realpathSync(dir);
  let existing = null;
  try { existing = lstatSync(target); } catch (err) { if (err?.code !== 'ENOENT') throw err; }
  if (existing) {
    if (existing.isSymbolicLink()) {
      throw new Error(`Refusing to write packet file through symlink: ${target}`);
    }
    if (!existing.isFile() || existing.nlink > 1) {
      throw new Error(`Refusing to overwrite non-file or hardlinked packet target: ${target}`);
    }
  }
  const tmp = join(realDir, `.craft-guide-packet.${randomUUID()}.tmp`);
  const payload = content.endsWith('\n') ? content : content + '\n';
  writeFileSync(tmp, payload, { flag: 'wx', mode: 0o600 });
  try {
    let recheck = null;
    try { recheck = lstatSync(target); } catch (err) { if (err?.code !== 'ENOENT') throw err; }
    if (recheck && (recheck.isSymbolicLink() || !recheck.isFile() || recheck.nlink > 1)) {
      throw new Error(`Refusing to overwrite symlink, hardlink, or non-file packet target: ${target}`);
    }
    renameSync(tmp, join(realDir, PACKET_FILENAME));
  } catch (err) {
    try { unlinkSync(tmp); } catch {}
    throw err;
  }
  return target;
}

function writeManagedPacketFile(content, label = '') {
  const dir = statelessPacketDirectory();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dirStat = lstatSync(dir);
  if (!isSecureManagedStat(dirStat, { isDir: true })) {
    throw new Error(`Refusing to write stateless packet into symlink, foreign, or group/world-accessible directory: ${dir}`);
  }
  const realDir = realpathSync(dir);
  const payload = content.endsWith('\n') ? content : content + '\n';
  const filename = `packet-${hash(`${label}\n${payload}`).slice(0, 16)}.md`;
  const target = join(dir, filename);
  const realTarget = join(realDir, filename);
  let existing = null;
  try { existing = lstatSync(realTarget); } catch (err) { if (err?.code !== 'ENOENT') throw err; }
  if (existing && !isSecureManagedStat(existing)) {
    throw new Error(`Refusing to overwrite symlink, hardlink, foreign, or group/world-accessible stateless packet: ${target}`);
  }
  const tmp = join(realDir, `.packet-${randomUUID()}.tmp`);
  writeFileSync(tmp, payload, { flag: 'wx', mode: 0o600 });
  try {
    let recheck = null;
    try { recheck = lstatSync(realTarget); } catch (err) { if (err?.code !== 'ENOENT') throw err; }
    if (recheck && !isSecureManagedStat(recheck)) {
      throw new Error(`Refusing to overwrite symlink, hardlink, foreign, or group/world-accessible stateless packet: ${target}`);
    }
    renameSync(tmp, realTarget);
  } catch (err) {
    try { unlinkSync(tmp); } catch {}
    throw err;
  }
  return target;
}

function removePacketFile(statePath) {
  if (!statePath) return;
  const target = packetFilePath(statePath);
  try {
    const st = lstatSync(target);
    if (st.isFile()) unlinkSync(target);
  } catch {}
}

function packetNotice(packetPath) {
  return `[Packet file: ${packetPath} — if your runner truncated stdout, read this full file via read_file before running the next command]`;
}

function truncateUtf8(text, maxBytes) {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text;
  let out = '';
  for (const ch of text) {
    if (Buffer.byteLength(out + ch, 'utf8') > Math.max(0, maxBytes - 3)) break;
    out += ch;
  }
  return out + '...';
}

function formatCompactCard({ header, prefix = '', packetPath, fullBytes, sources = [], nextLine = null, hasReceipt = false }) {
  const topLines = [header];
  if (prefix) topLines.push(prefix);
  topLines.push(`Packet file: ${packetPath} (${fullBytes} bytes)`);
  topLines.push(
    hasReceipt
      ? 'Read the full packet file via read_file (or cat on shell-only hosts) before continuing; the acknowledgement token is at the end of that file.'
      : 'Read the full packet file via read_file (or cat on shell-only hosts) for the complete content.'
  );

  const bottomLines = [];
  if (nextLine) bottomLines.push(nextLine);

  const uniqueSources = [...new Set(sources.filter(Boolean))];
  const baseText = [...topLines, ...bottomLines].join('\n');
  if (!uniqueSources.length || Buffer.byteLength(baseText, 'utf8') >= COMPACT_CARD_MAX_BYTES - 48) {
    return Buffer.byteLength(baseText, 'utf8') <= COMPACT_CARD_MAX_BYTES
      ? baseText
      : truncateUtf8(baseText, COMPACT_CARD_MAX_BYTES);
  }

  const fixedBytes = Buffer.byteLength([...topLines, `Sources (${uniqueSources.length}):`, ...bottomLines].join('\n'), 'utf8');
  const reserveOverflow = Buffer.byteLength('\n- ... (+999 more; see packet file)', 'utf8');
  const sourceLines = [`Sources (${uniqueSources.length}):`];
  let used = fixedBytes;
  for (let idx = 0; idx < uniqueSources.length; idx++) {
    const line = `- ${uniqueSources[idx]}`;
    const remainingAfter = uniqueSources.length - idx - 1;
    const needed = Buffer.byteLength('\n' + line, 'utf8') + (remainingAfter > 0 ? reserveOverflow : 0);
    if (used + needed > COMPACT_CARD_MAX_BYTES) {
      sourceLines.push(`- ... (+${uniqueSources.length - idx} more; see packet file)`);
      break;
    }
    sourceLines.push(line);
    used += Buffer.byteLength('\n' + line, 'utf8');
  }
  const rendered = [...topLines, ...sourceLines, ...bottomLines].join('\n');
  return Buffer.byteLength(rendered, 'utf8') <= COMPACT_CARD_MAX_BYTES
    ? rendered
    : truncateUtf8(rendered, COMPACT_CARD_MAX_BYTES);
}

function resolvePacketMode(inlineFlag, packetFileFlag, savedMode = null) {
  if (inlineFlag && packetFileFlag) throw new Error('Cannot combine --inline and --packet-file.');
  if (inlineFlag) return 'inline';
  if (packetFileFlag) return 'packet-file';
  if (['auto', 'packet-file', 'inline'].includes(savedMode)) return savedMode;
  return 'auto';
}

function readSavedPacketMode(statePath) {
  if (!statePath || !existsSync(statePath)) return null;
  try {
    const parsed = JSON.parse(read(statePath));
    return ['auto', 'packet-file', 'inline'].includes(parsed?.packetMode) ? parsed.packetMode : null;
  } catch {
    return null;
  }
}

function modeFlagsFor(packetMode) {
  if (packetMode === 'packet-file') return ['--packet-file'];
  if (packetMode === 'inline') return ['--inline'];
  return [];
}

function emitPacket({ statePath = null, packetMode = 'auto', fullText, header, prefix = '', sources = [], nextLine = null, hasReceipt = false, clearStale = false, statelessLabel = '' }) {
  const fullBytes = Buffer.byteLength(fullText, 'utf8');
  if (packetMode === 'inline') {
    if (statePath && fullBytes > PACKET_STDOUT_THRESHOLD) {
      const packetPath = writePacketFile(statePath, fullText);
      const notice = packetNotice(packetPath);
      const parts = [notice];
      if (prefix) parts.push(prefix);
      parts.push(fullText);
      parts.push(notice);
      console.log(parts.join('\n'));
      return;
    }
    if (clearStale && statePath) removePacketFile(statePath);
    console.log(prefix ? `${prefix}\n${fullText}` : fullText);
    return;
  }

  const useCompactCard = packetMode === 'packet-file' || fullBytes > PACKET_STDOUT_THRESHOLD;
  if (!useCompactCard) {
    if (clearStale && statePath) removePacketFile(statePath);
    console.log(prefix ? `${prefix}\n${fullText}` : fullText);
    return;
  }

  const packetPath = statePath
    ? writePacketFile(statePath, fullText)
    : writeManagedPacketFile(fullText, statelessLabel || header);
  console.log(formatCompactCard({ header, prefix, packetPath, fullBytes, sources, nextLine, hasReceipt }));
}

function choosePrompt(path, packetMode = 'auto') {
  const mFlags = modeFlagsFor(packetMode);
  const stateFlags = path ? ['--state', path] : [];
  const decideCmd = guideCommand('decide', '--state', path, '--json', 'JSON', ...mFlags);
  return 'BASE COMPLETE. Before authoring: inspect actual tools and select the route. Save plan JSON: {"regime":"editorial|instrument|publication","visualPath":"generated|reference|direct","reason":"why for this task","tools":{"generation":{"status":"available|unavailable|unknown","evidence":"observed tool or discovery result"},"viewing":{"status":"available|unavailable|unknown","evidence":"observed viewer"}},"visualContract":{"source":"library-system|project-brand|custom-spec",...},"entryId":"catalog id when using library","use":["library","tokens","inspection","preview"]}.\nRegimes: editorial (brands/events/venues/clubs/studios/launches — choose generated for bespoke photography/illustration when imagery leads, reference for real local assets, or direct for typography/poster/graphic/live-interactive openings), instrument (dashboards/consoles/tools/design-systems — typically "direct"), publication (essays/reports/print). Optional entrySections applies only to split skills (ignored with a note on whole entries).\nvisualContract modes: library-system -> {"source":"library-system","systemId":"...","adaptation":"..."}; custom-spec -> {"source":"custom-spec","palette":"...","tonalPlan":"...","typography":"..."}; project-brand -> {"source":"project-brand","brandSource":"..."}. Derive custom-spec colors, typography, and layout freshly from the brief (avoid canned templates).\nIds: ' + capabilities.map(c => c.id).join(', ') + '\nSelect with ' + guideCommand('catalog', '--query', 'WORDS', ...stateFlags) + ' (ranked, also lists design systems), ' + guideCommand('entry', '--id', 'ID', ...stateFlags) + ' (skill or direction id) and ' + guideCommand('read', '--path', 'skills/ID/', ...stateFlags) + ' (or design-systems/ID/; batch split sections with read --path skills/ID/sections/ --pick 01,02). Then ' + decideCmd + ' (or --plan PLAN.json).';
}

function readyOutput(state, statePath = null) {
  const stateFlags = statePath ? ['--state', statePath] : [];
  const visualHint = 'then run verify.mjs with this state and open overview-1440.png, overview-390.png, frame-1440-s1.png, frame-390-s1.png (plus overview-dark-*.png / overview-tabs.png if generated) and any flaggedStrips at 1:1.';
  if (state.mode === 'refine') {
    return 'READY. Delivered: compact refinement and verification briefing (--mode refine). Keep the locked direction and theme bindings; edit in place, ' + visualHint;
  }
  const usesLibrary = state.plan?.capabilities?.library ? state.plan.capabilities.library.choice === 'use' : Boolean(state.plan?.use?.includes('library'));
  const row = usesLibrary && state.plan?.entryId ? entry(state.plan.entryId) : null;
  const folder = row && dirname(row.path).replace(/^library\//, '') + '/';
  const secPrefix = row ? dirname(row.path) + '/sections/' : null;
  const deliveredSecs = secPrefix ? (state.extra ?? []).filter(p => p.startsWith(secPrefix)).map(p => p.slice(secPrefix.length).match(/^(\d+)-/)?.[1] ?? p.slice(secPrefix.length)) : [];
  const hasSectionsDir = row && existsSync(join(skillRoot, dirname(row.path), 'sections'));
  const sysId = state.plan?.visualContract?.source === 'library-system' ? state.plan.visualContract.systemId : null;
  const sysFiles = sysId ? ['DESIGN.md', 'tokens.css', 'USAGE.md'].filter(f => existsSync(join(skillRoot, `library/design-systems/${sysId}/${f}`))) : [];
  return 'READY. Delivered and acknowledged: core briefing, capability map, and targeted detail packets' + (row ? `, plus ${row.path}${deliveredSecs.length ? ` (sections: ${deliveredSecs.join(', ')})` : ''} and its craft files` : '') + (sysId ? `, plus design-system ${sysId} (${sysFiles.join(', ') || 'DESIGN.md, tokens.css'})` : '') + '. Route recorded. Not delivered automatically: ' + (row ? `the other files of ${folder} (remaining sections, references, templates, examples)` : 'unselected library sections/examples') + (sysId ? '' : ' and external brand files') + '. Read those the task needs before authoring' + (row ? '; ' + guideCommand('read', '--path', folder, ...stateFlags) + ' lists the entry files' + (hasSectionsDir ? ' (or batch extra sections with ' + guideCommand('read', '--path', folder + 'sections/', '--pick', '01,02', ...stateFlags) + ')' : '') : '') + '. Build within scope, ' + visualHint;
}

const formatCatalogRow = r => `${r.kind} ${r.id} ${[r.mode, r.platform, r.scenario].filter(Boolean).join('/')}: ${r.summary.slice(0, r.kind === 'direction' ? 120 : 110)}`;

function formatAllDirections() {
  const dirs = catalog().filter(r => r.kind === 'direction');
  if (!dirs.length) return '';
  return 'Directions (all available — use in visualContract.inspiredBy):\n' + dirs.map(formatCatalogRow).join('\n');
}

function formatCatalog(query, includeSeeds = false, statePath = null) {
  const result = searchCatalog(query, { includeSeeds });
  if (!result.groups.length) {
    throw new Error('No searchable word in the query' + (result.unknown.length ? ' (unmapped: ' + result.unknown.join(', ') + ')' : '') + '. Use English catalog words such as landing, dashboard, mobile, onboarding, poster, report, or an id.');
  }
  const stateFlags = statePath ? ['--state', statePath] : [];
  const note = [result.ignored.length ? 'ignored: ' + result.ignored.join(', ') : '', result.unknown.length ? 'unmapped: ' + result.unknown.join(', ') : ''].filter(Boolean).join('; ');
  const sysSection = result.systems?.length ? '\n\nDesign systems (use in visualContract.systemId):\n' + result.systems.map(formatCatalogRow).join('\n') : '';
  const dirSection = result.directions?.length ? '\n\nDirections (all available — use in visualContract.inspiredBy):\n' + result.directions.map(formatCatalogRow).join('\n') : '';
  return `Catalog matches for ${result.groups.map(g => g.join('/')).join(' + ')}${note ? ' (' + note + ')' : ''}. ${result.complete ? Math.min(result.complete, 8) + ' shown match every word.' : 'No entry matches every word; partial matches, best first.'}\n` + (result.rows.map(formatCatalogRow).join('\n') || 'No matching entry.') + sysSection + dirSection + `\n\nPreview a skill: ${guideCommand('entry', '--id', 'ID', ...stateFlags)}. List an entry's or system's files: ${guideCommand('read', '--path', 'skills/ID/', ...stateFlags)} or design-systems/ID/.`;
}

const GUIDE_VALUE_FLAGS = new Set(['--state', '--receipt', '--ack-base', '--plan', '--json', '--reason', '--query', '--mode', '--id', '--page', '--path', '--pick']);

export function stripNoGuardFlag(rawArgs) {
  let noGuard = false;
  const cleaned = [];
  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg === '--no-guard') {
      noGuard = true;
      continue;
    }
    cleaned.push(arg);
    if (GUIDE_VALUE_FLAGS.has(arg) && i + 1 < rawArgs.length) {
      cleaned.push(rawArgs[++i]);
    }
  }
  return { noGuard, args: cleaned };
}

export function main(argv) {
  const prevUnguarded = unguarded;
  const stripped = stripNoGuardFlag(argv);
  if (stripped.noGuard) unguarded = true;
  try {
    return runMain(stripped.args);
  } finally {
    unguarded = prevUnguarded;
  }
}

function runMain(argv) {
  const args = [...argv], command = args.shift();
  const take = flag => { const i = args.indexOf(flag); if (i < 0) return null; if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`Missing ${flag} value`); return args.splice(i, 2)[1]; };
  const has = flag => { const i = args.indexOf(flag); if (i < 0) return false; args.splice(i, 1); return true; };

  if (command === '--help' || !command) {
    return console.log('craft-guide.mjs [--no-guard] begin --state FILE [--query WORDS] [--mode full|refine] [--inline | --packet-file]\ncraft-guide.mjs [--no-guard] decide --state FILE [--ack-base RECEIPT] (--json JSON | --plan PLAN.json) [--inline | --packet-file]\ncraft-guide.mjs [--no-guard] next|status --state FILE [--receipt TOKEN] [--inline | --packet-file]\ncraft-guide.mjs [--no-guard] cancel --state FILE --reason TEXT\ncraft-guide.mjs [--no-guard] catalog --query WORDS [--include-seeds] [--state FILE] [--inline | --packet-file] | entry --id ID [--page N] [--state FILE] [--inline | --packet-file] | read --path LIBRARY_PATH [--pick 01,02,...] [--page N] [--state FILE] [--inline | --packet-file]');
  }
  if (command === 'catalog') {
    const query = take('--query'), includeSeeds = has('--include-seeds'), stateArg = take('--state'), usePacketFile = has('--packet-file'), useInline = has('--inline');
    if (usePacketFile && !stateArg) throw new Error('--packet-file requires --state FILE.');
    if (!query?.trim() || args.length) throw new Error("catalog --query 'WORDS': English catalog words or an id; common Russian artifact words are mapped.");
    const statePath = stateArg ? resolveGuidePath(process.cwd(), stateArg) : null;
    const packetMode = resolvePacketMode(useInline, usePacketFile, readSavedPacketMode(statePath));
    const fullText = formatCatalog(query, includeSeeds, statePath);
    const nextCmd = guideCommand('entry', '--id', 'ID', ...(statePath ? ['--state', statePath] : []), ...modeFlagsFor(packetMode));
    emitPacket({
      statePath,
      packetMode,
      fullText,
      header: fullText.split('\n')[0],
      sources: ['library/catalog.tsv'],
      nextLine: `Next: ${nextCmd}`,
      statelessLabel: `catalog:${query}`,
    });
    return;
  }
  if (command === 'entry') {
    const id = take('--id'), number = Number(take('--page') || 1), stateArg = take('--state'), usePacketFile = has('--packet-file'), useInline = has('--inline');
    if (usePacketFile && !stateArg) throw new Error('--packet-file requires --state FILE.');
    if (!id || args.length) throw new Error('entry --id ID [--page N] [--state FILE] [--inline | --packet-file]');
    const statePath = stateArg ? resolveGuidePath(process.cwd(), stateArg) : null;
    const packetMode = resolvePacketMode(useInline, usePacketFile, readSavedPacketMode(statePath));
    const stateFlags = statePath ? ['--state', statePath] : [];
    const mFlags = modeFlagsFor(packetMode);
    const rows = catalog();
    const skillRow = rows.find(r => r.kind === 'skill' && r.id === id);
    if (!skillRow) {
      const dirRow = rows.find(r => r.kind === 'direction' && r.id === id);
      if (dirRow) {
        const directionsText = read(join(skillRoot, 'library/directions.md'));
        const sectionText = extractDirectionSection(directionsText, id);
        if (!sectionText) throw new Error(`Direction section not found in library/directions.md: ${id}`);
        const pages = splitText(sectionText);
        if (!Number.isInteger(number) || number < 1 || number > pages.length) throw new Error('entry --id ID --page N');
        const label = `library/directions.md#${id}`;
        const fullText = `${label} ${number}/${pages.length}\n${pages[number - 1]}\nDirection preview. Reference in decide --json via visualContract.inspiredBy: "directions.md#${id}".`;
        const nextCmd = number < pages.length
          ? guideCommand('entry', '--id', id, '--page', number + 1, ...stateFlags, ...mFlags)
          : guideCommand('decide', ...(statePath ? ['--state', statePath] : ['--state', 'STATE']), '--json', 'JSON', ...mFlags);
        emitPacket({
          statePath,
          packetMode,
          fullText,
          header: `${label} ${number}/${pages.length}`,
          sources: [label],
          nextLine: `Next: ${nextCmd}`,
          statelessLabel: `entry:direction:${id}:${number}`,
        });
        return;
      }
      throw new Error('Select a skill or direction id from the catalog, not a guessed path.');
    }
    const row = skillRow, md = read(join(skillRoot, row.path)), pages = splitText(md);
    if (!Number.isInteger(number) || number < 1 || number > pages.length) throw new Error('entry --id ID --page N');
    const folder = dirname(row.path).replace(/^library\//, '') + '/', split = existsSync(join(skillRoot, dirname(row.path), 'sections'));
    const coreSec = split ? parseCoreSections(md) : [];
    const splitNote = split
      ? ` This ENTRY.md is a split index; decide auto-delivers ${coreSec.length ? `core sections (${coreSec.join(', ')})` : 'its sections'} (override with entrySections in decide --json, or batch-read extra sections with ${guideCommand('read', '--path', folder + 'sections/', '--pick', '01,02', ...stateFlags)}).`
      : '';
    const fullText = `${row.path} ${number}/${pages.length}\n${pages[number - 1]}\nCandidate preview. decide delivers this ENTRY.md${split ? ', its auto-selected sections' : ''} and its catalog craft files.${splitNote} Other references, templates, examples and design-system files are not delivered automatically: read those the task needs. ${guideCommand('read', '--path', folder, ...stateFlags)} lists them.`;
    const nextCmd = number < pages.length
      ? guideCommand('entry', '--id', id, '--page', number + 1, ...stateFlags, ...mFlags)
      : guideCommand('read', '--path', folder, ...stateFlags, ...mFlags);
    emitPacket({
      statePath,
      packetMode,
      fullText,
      header: `${row.path} ${number}/${pages.length}`,
      sources: [row.path],
      nextLine: `Next: ${nextCmd}`,
      statelessLabel: `entry:${id}:${number}`,
    });
    return;
  }
  if (command === 'read') {
    const target = take('--path'), pickRaw = take('--pick'), number = Number(take('--page') || 1), stateArg = take('--state'), usePacketFile = has('--packet-file'), useInline = has('--inline');
    if (usePacketFile && !stateArg) throw new Error('--packet-file requires --state FILE.');
    if (!target || args.length) throw new Error('read --path LIBRARY_PATH [--pick 01,02,...] [--page N] [--state FILE] [--inline | --packet-file]');
    const statePath = stateArg ? resolveGuidePath(process.cwd(), stateArg) : null;
    const packetMode = resolvePacketMode(useInline, usePacketFile, readSavedPacketMode(statePath));
    const mFlags = modeFlagsFor(packetMode);
    const { label, pages, picked } = libraryResource(target, { pick: pickRaw });
    if (!Number.isInteger(number) || number < 1 || number > pages.length) throw new Error(`read --path ${label}${pickRaw ? ' --pick ' + pickRaw : ''} --page 1..${pages.length}`);
    const nextArgs = ['read', '--path', label, ...(pickRaw ? ['--pick', pickRaw] : []), '--page', number + 1, ...(statePath ? ['--state', statePath] : []), ...mFlags];
    const header = `LIBRARY ${label}${pickRaw ? ' [pick=' + pickRaw + ']' : ''} ${number}/${pages.length}`;
    const fullText = `${header}\n${pages[number - 1]}\nEND PAGE ${number}/${pages.length}. ${number < pages.length ? 'Next page: ' + guideCommand(...nextArgs) : 'End of resource.'}`;
    emitPacket({
      statePath,
      packetMode,
      fullText,
      header,
      sources: picked ?? [label],
      nextLine: number < pages.length ? `Next: ${guideCommand(...nextArgs)}` : 'Next: End of resource.',
      statelessLabel: `read:${label}:${pickRaw || ''}:${number}`,
    });
    return;
  }

  const stateArg = take('--state'), receipt = take('--receipt'), ackBase = command === 'decide' ? take('--ack-base') : null, planFile = take('--plan'), inlinePlan = take('--json'), cancelReason = take('--reason'), beginQuery = take('--query'), beginMode = command === 'begin' ? (take('--mode') || 'full') : null, usePacketFile = command === 'cancel' ? false : has('--packet-file'), useInline = command === 'cancel' ? false : has('--inline');
  if (!stateArg || args.length || !['begin', 'next', 'status', 'decide', 'cancel'].includes(command)) throw new Error('Use --help; a state file is required.');
  if (usePacketFile && useInline) throw new Error('Cannot combine --inline and --packet-file.');
  const path = resolveGuidePath(process.cwd(), stateArg); let state, guide, browserPrefix = '', effectiveMode = 'auto';

  if (command === 'begin') {
    if (!['full', 'refine'].includes(beginMode)) throw new Error('Invalid --mode; expected full or refine.');
    effectiveMode = resolvePacketMode(useInline, usePacketFile, 'auto');
    const browser = findBrowser();
    browserPrefix = `Browser: ${browser ? 'detected (' + browser + ')' : 'unavailable'}`;
    if (beginMode === 'refine') {
      guide = curriculum([], { mode: 'refine' });
      const defaultRefinePlan = {
        visualPath: 'direct',
        reason: 'Local refinement of an existing artifact (--mode refine)',
        tools: {
          generation: { status: 'unknown', evidence: 'Not needed for local refinement' },
          viewing: { status: 'available', evidence: 'Host visual inspection and verify.mjs' },
        },
        visualContract: { source: 'project-brand', brandSource: 'existing artifact theme' },
        use: ['tokens', 'delivery'],
      };
      let existingReady = null;
      if (existsSync(path)) {
        try {
          const prev = JSON.parse(read(path));
          if (prev && prev.schema === 1 && prev.phase === 'ready') existingReady = prev;
        } catch {}
        if (!existingReady) throw new Error('Cannot start --mode refine on an existing non-ready or unrelated file; use a new --state path.');
      }
      let plan = defaultRefinePlan;
      if (existingReady?.plan) {
        try { validatePlan(existingReady.plan); plan = existingReady.plan; } catch {}
      }
      if (effectiveMode !== 'packet-file' && Buffer.byteLength(guide.pages[0].body, 'utf8') <= PACKET_STDOUT_THRESHOLD) {
        state = {
          ...(existingReady ?? {}),
          schema: 1,
          mode: 'refine',
          packetMode: effectiveMode,
          edition: guide.edition,
          extra: [],
          acknowledged: guide.pages.length,
          phase: 'ready',
          pending: null,
          beginQuery: beginQuery?.trim() || existingReady?.beginQuery || null,
          ...(unguarded ? { unguarded: true } : {}),
          plan,
        };
        save(path, state, !existingReady);
        removePacketFile(path);
        console.log(browserPrefix);
        const p = guide.pages[0];
        console.log(`CRAFT GUIDE 1/1 | ${p.source} 1/1\n${p.body}\nEND PACKET.\n\n${readyOutput(state, path)}`);
        return;
      }
      state = {
        ...(existingReady ?? {}),
        schema: 1,
        mode: 'refine',
        packetMode: effectiveMode,
        edition: guide.edition,
        extra: [],
        acknowledged: 0,
        phase: 'reading',
        pending: randomUUID(),
        beginQuery: beginQuery?.trim() || existingReady?.beginQuery || null,
        ...(unguarded ? { unguarded: true } : {}),
        plan,
      };
      save(path, state, !existingReady);
    } else {
      guide = curriculum();
      state = { schema: 1, packetMode: effectiveMode, edition: guide.edition, extra: [], acknowledged: 0, phase: 'reading', pending: randomUUID(), beginQuery: beginQuery?.trim() || null, ...(unguarded ? { unguarded: true } : {}), plan: null };
      save(path, state, true);
    }
  } else {
    try { ({ state, guide } = loadState(path)); } catch (error) {
      if (command === 'cancel' && cancelReason?.trim()) {
        removePacketFile(path);
        console.log('CANCELLED. Host guard released; unreadable or absent state left unchanged. No readiness claim.');
        return;
      }
      if (error?.code === 'ENOENT') {
        throw new Error(`State file not found: ${path}. Start preparation with ${guideCommand('begin', '--state', path)}.`);
      }
      throw error;
    }

    if (command === 'cancel') {
      if (!cancelReason?.trim()) throw new Error('cancel needs --reason documenting an explicit task cancellation.');
      state.phase = 'cancelled'; state.pending = null; state.cancelReason = cancelReason; save(path, state);
      removePacketFile(path);
      console.log('CANCELLED. No readiness claim; checks requiring READY remain unavailable.');
      return;
    }

    effectiveMode = resolvePacketMode(useInline, usePacketFile, state.packetMode);
    const explicitModeSwitch = useInline || usePacketFile;

    if (command === 'next') {
      if (state.phase !== 'reading' || !receipt || receipt !== state.pending) throw new Error('Missing/wrong receipt. Read the complete pending packet with status; no progress recorded.');
      if (explicitModeSwitch) state.packetMode = effectiveMode;
      state.acknowledged++;
      state.pending = state.acknowledged < guide.pages.length ? randomUUID() : null;
      if (!state.pending) state.phase = state.plan ? 'ready' : 'choose';
      save(path, state);
    } else if (command === 'decide') {
      if (state.phase === 'reading' && state.acknowledged < guide.baseCount) {
        if (!ackBase || ackBase !== state.pending) {
          throw new Error('Finish base instructions before choosing the route (or pass --ack-base <receipt> from the final base packet).');
        }
        if (state.acknowledged !== guide.baseCount - 1) {
          throw new Error('Finish earlier base packets with next before using --ack-base on the final base packet.');
        }
        state.acknowledged = guide.baseCount;
        state.pending = null;
        state.phase = 'choose';
      } else if (state.phase !== 'choose' || state.acknowledged !== guide.baseCount) {
        throw new Error('Finish base instructions before choosing the route.');
      }
      if (!!planFile === !!inlinePlan) throw new Error('Provide either --plan FILE or --json JSON with visualPath, reason, tools, capabilities or use, and entryId when using the library.');
      const plan = JSON.parse(inlinePlan ?? read(resolveGuidePath(process.cwd(), planFile)));
      if (plan && typeof plan === 'object' && plan.regime === undefined) plan.regime = null;
      const planWarnings = [];
      const extra = validatePlan(plan, { warnings: planWarnings });
      for (const note of planWarnings) console.error('guide note: ' + note);
      state.plan = plan; state.extra = extra;
      if (explicitModeSwitch) state.packetMode = effectiveMode;
      guide = curriculum(extra); state.edition = guide.edition;
      const detailPages = guide.pages.slice(guide.baseCount);
      if (!detailPages.length) {
        state.acknowledged = guide.pages.length;
        state.pending = null;
        state.phase = 'ready';
        save(path, state);
        removePacketFile(path);
        console.log(readyOutput(state, path));
        return;
      }
      const singleDetailBytes = detailPages.length === 1 ? Buffer.byteLength(detailPages[0].body, 'utf8') : Infinity;
      const fastTwoCallFinalize = Boolean(ackBase) && detailPages.length === 1;
      const inlineSingleDetail = detailPages.length === 1 && effectiveMode !== 'packet-file' && (
        fastTwoCallFinalize ? singleDetailBytes <= FAST_DETAIL_INLINE_BYTES : singleDetailBytes <= PACKET_STDOUT_THRESHOLD
      );
      if (inlineSingleDetail) {
        state.acknowledged = guide.pages.length;
        state.pending = null;
        state.phase = 'ready';
        save(path, state);
        removePacketFile(path);
        console.log(detailPages[0].body);
        console.log('\n' + readyOutput(state, path));
        return;
      }
      if (fastTwoCallFinalize) {
        const nextState = {
          ...state,
          acknowledged: guide.pages.length,
          pending: null,
          phase: 'ready',
          detailPacketDelivered: true,
        };
        const fullReadyText = `${detailPages[0].body}\n\n${readyOutput(nextState, path)}`;
        // B7: Write the detail packet file BEFORE committing phase='ready' to state so a write failure never leaves a premature READY state.
        const pFile = writePacketFile(path, fullReadyText);
        Object.assign(state, nextState);
        save(path, state);
        if (effectiveMode === 'inline') {
          console.log(`${packetNotice(pFile)}\n${fullReadyText}\n${packetNotice(pFile)}`);
        } else {
          const totalBytes = Buffer.byteLength(fullReadyText, 'utf8');
          const lines = [
            `READY. | CRAFT GUIDE ${guide.pages.length}/${guide.pages.length} | detail packet delivered`,
            `Packet file: ${pFile} (${totalBytes} bytes)`,
            `Sources: ${detailPages[0].source.split('+').join(', ')}`,
            'Action: Read the full detail packet file above via read_file before writing code; guide is already READY (no extra next call needed).',
          ];
          console.log(lines.join('\n'));
        }
        return;
      }
      state.acknowledged = guide.baseCount;
      state.pending = randomUUID();
      state.phase = 'reading';
      save(path, state);
    }
  }

  const mFlags = modeFlagsFor(effectiveMode);
  if (state.phase === 'reading') {
    const p = guide.pages[state.acknowledged];
    const nextCmd = guideCommand('next', '--state', path, '--receipt', state.pending, ...mFlags);
    const compactNextCmd = guideCommand('next', '--state', path, '--receipt', '<TOKEN_FROM_PACKET_FILE>', ...mFlags);
    const isFinalBase = !state.plan && state.acknowledged === guide.baseCount - 1;
    let routeAddon = '';
    let fastLine = '';
    if (isFinalBase) {
      const addonSections = [];
      let dirsShown = false;
      if (state.beginQuery) {
        try { addonSections.push(formatCatalog(state.beginQuery, false, path)); dirsShown = true; } catch (err) { addonSections.push('Catalog note: ' + err.message); }
      }
      if (!dirsShown) {
        const dirsText = formatAllDirections();
        if (dirsText) addonSections.push(dirsText);
      }
      if (addonSections.length) routeAddon = '\n\n' + addonSections.join('\n\n');
      const fastDecideCmd = guideCommand('decide', '--state', path, '--ack-base', state.pending, '--json', 'JSON', ...mFlags);
      fastLine = `\nFast path (2-call start, skips next): ${fastDecideCmd}`;
    }
    const fullText = `CRAFT GUIDE ${state.acknowledged + 1}/${guide.pages.length} | ${p.source} ${p.part}/${p.total}\n${p.body}${routeAddon}\nEND PACKET. Receipt: ${state.pending}\nNext: ${nextCmd}${fastLine}\nOne packet per tool call.`;
    const compactNextLine = isFinalBase
      ? `Next: ${compactNextCmd}\nFast path: ${guideCommand('decide', '--state', path, '--ack-base', '<TOKEN_FROM_PACKET_FILE>', '--json', 'JSON', ...mFlags)}`
      : `Next: ${compactNextCmd}`;
    emitPacket({
      statePath: path,
      packetMode: effectiveMode,
      fullText,
      header: `CRAFT GUIDE ${state.acknowledged + 1}/${guide.pages.length} | packet ${p.part}/${p.total}`,
      prefix: browserPrefix,
      sources: [...p.source.split('+'), ...(isFinalBase ? [state.beginQuery ? 'catalog-matches' : 'library/directions.md'] : [])],
      nextLine: compactNextLine,
      hasReceipt: true,
      clearStale: true,
    });
  } else if (state.phase === 'choose') {
    const sections = [];
    let directionsShown = false;
    if (state.beginQuery) {
      try { sections.push(formatCatalog(state.beginQuery, false, path)); directionsShown = true; } catch (err) { sections.push('Catalog note: ' + err.message); }
    }
    if (!directionsShown) {
      const dirsText = formatAllDirections();
      if (dirsText) sections.push(dirsText);
    }
    sections.push(choosePrompt(path, effectiveMode));
    const fullText = sections.join('\n\n');
    const decideCmd = guideCommand('decide', '--state', path, '--json', 'JSON', ...mFlags);
    emitPacket({
      statePath: path,
      packetMode: effectiveMode,
      fullText,
      header: 'BASE COMPLETE | choose route',
      sources: [state.beginQuery ? 'catalog-matches' : 'library/directions.md', 'route-prompt'],
      nextLine: `Next: ${decideCmd}`,
      clearStale: true,
    });
  } else if (state.phase === 'cancelled') {
    removePacketFile(path);
    console.log('CANCELLED. No readiness claim; checks requiring READY remain unavailable.');
  } else {
    // B7: Preserve .craft-guide-packet.md when it holds the delivered READY detail packet (fast 2-call file delivery).
    if (!state.detailPacketDelivered) removePacketFile(path);
    console.log(readyOutput(state, path));
  }
}

const isMainEntry = () => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return resolve(process.argv[1]) === fileURLToPath(import.meta.url); }
};
if (isMainEntry()) {
  const { noGuard, args: cliArgs } = stripNoGuardFlag(process.argv.slice(2));
  unguarded = noGuard;
  try { if (cliArgs[0] && cliArgs[0] !== '--help' && !unguarded) consumeInvocation(skillRoot, process.cwd(), cliArgs); main(cliArgs); }
  catch (error) { console.error('guide: ' + error.message); process.exitCode = 2; }
}
