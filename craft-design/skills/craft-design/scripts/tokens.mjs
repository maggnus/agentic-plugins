#!/usr/bin/env node
// Dependency-free theme diagnostics. Node 22+, an installed Chromium browser.
// check HTML [--width 1440,390] [--mode auto|desktop|mobile] [--theme dark|light] [--project-css] [--strict] [--json]
// sync CSS HTML… | extract HTML [--out CSS]
// export HTML|CSS --format css|dtcg|tailwind-v4 [--out FILE] [--project-css]
// import JSON… [--dark JSON[,JSON]] [--map JSON] [--mapped-only] [--prefix name] [--dark-selector SEL] [--out CSS]
// Exit: 0 completed (warnings allowed), 1 strict warnings, 2 input/runtime error,
// 3 static checks completed but no browser available (strict warnings take priority).
// Static analysis covers embedded styles, style attributes and local project CSS.
// Mutation reports observable computed-style changes, not proof of author intent.
// import reads W3C Design Tokens (DTCG), Style Dictionary or plain nested JSON,
// merges the files, resolves {a.b.c} aliases to var() and arithmetic to calc(),
// and writes one theme: a :root registry plus a dark scope. Lost or invalid
// values are errors (exit 2, nothing written), never silent.

import { existsSync, readFileSync, realpathSync, writeFileSync, mkdirSync, readdirSync, renameSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import {
  launchBrowser, findBrowser, exitClean,
  collectLocalAssets, computeSourceDigest,
} from './cdp.mjs';

const START = /^\/\*\s*tokens:start(?:\s+system=([a-z0-9_-]+))?\s*\*\/$/i;
const END = /^\/\*\s*tokens:end\s*\*\/$/i;

function maskCss(text, strings = false, comments) {
  let out = '', quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      out += strings ? ' ' : c;
      if (c === '\\' && i + 1 < text.length) { out += strings ? ' ' : text[i + 1]; i++; }
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") { quote = c; out += strings ? ' ' : c; }
    else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2), length = (end < 0 ? text.length : end + 2) - i;
      comments?.push({ index: i, text: text.slice(i, i + length) });
      out += ' '.repeat(length); i += length - 1;
    } else out += c;
  }
  return out;
}
const refs = value => [...maskCss(value, true).matchAll(/var\(\s*(--[\w-]+)/g)].map(m => m[1]);
const uncomment = text => maskCss(text);
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length;
const entity = text => text.replace(/&(#x[\da-f]+|#\d+|quot|apos|amp|lt|gt);/gi, (all, name) => {
  if (name[0] !== '#') return ({ quot: '"', apos: "'", amp: '&', lt: '<', gt: '>' })[name.toLowerCase()];
  const n = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});

// Extract custom-property names referenced inside JS string/template literals,
// skipping JS comments and prefix decrement operators (e.g. --index).
function extractScriptTokenRefs(js, definitions) {
  const found = [];
  let i = 0;
  const scanString = (content) => {
    for (const m of content.matchAll(/--[\w-]+/g)) {
      if (/\$\{/.test(content.slice(m.index + m[0].length, m.index + m[0].length + 2))) {
        for (const name of definitions.keys()) if (name.startsWith(m[0])) found.push(name);
      } else {
        found.push(m[0]);
      }
    }
  };
  while (i < js.length) {
    const c = js[i], next = js[i + 1];
    if (c === '/' && next === '/') {
      const nl = js.indexOf('\n', i + 2);
      i = nl < 0 ? js.length : nl + 1;
    } else if (c === '/' && next === '*') {
      const end = js.indexOf('*/', i + 2);
      i = end < 0 ? js.length : end + 2;
    } else if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      const start = i + 1;
      i++;
      while (i < js.length) {
        if (js[i] === '\\') { i += 2; continue; }
        if (js[i] === quote) break;
        i++;
      }
      scanString(js.slice(start, i));
      i++;
    } else {
      i++;
    }
  }
  return found;
}

// Find delimiters outside comments, quoted strings, functions and attribute
// selectors. This deliberately stops short of implementing the CSS cascade.
function delimiter(text, from, end, chars) {
  let quote = '', parens = 0, brackets = 0;
  for (let i = from; i < end; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2); i = close < 0 ? end : close + 1; continue;
    }
    if (c === '(') parens++;
    else if (c === ')') parens--;
    else if (c === '[') brackets++;
    else if (c === ']') brackets--;
    else if (!parens && !brackets && chars.includes(c)) return i;
  }
  return end;
}

function htmlParts(html) {
  const styles = [], inline = [], svgColors = [], links = [], scripts = [];
  let i = 0, svg = 0;
  while ((i = html.indexOf('<', i)) >= 0) {
    if (html.startsWith('<!--', i)) { const e = html.indexOf('-->', i + 4); i = e < 0 ? html.length : e + 3; continue; }
    const match = html.slice(i).match(/^<(\/?)([a-z][\w:-]*)\b/i);
    if (!match) { i++; continue; }
    const closing = !!match[1], tag = match[2].toLowerCase();
    const end = delimiter(html, i + match[0].length, html.length, '>');
    if (end === html.length) break;
    if (closing) { if (tag === 'svg') svg = Math.max(0, svg - 1); i = end + 1; continue; }
    if (tag === 'svg') svg++;
    const attrs = [];
    const attrStart = i + match[0].length;
    for (const a of html.slice(attrStart, end).matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
      attrs.push({ name: a[1].toLowerCase(), value: entity(a[2] ?? a[3] ?? a[4] ?? ''), start: attrStart + a.index });
    }
    const attr = name => attrs.find(a => a.name === name)?.value;
    const selector = tag + (attr('id') ? '#' + attr('id') : attr('class') ? '.' + attr('class').trim().split(/\s+/).join('.') : '');
    for (const a of attrs) {
      if (a.name === 'style') inline.push({ ...a, selector: selector + ' [style]', svg: !!svg });
      if (svg && /^(fill|stroke|stop-color|flood-color|lighting-color)$/.test(a.name)) svgColors.push(a);
    }
    if (tag === 'link' && /\bstylesheet\b/i.test(attr('rel') ?? '')) links.push({ start: i, href: attr('href') });
    if (tag === 'style' || tag === 'script' || tag === 'textarea' || tag === 'title') {
      const close = new RegExp(`</${tag}\\s*>`, 'ig'); close.lastIndex = end + 1;
      const found = close.exec(html);
      if (tag === 'style') styles.push({ css: html.slice(end + 1, found?.index ?? html.length), start: end + 1 });
      if (tag === 'script') scripts.push(html.slice(end + 1, found?.index ?? html.length));
      i = found ? close.lastIndex : html.length;
    } else { if (tag === 'svg' && html[end - 1] === '/') svg--; i = end + 1; }
  }
  return { styles, inline, svgColors, links, scripts };
}

function cssMarkerRange(css, baseOffset = 0) {
  const comments = [];
  maskCss(css, false, comments);
  const starts = comments.filter(c => START.test(c.text));
  const ends = comments.filter(c => END.test(c.text));
  if (starts.length !== 1 || ends.length !== 1 || starts[0].index >= ends[0].index) return null;
  const sysMatch = starts[0].text.match(START);
  return {
    start: baseOffset + starts[0].index + starts[0].text.length,
    end: baseOffset + ends[0].index,
    prefix: css.slice(0, starts[0].index),
    marker: baseOffset + starts[0].index,
    systemId: sysMatch?.[1]?.toLowerCase() ?? null,
  };
}

export function themeRange(html, parts = htmlParts(html)) {
  const first = parts.styles[0];
  if (!first) throw new Error('no first <style> with tokens:start / tokens:end markers');
  const range = cssMarkerRange(first.css, first.start);
  if (!range) {
    throw new Error('first <style> must contain exactly one ordered tokens:start / tokens:end pair');
  }
  return range;
}

function declarations(css, offset, selector = '', inline = false) {
  const out = [];
  function walk(from, end, scope, ignored = false) {
    let pos = from;
    while (pos < end) {
      const stop = delimiter(css, pos, end, ';{}');
      const head = uncomment(css.slice(pos, stop)).trim();
      if (css[stop] === '{') {
        // Match this block, including nested selectors and conditional rules.
        let close = stop + 1, depth = 1;
        while (close < end && depth) {
          close = delimiter(css, close, end, '{}');
          if (css[close] === '{') depth++; else if (css[close] === '}') depth--;
          if (depth) close++;
        }
        walk(stop + 1, close, scope ? `${scope} > ${head}` : head,
          ignored || /^@(?:font-face|(?:-\w+-)?keyframes)\b/i.test(head));
        pos = close + 1;
      } else {
        const colon = delimiter(css, pos, stop, ':');
        const prop = uncomment(css.slice(pos, colon)).trim();
        if (colon < stop && /^(?:--[\w-]+|[a-z-]+)$/i.test(prop)) {
          const leading = uncomment(css.slice(pos, colon)).search(/\S/);
          out.push({ prop: prop.startsWith('--') ? prop : prop.toLowerCase(), value: css.slice(colon + 1, stop).trim(),
            start: offset + pos + Math.max(0, leading), selector: scope || (inline ? '[style]' : '(stylesheet)'), ignored });
        }
        pos = stop + 1;
      }
    }
  }
  walk(0, css.length, selector);
  return out;
}

const COLOR_NAMES = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' '));
const COLOR_PROPERTY = /^(?:color|background(?:-.+)?|border(?:-.+)?|outline(?:-.+)?|(?:box|text)-shadow|fill|stroke|stop-color|flood-color|lighting-color|caret-color|accent-color|column-rule(?:-.+)?|text-decoration(?:-.+)?|scrollbar-color|filter)$/;
const STYLE_PROPERTY = /^(?:font-family|font-size|border(?:-(?:top|bottom)-(?:left|right))?-radius|box-shadow)$/;
const NON_COLOR_COMPOSITE_PROP = /^(?:box-shadow|text-shadow|filter|backdrop-filter|background-image)$/;
const RADIUS_PROP = /^border(?:-(?:top|bottom)-(?:left|right))?-radius$/;
const ACHROMATIC_PROP = /^(?:box-shadow|text-shadow|filter)$/;
const GRADIENT_FN = /^(?:repeating-)?(?:linear|radial)-gradient$/i;

function parseCssAlpha(raw) {
  const s = raw.trim();
  if (s.endsWith('%')) {
    const n = Number(s.slice(0, -1));
    return Number.isFinite(n) ? n / 100 : NaN;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function isAchromaticTranslucent(fnCall) {
  const clean = fnCall.trim().replace(/\s+/g, ' ');
  let m = clean.match(/^rgba?\(\s*(0|0%|255|100%)\s*,\s*(0|0%|255|100%)\s*,\s*(0|0%|255|100%)\s*,\s*([+]?(?:\d+(?:\.\d+)?|\.\d+)%?)\s*\)$/i);
  if (m) {
    const black = (m[1] === '0' || m[1] === '0%') && (m[2] === '0' || m[2] === '0%') && (m[3] === '0' || m[3] === '0%');
    const white = (m[1] === '255' || m[1] === '100%') && (m[2] === '255' || m[2] === '100%') && (m[3] === '255' || m[3] === '100%');
    if (!black && !white) return false;
    const a = parseCssAlpha(m[4]);
    return Number.isFinite(a) && a >= 0 && a < 1;
  }
  m = clean.match(/^rgba?\(\s*(0|0%|255|100%)\s+(0|0%|255|100%)\s+(0|0%|255|100%)\s*\/\s*([+]?(?:\d+(?:\.\d+)?|\.\d+)%?)\s*\)$/i);
  if (m) {
    const black = (m[1] === '0' || m[1] === '0%') && (m[2] === '0' || m[2] === '0%') && (m[3] === '0' || m[3] === '0%');
    const white = (m[1] === '255' || m[1] === '100%') && (m[2] === '255' || m[2] === '100%') && (m[3] === '255' || m[3] === '100%');
    if (!black && !white) return false;
    const a = parseCssAlpha(m[4]);
    return Number.isFinite(a) && a >= 0 && a < 1;
  }
  m = clean.match(/^oklch\(\s*(0(?:\.0+)?%?|1(?:\.0+)?|100(?:\.0+)?%)\s+0(?:\.0+)?%?\s+(?:0(?:\.0+)?(?:deg|rad|grad|turn)?|none)\s*\/\s*([+]?(?:\d+(?:\.\d+)?|\.\d+)%?)\s*\)$/i);
  if (m) {
    const a = parseCssAlpha(m[2]);
    return Number.isFinite(a) && a >= 0 && a < 1;
  }
  return false;
}

function colorLiterals(value, prop = '') {
  const cleaned = uncomment(value).replace(/url\((?:[^()"']|"[^"]*"|'[^']*')*\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/gi, ' ');
  const gradientRanges = [];
  for (const gm of cleaned.matchAll(/[-\w]+\s*\(/gi)) {
    const fnName = gm[0].slice(0, -1).trim();
    if (!GRADIENT_FN.test(fnName)) continue;
    const open = cleaned.indexOf('(', gm.index);
    let depth = 1, end = open + 1;
    while (end < cleaned.length && depth) { if (cleaned[end] === '(') depth++; else if (cleaned[end] === ')') depth--; end++; }
    gradientRanges.push([open, end]);
  }
  const found = [];
  for (const m of cleaned.matchAll(/#[\da-f]{3,8}\b|[-\w]+/gi)) {
    const word = m[0].toLowerCase(), rest = cleaned.slice(m.index + word.length);
    if (word[0] === '#' || COLOR_NAMES.has(word)) found.push(word);
    else if (/^(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)$/.test(word) && /^\s*\(/.test(rest)) {
      const open = cleaned.indexOf('(', m.index);
      let depth = 1, end = open + 1;
      while (end < cleaned.length && depth) { if (cleaned[end] === '(') depth++; if (cleaned[end] === ')') depth--; end++; }
      const fullCall = cleaned.slice(m.index, end);
      const allowAchromatic = ACHROMATIC_PROP.test(prop) || gradientRanges.some(([s, e]) => m.index > s && end <= e);
      if (!refs(cleaned.slice(open, end)).length && !(allowAchromatic && isAchromaticTranslucent(fullCall))) found.push(word + '(…)');
    }
  }
  return found;
}

function isPureColorValue(rawValue) {
  const clean = uncomment(rawValue).replace(/!important\s*$/i, '').trim();
  if (!clean) return false;
  if (/^#[\da-f]{3,8}$/i.test(clean)) return true;
  const lower = clean.toLowerCase();
  if (COLOR_NAMES.has(lower) || lower === 'transparent' || lower === 'currentcolor') return true;
  const fnMatch = clean.match(/^(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\s*\(/i);
  if (!fnMatch) return false;
  const open = clean.indexOf('(');
  let depth = 1, end = open + 1;
  while (end < clean.length && depth) {
    if (clean[end] === '(') depth++;
    else if (clean[end] === ')') depth--;
    end++;
  }
  return depth === 0 && end === clean.length;
}

function isCompositeNonColorValue(rawValue) {
  const clean = uncomment(rawValue).replace(/!important\s*$/i, '').trim();
  if (!clean) return false;
  if (/\b(?:linear-gradient|radial-gradient|conic-gradient|repeating-linear-gradient|repeating-radial-gradient|repeating-conic-gradient|url|blur|drop-shadow|brightness|contrast|saturate|grayscale|sepia|hue-rotate|invert)\s*\(/i.test(clean)) {
    return true;
  }
  // Box/text-shadow composite: starts with length offsets (or inset) alongside another value/color.
  if (/^(?:inset\s+)?-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em)?\s+-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em)?\b/i.test(clean)) {
    return true;
  }
  return false;
}

// Token-bearing functions (var/calc/clamp/color-mix/relative colors) may derive
// values. Standalone literal fragments alongside them still bypass the theme,
// except structural pill/circle radii (50% / 9999px) and token-bound box-shadow geometry.
function tokenExpression(value, prop = '') {
  const rawRefs = refs(value);
  let hasAchromatic = false;
  let rest = uncomment(value).replace(/!important\s*$/i, '');
  for (let i = 0; i < rest.length;) {
    const m = rest.slice(i).match(/^[\w-]+\(/);
    if (!m) { i++; continue; }
    const from = i, open = i + m[0].length - 1;
    let depth = 1, end = open + 1;
    while (end < rest.length && depth) { if (rest[end] === '(') depth++; if (rest[end] === ')') depth--; end++; }
    const slice = rest.slice(from, end);
    if (refs(slice).length) {
      rest = rest.slice(0, from) + ' '.repeat(end - from) + rest.slice(end);
      i = end;
    } else if (prop === 'box-shadow' && isAchromaticTranslucent(slice)) {
      hasAchromatic = true;
      rest = rest.slice(0, from) + ' '.repeat(end - from) + rest.slice(end);
      i = end;
    } else {
      i = end;
    }
  }
  if (RADIUS_PROP.test(prop)) {
    rest = rest.replace(/(?:^|(?<=[\s,/]))(?:50%|100%|9999?(?:px|rem))(?=$|[\s,/])/gi, ' ');
  }
  if (prop === 'font-size') {
    rest = rest.replace(/(?:^|(?<=[\s,/]))(?:\d+(?:\.\d+)?|\.\d+)(?:em|%)(?=$|[\s,/])/gi, ' ');
  }
  if (prop === 'box-shadow' && (rawRefs.length > 0 || hasAchromatic)) {
    rest = rest.replace(/\binset\b|(?:^|(?<=[\s,/]))-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em|%)?(?=$|[\s,/])/gi, ' ');
  }
  return !rest.replace(/\b(?:inherit|initial|unset|revert|revert-layer|none|normal|transparent|currentColor)\b|\b0(?:\.0+)?(?:px|rem|em|%)?\b|[\s,/]/gi, '').trim();
}

let libraryScales;
let libraryScalesByName;
function loadLibraryScales() {
  if (libraryScales) return libraryScales;
  const normalize = value => uncomment(value).trim();
  const root = ds => new Map(ds.filter(d => d.selector === ':root' && d.prop.startsWith('--')).map(d => [d.prop, normalize(d.value)]));
  const directory = join(dirname(fileURLToPath(import.meta.url)), '../library/design-systems');
  libraryScales = [];
  libraryScalesByName = new Map();
  if (existsSync(directory)) {
    for (const d of readdirSync(directory, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const file = join(directory, d.name, 'tokens.css');
      if (!existsSync(file)) continue;
      const css = readFileSync(file, 'utf8'), values = root(declarations(css, 0));
      if (values.size) {
        const entry = {
          system: d.name,
          sourceSha256: createHash('sha256').update(css).digest('hex'),
          values,
          tokenMapSha256: createHash('sha256').update(JSON.stringify([...values].sort())).digest('hex'),
        };
        libraryScales.push(entry);
        libraryScalesByName.set(d.name.toLowerCase(), entry);
      }
    }
  }
  return libraryScales;
}

function preservedScale(decls, theme) {
  if (!theme) return null;
  const normalize = value => uncomment(value).trim();
  const root = ds => new Map(ds.filter(d => d.selector === ':root' && d.prop.startsWith('--')).map(d => [d.prop, normalize(d.value)]));
  const scales = loadLibraryScales();
  if (!scales.length) return null;
  const inside = root(decls.filter(d => !d.fromLocalCss && d.start >= theme.start && d.start < theme.end));
  if (!inside.size) return null;

  // 1. Exact unmodified library scale match.
  const exactMatches = scales.filter(scale => [...scale.values].every(([name, value]) => inside.get(name) === value));
  if (exactMatches.length) {
    const best = exactMatches.sort((a, b) => b.values.size - a.values.size)[0];
    const key = JSON.stringify([...best.values].sort());
    return {
      values: best.values,
      matchingSystems: exactMatches.filter(scale => JSON.stringify([...scale.values].sort()) === key).map(scale => scale.system),
      tokenMapSha256: best.tokenMapSha256,
      adapted: false,
    };
  }

  // 2. Explicit system marker /* tokens:start system=<id> */ with adapted brand tokens.
  if (theme.systemId && libraryScalesByName.has(theme.systemId)) {
    const scale = libraryScalesByName.get(theme.systemId);
    let matchedNames = 0;
    for (const name of scale.values.keys()) if (inside.has(name)) matchedNames++;
    if (scale.values.size > 0 && matchedNames / scale.values.size >= 0.4) {
      return {
        values: scale.values,
        matchingSystems: [scale.system],
        tokenMapSha256: scale.tokenMapSha256,
        adapted: true,
        declaredSystem: scale.system,
      };
    }
  }

  // 3. Partial adaptation of a library scale (>= 60% variable-name overlap plus value confirmation).
  const partialMatches = [];
  for (const scale of scales) {
    if (scale.values.size < 8) continue;
    let matchedNames = 0, exactValues = 0;
    for (const [name, value] of scale.values) {
      if (inside.has(name)) {
        matchedNames++;
        if (inside.get(name) === value) exactValues++;
      }
    }
    const nameRatio = matchedNames / scale.values.size;
    if (nameRatio >= 0.6 && exactValues >= 3 && exactValues / scale.values.size >= 0.2) {
      partialMatches.push({ scale, matchedNames, exactValues, nameRatio });
    }
  }
  if (!partialMatches.length) return null;
  partialMatches.sort((a, b) =>
    b.exactValues - a.exactValues ||
    b.matchedNames - a.matchedNames ||
    b.scale.values.size - a.scale.values.size
  );
  const best = partialMatches[0];
  const bestKey = JSON.stringify([...best.scale.values.keys()].sort());
  const tied = partialMatches
    .filter(m => m.exactValues === best.exactValues && m.matchedNames === best.matchedNames && JSON.stringify([...m.scale.values.keys()].sort()) === bestKey)
    .map(m => m.scale.system);
  return {
    values: best.scale.values,
    matchingSystems: tied,
    tokenMapSha256: best.scale.tokenMapSha256,
    adapted: true,
  };
}

function pureReferences(value) {
  // A var() anywhere does not make the other shorthand slots or arithmetic
  // constants token-bound. Be conservative when examining coincident values.
  let rest = value, from;
  while ((from = rest.indexOf('var(')) >= 0) {
    let end = from + 4, depth = 1;
    for (; end < rest.length && depth; end++) { if (rest[end] === '(') depth++; else if (rest[end] === ')') depth--; }
    if (depth) return false;
    rest = rest.slice(0, from) + rest.slice(end);
  }
  return !rest.replace(/\b(?:inherit|initial|unset|revert|revert-layer|none|normal|transparent|currentColor)\b|\b0(?:\.0+)?(?:px|rem|em|%)?\b|[\s,/]/gi, '').trim();
}

export function inspectHtml(html, options = {}) {
  const { sourceFile = null, baseDir = sourceFile ? dirname(resolve(sourceFile)) : null, projectCss = false } = options;
  const parts = htmlParts(html), warnings = [];
  const warn = (code, message, start = 0, selector = '', severity = undefined) => warnings.push({ code, ...(severity ? { severity } : {}), message, line: lineAt(html, start), selector });

  // Discover local relative CSS files when inspecting a file on disk.
  const localCssFiles = [];
  const localHrefSet = new Set();
  if (sourceFile) {
    const assets = collectLocalAssets(sourceFile, html, { projectCss });
    for (const cssFile of assets.cssFiles) {
      localCssFiles.push(cssFile);
      localHrefSet.add(cssFile.href);
    }
  } else if (baseDir) {
    const syntheticSource = join(baseDir, '__inline__.html');
    const assets = collectLocalAssets(syntheticSource, html, { projectCss });
    for (const cssFile of assets.cssFiles) {
      localCssFiles.push(cssFile);
      localHrefSet.add(cssFile.href);
    }
  }

  const localCssDecls = [];
  let localThemeFile = null;
  let localThemeRange = null;
  for (const cssFile of localCssFiles) {
    const fileRange = cssMarkerRange(cssFile.content, 0);
    if (fileRange && !localThemeRange) {
      localThemeRange = fileRange;
      localThemeFile = cssFile.relPath;
    }
    const parsed = declarations(cssFile.content, 0).map(d => ({
      ...d,
      fromLocalCss: true,
      cssFile: cssFile.relPath,
      inLocalTheme: Boolean(fileRange && d.start >= fileRange.start && d.start < fileRange.end),
    }));
    localCssDecls.push(...parsed);
  }
  const localRootVars = localCssDecls.filter(d => !d.ignored && d.prop.startsWith('--') && /(^|[\s>,]):root\b/.test(d.selector));

  let theme = null;
  let projectCssTheme = false;
  try {
    theme = themeRange(html, parts);
    if (theme.prefix.trim()) warn('theme-position', 'theme must begin the first <style>', theme.marker);
  } catch (err) {
    if (localThemeRange || localRootVars.length > 0) {
      projectCssTheme = true;
    } else {
      warn('theme-markers', err.message);
    }
  }

  const htmlDecls = parts.styles.flatMap(s => declarations(s.css, s.start));
  for (const s of parts.inline) htmlDecls.push(...declarations(s.value, s.start, s.selector, true).map(d => ({ ...d, start: s.start, svg: s.svg })));
  const decls = [...htmlDecls, ...localCssDecls];

  const definitions = new Map(), htmlDefinitions = new Map(), used = new Set(), decorative = new Set();
  for (const d of decls) {
    if (d.prop.startsWith('--')) {
      if (!definitions.has(d.prop)) definitions.set(d.prop, d);
      if (!d.fromLocalCss && !htmlDefinitions.has(d.prop)) htmlDefinitions.set(d.prop, d);
    }
    const uses = refs(d.value);
    uses.forEach(name => used.add(name));
    if (STYLE_PROPERTY.test(d.prop) || COLOR_PROPERTY.test(d.prop)) uses.forEach(name => decorative.add(name));
  }
  for (const a of parts.svgColors) for (const name of refs(a.value)) {
    used.add(name);
    if (!definitions.has(name)) warn('undefined-token', `${name} is not declared in this HTML`, a.start, 'svg [' + a.name + ']');
  }
  // Scripts may set tokens by name, including built names such as `--flora-${c}`.
  for (const js of parts.scripts) {
    for (const name of extractScriptTokenRefs(js, definitions)) used.add(name);
  }
  // Follow local aliases, including forward references, without treating every
  // geometric custom property (such as --columns: 3) as a design value.
  for (let previous = -1; previous !== decorative.size;) {
    previous = decorative.size;
    for (const d of decls) if (decorative.has(d.prop)) refs(d.value).forEach(name => decorative.add(name));
  }
  let svgCount = parts.svgColors.reduce((sum, a) => sum + colorLiterals(a.value).length, 0);
  for (const d of htmlDecls) {
    if (d.ignored) continue;
    for (const name of new Set(refs(d.value))) if (!definitions.has(name)) warn('undefined-token', `${name} is not declared in this HTML`, d.start, d.selector);
    if (theme && d.start >= theme.start && d.start < theme.end) continue;
    const colors = COLOR_PROPERTY.test(d.prop) || d.prop.startsWith('--') ? colorLiterals(d.value, d.prop) : [];
    if (d.svg) svgCount += colors.length;
    else if (colors.length) warn('literal', `${d.prop}: literal color ${[...new Set(colors)].join(', ')}`, d.start, d.selector);
    if ((STYLE_PROPERTY.test(d.prop) || decorative.has(d.prop)) && !tokenExpression(d.value, d.prop) && !colors.length) {
      warn('literal', `${d.prop}: decorative value outside the theme (${d.value})`, d.start, d.selector);
    }
    if (/^font$/.test(d.prop) && !tokenExpression(d.value, d.prop)) warn('literal', 'font shorthand contains values outside the theme', d.start, d.selector);
  }
  // Alias cycles make every token in the chain invalid at computed-value time.
  const state = new Map();
  const visit = (name, trail) => {
    if (state.get(name) === 'done') return;
    if (state.get(name) === 'open') {
      const d = definitions.get(name);
      warn('token-cycle', `alias cycle ${[...trail.slice(trail.indexOf(name)), name].join(' → ')}`, d.fromLocalCss ? 0 : d.start, d.selector);
      return;
    }
    state.set(name, 'open');
    for (const ref of refs(definitions.get(name)?.value ?? '')) if (definitions.has(ref)) visit(ref, [...trail, name]);
    state.set(name, 'done');
  };
  for (const name of definitions.keys()) visit(name, []);

  const scale = preservedScale(decls, theme), exceptions = [];
  const preserved = theme
    ? [...htmlDefinitions].filter(([name, d]) => !used.has(name) && scale?.values.has(name) && d.start >= theme.start && d.start < theme.end)
    : [];
  if (preserved.length) {
    exceptions.push({
      code: 'preserved-system-scale',
      matchingSystems: scale.matchingSystems,
      tokenMapSha256: scale.tokenMapSha256,
      ...(scale.adapted ? { adapted: true } : {}),
      ...(scale.declaredSystem ? { declaredSystem: scale.declaredSystem } : {}),
      tokens: preserved.map(([name]) => name),
    });
  }
  const preservedNames = new Set(preserved.map(([name]) => name));
  const localOnlyUnused = [...definitions].filter(([name, d]) => d.fromLocalCss && !htmlDefinitions.has(name) && !used.has(name));
  if (localOnlyUnused.length) {
    exceptions.push({
      code: 'project-css-registry',
      files: localCssFiles.map(f => f.relPath),
      ...(localThemeFile ? { themeFile: localThemeFile } : {}),
      tokens: localOnlyUnused.map(([name]) => name),
    });
  }
  const unused = [...htmlDefinitions].filter(([name]) => !used.has(name) && !preservedNames.has(name));
  if (unused.length) warn('unused-token', `${unused.length} token(s) declared but never referenced by var(): ${unused.slice(0, 40).map(([name]) => name).join(', ')}${unused.length > 40 ? `, … ${unused.length - 40} more` : ''}`, unused[0][1].start, unused[0][1].selector);
  if (svgCount) warn('svg-colors', `${svgCount} literal color occurrence(s) in SVG illustrations; review as one group`, parts.svgColors[0]?.start ?? 0, 'svg', 'advisory');

  const isAllowedFontStylesheet = href => {
    if (!href || typeof href !== 'string') return false;
    let u;
    try { u = new URL(href); } catch { return false; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    let segments;
    try { segments = u.pathname.split('/').map(s => decodeURIComponent(s)); } catch { return false; }
    if (segments.some((s, i) => (i > 0 && s === '') || s === '.' || s === '..')) return false;
    if (u.hostname === 'fonts.googleapis.com' && (u.pathname === '/css' || u.pathname === '/css2' || u.pathname === '/icon')) return true;
    if (u.hostname === 'api.fontshare.com' && u.pathname === '/v2/css') return true;
    if (u.hostname === 'use.typekit.net' && /^\/[a-z0-9_-]+\.css$/i.test(u.pathname)) return true;
    if (u.hostname === 'cdn.jsdelivr.net' && /^\/npm\/@fontsource(?:-variable)?\/[a-z0-9._-]+\/[a-z0-9._-]+\.css$/i.test(u.pathname)) return true;
    return false;
  };
  for (const link of parts.links) {
    const href = link.href ?? '';
    if (isAllowedFontStylesheet(href)) continue;
    if (localHrefSet.has(href)) continue;
    warn('external-css', `linked CSS is not statically inspected: ${href || '(no href)'}`, link.start);
  }

  const htmlRegistry = theme ? htmlDecls.filter(d => d.start >= theme.start && d.start < theme.end && d.prop.startsWith('--') && /(^|[\s>,]):root\b/.test(d.selector)) : [];
  const localRegistry = localThemeRange
    ? localCssDecls.filter(d => d.inLocalTheme && d.prop.startsWith('--') && /(^|[\s>,]):root\b/.test(d.selector))
    : localRootVars;
  const registry = [...htmlRegistry, ...localRegistry];
  if (theme && !htmlRegistry.length && !localRegistry.length) warn('theme-registry', 'no :root token registry between the theme markers', theme.start);

  const usedByStyle = new Set();
  for (const d of decls) if (!d.ignored && !d.prop.startsWith('--')) refs(d.value).forEach(n => usedByStyle.add(n));
  for (const a of parts.svgColors) refs(a.value).forEach(n => usedByStyle.add(n));
  for (const js of parts.scripts) {
    for (const name of extractScriptTokenRefs(js, definitions)) usedByStyle.add(name);
  }
  for (let prev = -1; prev !== usedByStyle.size;) {
    prev = usedByStyle.size;
    for (const d of decls) if (!d.ignored && d.prop.startsWith('--') && usedByStyle.has(d.prop)) refs(d.value).forEach(n => usedByStyle.add(n));
  }
  const tokens = [...new Set(registry.map(d => d.prop))].filter(name => usedByStyle.has(name));

  const classifyProp = prop => {
    if (NON_COLOR_COMPOSITE_PROP.test(prop)) return null;
    if (prop === 'font-family') return 'font';
    if (prop === 'font-size' || prop === 'line-height') return 'text';
    if (prop === 'font-weight') return 'weight';
    if (prop === 'letter-spacing' || prop === 'word-spacing') return 'tracking';
    if (prop === 'opacity') return 'opacity';
    if (RADIUS_PROP.test(prop)) return 'radius';
    if (/^(?:padding|margin|gap|row-gap|column-gap|inset|top|right|bottom|left|width|min-width|max-width|height|min-height|max-height)(?:-|$)/.test(prop)) return 'space';
    if (COLOR_PROPERTY.test(prop)) return 'color';
    return null;
  };
  const aliasDeps = new Map();
  for (const d of decls) {
    if (d.ignored || !d.prop.startsWith('--')) continue;
    const set = aliasDeps.get(d.prop) ?? new Set();
    for (const ref of refs(d.value)) set.add(ref);
    aliasDeps.set(d.prop, set);
  }
  const usageCounts = new Map();
  const addUsage = (token, kind) => {
    const queue = [token], seen = new Set();
    while (queue.length) {
      const cur = queue.shift();
      if (seen.has(cur)) continue;
      seen.add(cur);
      const counts = usageCounts.get(cur) ?? new Map();
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      usageCounts.set(cur, counts);
      for (const dep of aliasDeps.get(cur) ?? []) queue.push(dep);
    }
  };
  for (const d of decls) {
    if (d.ignored || d.prop.startsWith('--')) continue;
    if (d.prop === 'font') {
      for (const ref of refs(d.value)) { addUsage(ref, 'text'); addUsage(ref, 'font'); addUsage(ref, 'weight'); }
      continue;
    }
    const kind = classifyProp(d.prop);
    if (kind) for (const ref of refs(d.value)) addUsage(ref, kind);
  }
  for (const a of parts.svgColors) for (const ref of refs(a.value)) addUsage(ref, 'color');

  const inferKindFromValue = (rawValue, candidateKinds) => {
    const clean = uncomment(rawValue).trim();
    if (!clean || isCompositeNonColorValue(clean)) return null;
    if (isPureColorValue(clean)) return 'color';
    if (/["']/.test(clean) || /(?:^|,)\s*(?:sans-serif|serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace|cursive|fantasy)\b/i.test(clean)) return 'font';
    if (/^(?:[1-9]00|bold|normal|lighter|bolder)$/i.test(clean) && candidateKinds.has('weight')) return 'weight';
    if (/\d(?:\.\d+)?(?:px|rem|em|vw|vh|vmin|vmax|ch|ex|%)\b|\b(?:clamp|min|max|calc)\s*\(/i.test(clean)) {
      if (candidateKinds.has('radius') && !candidateKinds.has('text') && !candidateKinds.has('space')) return 'radius';
      if (candidateKinds.has('text') && !candidateKinds.has('radius') && !candidateKinds.has('space')) return 'text';
      if (candidateKinds.has('space') && !candidateKinds.has('radius') && !candidateKinds.has('text')) return 'space';
      return null;
    }
    return null;
  };
  const tokenKinds = {};
  for (const name of tokens) {
    const rawDef = definitions.get(name)?.value ?? '';
    if (isCompositeNonColorValue(rawDef)) {
      tokenKinds[name] = null;
      continue;
    }
    const counts = usageCounts.get(name);
    if (counts && counts.size === 1) {
      tokenKinds[name] = [...counts.keys()][0];
      continue;
    }
    const candidateKinds = new Set(counts ? counts.keys() : []);
    const fromVal = inferKindFromValue(rawDef, candidateKinds);
    if (fromVal && (!candidateKinds.size || candidateKinds.has(fromVal))) {
      tokenKinds[name] = fromVal;
      continue;
    }
    if (counts && counts.size > 0) {
      const priority = ['color', 'font', 'text', 'weight', 'tracking', 'opacity', 'radius', 'space'];
      tokenKinds[name] = [...counts.entries()].sort((a, b) => b[1] - a[1] || priority.indexOf(a[0]) - priority.indexOf(b[0]))[0][0];
    } else {
      tokenKinds[name] = fromVal ?? null;
    }
  }
  // A component variable with a copied literal is not a second semantic token.
  // Only theme definitions (including local contrast scopes inside tokens:start..end)
  // and aliases whose every definition derives from them earn the same-value exemption.
  // Literal shadowing outside the theme revokes it.
  const registryNames = new Set(registry.map(d => d.prop)), semantic = new Set();
  const inThemeDef = d => d.fromLocalCss
    ? (localThemeRange ? d.inLocalTheme : true)
    : Boolean(theme && d.start >= theme.start && d.start < theme.end);
  const unwrapAtRuleSelector = sel => {
    let s = String(sel ?? '').trim();
    while (s.startsWith('@')) {
      const idx = s.indexOf(' > ');
      if (idx < 0) return '';
      s = s.slice(idx + 3).trim();
    }
    return s;
  };
  const isGlobalThemeSelector = sel => {
    const s = sel.trim().replace(/\s+/g, ' ');
    return /^(?::root|:host|html)$/i.test(s)
      || /^(?:(?::root|html)\s*)?\[data-theme(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\]]+))?\]$/i.test(s);
  };
  const localScopeMap = new Map();
  const localScopeTokenNames = new Set();
  for (const d of decls) {
    if (d.ignored || !d.prop.startsWith('--') || !inThemeDef(d)) continue;
    const rawSel = unwrapAtRuleSelector(d.selector);
    if (!rawSel || rawSel === '(stylesheet)' || rawSel === '[style]') continue;
    for (const part of splitCssList(rawSel)) {
      const s = part.trim().replace(/\s+/g, ' ');
      if (!s || isGlobalThemeSelector(s)) continue;
      const set = localScopeMap.get(s) ?? new Set();
      set.add(d.prop);
      localScopeMap.set(s, set);
      localScopeTokenNames.add(d.prop);
    }
  }
  const localThemeScopes = [...localScopeMap.entries()].map(([selector, set]) => ({ selector, tokens: [...set] }));
  const themeDeclaredNames = new Set([...registryNames, ...localScopeTokenNames]);
  for (let previous = -1; previous !== semantic.size;) {
    previous = semantic.size;
    for (const name of definitions.keys()) {
      const ds = decls.filter(d => d.prop === name);
      if (ds.every(d => {
        const dependencies = refs(d.value);
        return dependencies.length
          ? ((themeDeclaredNames.has(name) && inThemeDef(d)) || pureReferences(d.value)) && dependencies.every(ref => semantic.has(ref))
          : themeDeclaredNames.has(name) && inThemeDef(d);
      })) semantic.add(name);
    }
  }
  const localCssByUrl = {};
  for (const f of localCssFiles) {
    const realHref = pathToFileURL(f.path).href;
    localCssByUrl[realHref] = f.content;
    if (f.logicalPath && f.logicalPath !== f.path) {
      const logicalHref = pathToFileURL(f.logicalPath).href;
      if (logicalHref !== realHref) localCssByUrl[logicalHref] = f.content;
    }
  }
  return {
    warnings,
    tokens,
    tokenKinds,
    exceptions,
    semanticTokens: [...semantic],
    localThemeScopes,
    localCssFiles: localCssFiles.map(f => f.relPath),
    localCssByUrl,
    projectCssTheme,
  };
}

// Serialized into the page, so keep this function self-contained.
async function mutateTheme(tokens, semanticTokens, pureReferences, tokenKinds = {}, localCssByUrl = {}, localThemeScopes = []) {
  const semantic = new Set(semanticTokens);
  const root = document.documentElement, original = root.getAttribute('style');
  const freeze = document.createElement('style');
  freeze.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}';
  document.head.append(freeze);
  const probe = document.createElement('span');
  probe.style.cssText = 'position:fixed;left:-10000px;visibility:hidden;pointer-events:none';
  root.append(probe);
  const elements = [...document.querySelectorAll('body,body *')].filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  const pseudoTargets = [];
  for (const el of elements) {
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo);
      if (ps.content && ps.content !== 'none' && ps.content !== 'normal' && ps.display !== 'none' && ps.visibility !== 'hidden') {
        pseudoTargets.push({ el, pseudo });
      }
    }
  }
  // Conservative applicability evidence, not a cascade engine. A matched rule
  // remains a consumer even when overridden: that is precisely a broken binding
  // mutation must detect. Unknown rules/selectors keep the warning, never waive it.
  const uses = value => [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map(m => m[1]);
  const aliases = new Map(), consumers = [], hiddenStateConsumers = [], interactiveConsumers = [], authored = new WeakMap();
  let applicabilityKnown = true;
  const applicabilityLimits = new Set();
  const visibleConsumer = el => el.getClientRects().length > 0 || [...el.querySelectorAll('*')].some(child => child.getClientRects().length > 0);
  const revealSelectors = new Set();
  const hiddenCandidates = [];
  const interactiveCandidates = [];

  const INTERACTIVE_PSEUDO = /:(?:hover|focus-visible|focus-within|focus|active|disabled|enabled|checked|indeterminate|user-invalid|user-valid|invalid|valid|visited|target|placeholder-shown|autofill|open|read-only|read-write|required|optional|in-range|out-of-range)(?![\w-])/i;
  const DYNAMIC_STATE_SELECTOR = /\[\s*(?:data-(?!craft-id(?:\s*[~|^$*]?=|\s*\]))[a-z0-9_-]+|aria-(?!(?:label(?:ledby)?|describedby|controls|roledescription|owns|flowto|details|keyshortcuts)(?:\s*[~|^$*]?=|\s*\]))[a-z0-9-]+)(?:\s*[~|^$*]?=\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\]]*))?(?:\s+[is])?\s*\]|\.(?:is|has)-[a-z0-9_-]+(?![\w-])/i;
  const DEFERRED_PSEUDO_EL = /::(?:placeholder|selection|backdrop|file-selector-button)(?![\w-])/i;
  const DEFERRED_MEDIA = /\b(?:print|prefers-reduced-motion|prefers-contrast|forced-colors|min-width|max-width|width|min-height|max-height|orientation|aspect-ratio)\b/i;

  const splitSelectors = (text, keepEmpty = false) => {
    const out = [];
    let cur = '', quote = '', parens = 0, brackets = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '\\' && i + 1 < text.length) { cur += c + text[++i]; continue; }
      if (quote) { cur += c; if (c === quote) quote = ''; continue; }
      if (c === '"' || c === "'") { quote = c; cur += c; continue; }
      if (c === '(') parens++;
      else if (c === ')') parens = Math.max(0, parens - 1);
      else if (c === '[') brackets++;
      else if (c === ']') brackets = Math.max(0, brackets - 1);
      else if (c === ',' && !parens && !brackets) {
        if (keepEmpty || cur.trim()) out.push(cur.trim());
        cur = '';
        continue;
      }
      cur += c;
    }
    if (keepEmpty || cur.trim()) out.push(cur.trim());
    return out;
  };

  const cleanFunctionalPseudos = text => {
    let out = '';
    for (let i = 0; i < text.length; ) {
      const rest = text.slice(i);
      const m = rest.match(/^:(?:is|where|not|has)\(/i);
      if (!m) {
        out += text[i++];
        continue;
      }
      const prefix = m[0];
      let j = i + prefix.length;
      let depth = 1, quote = '';
      while (j < text.length && depth > 0) {
        const c = text[j];
        if (c === '\\' && j + 1 < text.length) { j += 2; continue; }
        if (quote) { if (c === quote) quote = ''; j++; continue; }
        if (c === '"' || c === "'") { quote = c; j++; continue; }
        if (c === '(') depth++;
        else if (c === ')') depth--;
        j++;
      }
      if (depth !== 0) {
        out += text.slice(i);
        break;
      }
      const inner = text.slice(i + prefix.length, j - 1);
      const cleanedInner = cleanFunctionalPseudos(inner);
      const lowerPrefix = prefix.toLowerCase();
      const isHas = lowerPrefix === ':has(';
      const isIsOrWhere = lowerPrefix === ':is(' || lowerPrefix === ':where(';
      const rawItems = splitSelectors(cleanedInner, true);
      const hasEmptiedBranch = isIsOrWhere && rawItems.some(item => {
        const t = item.trim();
        return !t || /^[>+~\s]+$/.test(t);
      });
      if (!hasEmptiedBranch) {
        const items = rawItems
          .map(item => {
            let t = item.trim();
            if (!t || /^[>+~\s]+$/.test(t)) return '';
            if (!isHas) t = t.replace(/^\s*[>+~]\s*/, '');
            t = t
              .replace(/\s*([>+~])\s*$/, ' $1 *')
              .replace(/\s*([>+~])\s*(?=[>+~])/g, ' $1 * ')
              .replace(/\s+/g, ' ')
              .trim();
            return /^[>+~\s]+$/.test(t) ? '' : t;
          })
          .filter(Boolean);
        if (items.length) out += prefix + items.join(', ') + ')';
      }
      i = j;
    }
    return out;
  };

  const stripDynamicBase = part => {
    let s = part
      .replace(/::[a-z-]+/gi, '')
      .replace(new RegExp(INTERACTIVE_PSEUDO.source, 'gi'), '')
      .replace(new RegExp(DYNAMIC_STATE_SELECTOR.source, 'gi'), '');
    s = cleanFunctionalPseudos(s);
    s = s
      .replace(/^\s*[>+~]\s*/, '')
      .replace(/\s*([>+~])\s*$/, ' $1 *')
      .replace(/\s*([>+~])\s*(?=[>+~])/g, ' $1 * ')
      .replace(/\s+/g, ' ')
      .trim();
    return s || '*';
  };

  const hasNegatedDynamic = sel => {
    for (let i = 0; i < sel.length; i++) {
      const m = sel.slice(i).match(/^:not\(/i);
      if (!m) continue;
      let j = i + m[0].length, depth = 1, quote = '';
      while (j < sel.length && depth > 0) {
        const c = sel[j];
        if (c === '\\' && j + 1 < sel.length) { j += 2; continue; }
        if (quote) { if (c === quote) quote = ''; j++; continue; }
        if (c === '"' || c === "'") { quote = c; j++; continue; }
        if (c === '(') depth++;
        else if (c === ')') depth--;
        j++;
      }
      if (depth === 0) {
        const inner = sel.slice(i + m[0].length, j - 1);
        if (DYNAMIC_STATE_SELECTOR.test(inner) || INTERACTIVE_PSEUDO.test(inner)) return true;
      }
      i = j - 1;
    }
    return false;
  };

  const collectRevealSelectors = (rule, deferredMedia) => {
    const displayVal = rule.style.getPropertyValue('display').trim().toLowerCase();
    const hasRevealDisplay = Boolean(displayVal && displayVal !== 'none');
    for (const part of splitSelectors(rule.selectorText)) {
      if (/::[a-z-]+\s*$/i.test(part)) continue;
      const isDynamic = DYNAMIC_STATE_SELECTOR.test(part) || INTERACTIVE_PSEUDO.test(part);
      let reveals = false;
      if (isDynamic && hasRevealDisplay) {
        reveals = true;
      } else if (isDynamic && displayVal === 'none' && hasNegatedDynamic(part)) {
        reveals = true;
      } else if (displayVal === 'none' && /:empty(?![\w-])/i.test(part)) {
        reveals = true;
      } else if (deferredMedia && hasRevealDisplay) {
        reveals = true;
      }
      if (!reveals) continue;
      const base = stripDynamicBase(part.replace(/:empty(?![\w-])/gi, ''));
      if (base && base !== '*') revealSelectors.add(base);
    }
  };

  const collectDeferredStyle = style => {
    let hasProperty = false;
    for (const prop of style) {
      const dependencies = uses(style.getPropertyValue(prop));
      if (prop.startsWith('--')) {
        if (dependencies.length) aliases.set(prop, [...(aliases.get(prop) ?? []), ...dependencies]);
      } else {
        hasProperty = true;
        if (dependencies.length) interactiveConsumers.push(dependencies);
      }
    }
    if (hasProperty) {
      const rawDeps = uses(style.cssText);
      if (rawDeps.length) interactiveConsumers.push(rawDeps);
    }
  };

  const collect = (style, matches) => {
    for (const el of matches) {
      const entries = authored.get(el) ?? [];
      entries.push(style); authored.set(el, entries);
    }
    let hasProperty = false;
    const isVisible = matches.some(visibleConsumer);
    const hiddenDeps = [];
    for (const prop of style) {
      const dependencies = uses(style.getPropertyValue(prop));
      if (prop.startsWith('--')) aliases.set(prop, [...(aliases.get(prop) ?? []), ...dependencies]);
      else {
        hasProperty = true;
        if (dependencies.length) {
          if (isVisible) consumers.push(dependencies);
          else if (matches.length > 0) hiddenDeps.push(dependencies);
        }
      }
    }
    // CSSOM can enumerate empty longhands for a var()-bearing shorthand.
    // Retain the serialized dependencies conservatively instead of mistaking
    // an overridden font/padding shorthand for an absent consumer.
    if (hasProperty) {
      const rawDeps = uses(style.cssText);
      if (isVisible) consumers.push(rawDeps);
      else if (matches.length > 0 && rawDeps.length) hiddenDeps.push(rawDeps);
    }
    if (!isVisible && hiddenDeps.length) {
      hiddenCandidates.push({ matches, deps: hiddenDeps });
    }
  };

  const rules = (list, deferredMedia = false) => {
    for (const rule of list) {
      if (rule instanceof CSSMediaRule) {
        if (!matchMedia(rule.conditionText).matches) {
          if (DEFERRED_MEDIA.test(rule.conditionText)) rules(rule.cssRules, true);
          continue;
        }
        rules(rule.cssRules, deferredMedia);
        continue;
      }
      if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText)) continue;
      if (rule instanceof CSSStyleRule) {
        collectRevealSelectors(rule, deferredMedia);
        if (deferredMedia) {
          collectDeferredStyle(rule.style);
          continue;
        }
        const parts = splitSelectors(rule.selectorText);
        const activeParts = [], interactiveParts = [];
        for (const part of parts) {
          if (INTERACTIVE_PSEUDO.test(part) || DEFERRED_PSEUDO_EL.test(part)) {
            interactiveParts.push(part);
          } else if (DYNAMIC_STATE_SELECTOR.test(part)) {
            const cleanSel = part.replace(/(^|,)\s*(?=::(?:before|after|marker)\b)/g, '$1*').replace(/::(?:before|after|marker)\b/g, '');
            let matchedNow = false;
            try { matchedNow = Boolean(document.querySelector(cleanSel)); } catch {}
            if (matchedNow) activeParts.push(part);
            else interactiveParts.push(part);
          } else {
            activeParts.push(part);
          }
        }
        if (activeParts.length) {
          try {
            const selector = activeParts.join(', ')
              .replace(/(^|,)\s*(?=::[a-z-]+(?:\([^)]*\))?)/gi, '$1*')
              .replace(/::[a-z-]+(?:\([^)]*\))?/gi, '');
            collect(rule.style, [...document.querySelectorAll(selector)]);
          } catch (error) { applicabilityKnown = false; applicabilityLimits.add(error.message); }
        }
        if (interactiveParts.length) {
          interactiveCandidates.push({ interactiveParts, style: rule.style });
        }
      } else if (typeof CSSContainerRule !== 'undefined' && rule instanceof CSSContainerRule) {
        rules(rule.cssRules, true);
        continue;
      } else if (
        (typeof CSSScopeRule !== 'undefined' && rule instanceof CSSScopeRule) ||
        (typeof CSSStartingStyleRule !== 'undefined' && rule instanceof CSSStartingStyleRule)
      ) {
        rules(rule.cssRules, deferredMedia);
        continue;
      } else if (rule instanceof CSSImportRule) {
        if (rule.styleSheet) {
          try { rules(rule.styleSheet.cssRules, deferredMedia); } catch (error) { applicabilityKnown = false; applicabilityLimits.add(error.message); }
        } else {
          applicabilityKnown = false;
        }
      } else if (rule.cssRules && !(rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule || rule instanceof CSSLayerBlockRule || rule instanceof CSSKeyframesRule)) {
        applicabilityKnown = false;
      }
      if (rule.cssRules && !(rule instanceof CSSKeyframesRule) && !(rule instanceof CSSMediaRule)) rules(rule.cssRules, deferredMedia);
    }
  };
  const isAllowedFontStylesheet = href => {
    if (!href || typeof href !== 'string') return false;
    let u;
    try { u = new URL(href); } catch { return false; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    let segments;
    try { segments = u.pathname.split('/').map(s => decodeURIComponent(s)); } catch { return false; }
    if (segments.some((s, i) => (i > 0 && s === '') || s === '.' || s === '..')) return false;
    if (u.hostname === 'fonts.googleapis.com' && (u.pathname === '/css' || u.pathname === '/css2' || u.pathname === '/icon')) return true;
    if (u.hostname === 'api.fontshare.com' && u.pathname === '/v2/css') return true;
    if (u.hostname === 'use.typekit.net' && /^\/[a-z0-9_-]+\.css$/i.test(u.pathname)) return true;
    if (u.hostname === 'cdn.jsdelivr.net' && /^\/npm\/@fontsource(?:-variable)?\/[a-z0-9._-]+\/[a-z0-9._-]+\.css$/i.test(u.pathname)) return true;
    return false;
  };
  for (const sheet of document.styleSheets) {
    if (sheet.href && isAllowedFontStylesheet(sheet.href)) continue;
    if (sheet.disabled) continue;
    const mediaText = sheet.media?.mediaText || '';
    const isDeferredSheet = Boolean(mediaText && !matchMedia(mediaText).matches);
    if (isDeferredSheet && !DEFERRED_MEDIA.test(mediaText)) continue;
    try {
      rules(sheet.cssRules, isDeferredSheet);
    } catch (error) {
      const cleanHref = sheet.href ? sheet.href.split(/[?#]/)[0] : '';
      let fallbackCss = localCssByUrl[sheet.href] ?? localCssByUrl[cleanHref];
      if (fallbackCss === undefined && cleanHref) {
        try { fallbackCss = localCssByUrl[new URL(cleanHref).href]; } catch {}
      }
      if (fallbackCss !== undefined) {
        try {
          const parsed = new CSSStyleSheet();
          parsed.replaceSync(fallbackCss);
          rules(parsed.cssRules, isDeferredSheet);
        } catch (parseErr) {
          applicabilityKnown = false;
          applicabilityLimits.add(parseErr.message);
        }
      } else {
        applicabilityKnown = false;
        applicabilityLimits.add(error.message);
      }
    }
  }
  for (const el of document.querySelectorAll('[style]')) collect(el.style, [el]);
  for (const el of document.querySelectorAll('svg *')) for (const attr of el.attributes) {
    const attrDeps = uses(attr.value);
    if (!attrDeps.length) continue;
    if (visibleConsumer(el)) consumers.push(attrDeps);
    else hiddenCandidates.push({ matches: [el], deps: [attrDeps] });
  }
  const revealableCache = new WeakMap();
  const matchesRevealSelector = node => {
    if (revealableCache.has(node)) return revealableCache.get(node);
    let ok = false;
    for (const sel of revealSelectors) {
      try {
        if (node.matches(sel)) { ok = true; break; }
      } catch {}
    }
    revealableCache.set(node, ok);
    return ok;
  };
  const hiddenByState = el => {
    if (el.closest('[hidden], dialog:not([open]), [aria-hidden="true"]')) return true;
    let foundDisplayNone = false;
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      if (getComputedStyle(node).display === 'none') {
        foundDisplayNone = true;
        if (!matchesRevealSelector(node)) return false;
      }
    }
    return foundDisplayNone;
  };
  for (const { matches, deps } of hiddenCandidates) {
    if (matches.some(hiddenByState)) {
      for (const depList of deps) hiddenStateConsumers.push(depList);
    }
  }
  const notDisplayNone = el => {
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      if (getComputedStyle(node).display === 'none') return false;
    }
    return true;
  };
  for (const { interactiveParts, style } of interactiveCandidates) {
    let baseMatched = false;
    for (const part of interactiveParts) {
      if (/:target\b|::(?:selection|backdrop)\b/i.test(part)) { baseMatched = true; break; }
      const stripped = stripDynamicBase(part);
      try {
        const matchedEls = [...document.querySelectorAll(stripped)];
        if (matchedEls.some(el => visibleConsumer(el) || hiddenByState(el) || notDisplayNone(el))) { baseMatched = true; break; }
      } catch {
        baseMatched = true;
        break;
      }
    }
    if (baseMatched) collectDeferredStyle(style);
  }
  const depends = (names, target, seen = new Set()) => names.some(name => {
    if (name === target) return true;
    if (seen.has(name)) return false;
    seen.add(name); return depends(aliases.get(name) ?? [], target, seen);
  });
  const label = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : el.getAttribute('data-craft-id') ? `[data-craft-id="${el.getAttribute('data-craft-id')}"]` : el.classList.length ? '.' + [...el.classList].slice(0, 2).join('.') : '');
  const logicalProperties = (el, property) => {
    const css = getComputedStyle(el), vertical = /^(vertical|sideways)-/.test(css.writingMode), rtl = css.direction === 'rtl';
    const inlineStart = vertical ? ((css.writingMode === 'sideways-lr') !== rtl ? 'bottom' : 'top') : rtl ? 'right' : 'left';
    const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
    const blockStart = vertical ? (css.writingMode.endsWith('-lr') ? 'left' : 'right') : 'top';
    const sides = { 'inline-start': inlineStart, 'inline-end': opposite[inlineStart], 'block-start': blockStart, 'block-end': opposite[blockStart] };
    const side = property.match(/^(margin|padding|border)-(top|right|bottom|left)(-color)?$/);
    if (side) {
      const logical = Object.keys(sides).find(key => sides[key] === side[2]), axis = logical.split('-')[0], prefix = side[1];
      return side[3] ? [`${prefix}-${logical}-color`, `${prefix}-${logical}`, `${prefix}-${axis}-color`, `${prefix}-${axis}`] : [`${prefix}-${logical}`, `${prefix}-${axis}`];
    }
    const corner = property.match(/^border-(top|bottom)-(left|right)-radius$/);
    if (corner) {
      const edges = new Set(corner.slice(1)), block = edges.has(blockStart) ? 'start' : 'end', inline = edges.has(inlineStart) ? 'start' : 'end';
      return [`border-${block}-${inline}-radius`];
    }
    return [];
  };
  const isInvisibleBorderOrOutlineColor = (el, property) => {
    const bm = property.match(/^border-(top|right|bottom|left)-color$/);
    if (bm) {
      const cs = getComputedStyle(el);
      const st = cs.getPropertyValue(`border-${bm[1]}-style`);
      const w = parseFloat(cs.getPropertyValue(`border-${bm[1]}-width`)) || 0;
      return st === 'none' || st === 'hidden' || w === 0;
    }
    if (property === 'outline-color') {
      const cs = getComputedStyle(el);
      const st = cs.getPropertyValue('outline-style');
      const w = parseFloat(cs.getPropertyValue('outline-width')) || 0;
      return st === 'none' || st === 'hidden' || w === 0;
    }
    return false;
  };
  const colorNames = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' '));
  const stripVarCalls = val => {
    let rest = val, from;
    while ((from = rest.indexOf('var(')) >= 0) {
      let end = from + 4, depth = 1;
      for (; end < rest.length && depth; end++) {
        if (rest[end] === '(') depth++;
        else if (rest[end] === ')') depth--;
      }
      if (depth) return val;
      rest = rest.slice(0, from) + ' ' + rest.slice(end);
    }
    return rest;
  };
  const hasColorLiteral = text => {
    const cleaned = text.replace(/url\((?:[^()"']|"[^"]*"|'[^']*')*\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/gi, ' ');
    for (const m of cleaned.matchAll(/#[\da-f]{3,8}\b|[-\w]+/gi)) {
      const word = m[0].toLowerCase();
      if (word[0] === '#' || colorNames.has(word)) return true;
      if (/^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)$/.test(word) && /^\s*\(/.test(cleaned.slice(m.index + word.length))) return true;
    }
    return false;
  };
  const hasNonZeroLength = text => {
    for (const m of text.matchAll(/(?<![\w.-])-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em|vw|vh|dvh|svh|lvh|vmin|vmax|ch|ex|%|cm|mm|in|pt|pc|cqw|cqh|cqi|cqb)\b/gi)) {
      if (parseFloat(m[0]) !== 0) return true;
    }
    return false;
  };
  const splitCssTokens = val => {
    const out = [];
    let cur = '', depth = 0, quote = '';
    for (let i = 0; i < val.length; i++) {
      const c = val[i];
      if (quote) { cur += c; if (c === '\\' && i + 1 < val.length) cur += val[++i]; else if (c === quote) quote = ''; continue; }
      if (c === '"' || c === "'") { quote = c; cur += c; continue; }
      if (c === '(') { depth++; cur += c; continue; }
      if (c === ')') { depth = Math.max(0, depth - 1); cur += c; continue; }
      if (/\s/.test(c) && !depth) { if (cur) { out.push(cur); cur = ''; } continue; }
      cur += c;
    }
    if (cur) out.push(cur);
    return out;
  };
  const isAutoMarginDecl = (declProp, targetProp, val) => {
    if (!/\bauto\b/i.test(val)) return false;
    if (/^margin-(?:left|right|inline-start|inline-end)$/.test(declProp) || declProp === 'margin-inline') return true;
    if (declProp === 'margin') {
      const parts = splitCssTokens(val);
      if (parts.length === 1) return parts[0].toLowerCase() === 'auto';
      const slot = targetProp === 'margin-top' ? parts[0]
        : targetProp === 'margin-right' ? (parts[1] ?? parts[0])
        : targetProp === 'margin-bottom' ? (parts[2] ?? parts[0])
        : targetProp === 'margin-left' ? (parts[3] ?? parts[1] ?? parts[0])
        : null;
      return slot ? slot.toLowerCase() === 'auto' : true;
    }
    return false;
  };
  const COMPOSITE_SHORTHAND = /^(?:border(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?(?:-color)?|outline|background|box-shadow|margin|padding|gap|text-decoration)$/;
  const suspectBinding = (el, property, token, kind) => (authored.get(el) ?? []).some(style => {
    const shorthands = property.startsWith('font-') || property === 'line-height' ? ['font']
      : /^(row|column)-gap$/.test(property) ? ['gap']
      : /^(margin|padding)-/.test(property) ? [property.split('-')[0]]
      : /^border-.*-color$/.test(property) ? ['border', 'border-color', property.replace(/-color$/, '')]
      : property.startsWith('border-') && property.endsWith('-radius') ? ['border-radius']
      : property === 'text-decoration-color' ? ['text-decoration']
      : property === 'background-color' ? ['background'] : property.startsWith('outline-') ? ['outline'] : [];
    return [property, ...shorthands, ...logicalProperties(el, property)].some(p => {
      const value = style.getPropertyValue(p).trim();
      if (!value || /^(?:inherit|initial|unset|revert|revert-layer|auto|none|normal|transparent|currentcolor|fit-content|max-content|min-content)$/i.test(value)) return false;
      if (isAutoMarginDecl(p, property, value)) return false;
      const names = uses(value);
      // A different semantic token may intentionally have the same value.
      // UA defaults have no author declaration and never enter this branch.
      if (names.length && names.every(name => semantic.has(name)) && !depends(names, token)) {
        if (pureReferences(value)) return false;
        if (COMPOSITE_SHORTHAND.test(p)) {
          const rest = stripVarCalls(value);
          if (kind === 'color') return hasColorLiteral(rest);
          if (kind === 'space' || kind === 'radius' || kind === 'text') return hasNonZeroLength(rest);
        }
      }
      return !pureReferences(value) || !names.length || !names.every(name => semantic.has(name)) || depends(names, token);
    });
  });
  const normalizedScopes = Array.isArray(localThemeScopes)
    ? localThemeScopes
      .filter(sc => sc && typeof sc.selector === 'string' && Array.isArray(sc.tokens) && sc.tokens.length)
      .map(sc => ({ selector: sc.selector, tokenSet: new Set(sc.tokens), tokens: sc.tokens }))
    : [];
  const shadowedByElement = new WeakMap();
  const getShadowedTokens = el => {
    if (shadowedByElement.has(el)) return shadowedByElement.get(el);
    const set = new Set();
    for (const sc of normalizedScopes) {
      try {
        if (el.closest(sc.selector)) {
          for (const t of sc.tokens) set.add(t);
        }
      } catch {}
    }
    shadowedByElement.set(el, set);
    return set;
  };
  const isShadowedByLocalScope = (el, token) => {
    const shadowed = getShadowedTokens(el);
    if (!shadowed.size) return false;
    if (shadowed.has(token)) return true;
    for (const sTok of shadowed) {
      if (depends([sTok], token)) return true;
    }
    return false;
  };
  const results = [];
  const restore = () => original === null ? root.removeAttribute('style') : root.setAttribute('style', original);
  try {
    for (const token of tokens) {
      const kind = Object.prototype.hasOwnProperty.call(tokenKinds, token) ? tokenKinds[token] : null;
      if (!kind) {
        results.push({ token, skipped: true, kind: null, changed: 0, examples: [], activeConsumers: null, boundToHiddenState: false, boundToInteractiveState: false, boundToLocalThemeScope: false, duplicates: [], duplicateCount: 0, restored: true });
        continue;
      }
      const properties = kind === 'font' ? ['font-family'] : kind === 'text' ? ['font-size', 'line-height']
        : kind === 'weight' ? ['font-weight'] : kind === 'tracking' ? ['letter-spacing', 'word-spacing'] : kind === 'opacity' ? ['opacity']
        : kind === 'radius' ? ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius']
        : kind === 'space' ? ['padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'row-gap', 'column-gap', 'width', 'min-width', 'max-width', 'height', 'min-height', 'max-height', 'top', 'right', 'bottom', 'left']
        : ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'text-decoration-color', 'fill', 'stroke', 'box-shadow', 'text-shadow', 'background-image'];
      const sampleProperty = { font: 'font-family', text: 'font-size', weight: 'font-weight', tracking: 'letter-spacing', opacity: 'opacity', space: 'padding-top', radius: 'border-top-left-radius', color: 'color' }[kind];
      probe.style.setProperty(sampleProperty, `var(${token})`);
      const raw = getComputedStyle(root).getPropertyValue(token).trim();
      const sample = getComputedStyle(probe).getPropertyValue(sampleProperty);
      const snapshot = () => elements.map(el => { const style = getComputedStyle(el); return properties.map(p => style.getPropertyValue(p)); });
      const pseudoSnapshot = () => pseudoTargets.map(({ el, pseudo }) => { const style = getComputedStyle(el, pseudo); return properties.map(p => style.getPropertyValue(p)); });
      const before = snapshot();
      const beforePseudo = pseudoSnapshot();
      const pickControl = (sVal, rVal) => kind === 'font' ? (sVal === 'monospace' ? 'serif' : 'monospace')
        : kind === 'color' ? (sVal === 'rgb(17, 239, 113)' ? 'rgb(231, 19, 193)' : 'rgb(17, 239, 113)')
        : kind === 'weight' ? ((sVal === '900' || sVal === 'bold') ? '300' : '900')
        : kind === 'tracking' ? (rVal === '0.47em' ? '0.67em' : '0.47em')
        : kind === 'opacity' ? ((parseFloat(sVal) > 0.5) ? '0.17' : '0.89')
        : `${Math.max(1, parseFloat(sVal) || 0) * 1.37 + 13}px`;
      const control = pickControl(sample, raw);
      let after, afterPseudo, restored, restoration;
      try {
        root.style.setProperty(token, control, 'important');
        after = snapshot();
        afterPseudo = pseudoSnapshot();
      } finally {
        restore();
        restoration = { original, actual: root.getAttribute('style'), raw, computed: getComputedStyle(root).getPropertyValue(token).trim() };
        // CSSOM may serialize a removed empty style attribute as style="".
        restored = (restoration.actual === original || original === null && restoration.actual === '') && restoration.computed === raw;
      }
      const changed = [], duplicates = [];
      for (let i = 0; i < elements.length; i++) {
        if (before[i].some((v, j) => v !== after[i][j])) changed.push(label(elements[i]));
        // Spacing coincidences (e.g. padding: 16px next to --space-4: 16px) are normal grid geometry,
        // not stolen brand tokens; keep duplicate checks strict for colors, fonts, text, radii, etc.
        if (kind === 'space') continue;
        if (isShadowedByLocalScope(elements[i], token)) continue;
        const same = properties.filter((p, j) => (kind !== 'text' || p === 'font-size')
          && !isInvisibleBorderOrOutlineColor(elements[i], p)
          && before[i][j] === sample && after[i][j] === sample && suspectBinding(elements[i], p, token, kind));
        // A zero radius/space matches almost every default box; it is not useful
        // evidence of copying a literal. Other matches remain only candidates.
        if (same.length && raw && !/^(?:0|0px)$/.test(sample)) duplicates.push({ element: label(elements[i]), properties: same });
      }
      for (let i = 0; i < pseudoTargets.length; i++) {
        if (beforePseudo[i].some((v, j) => v !== afterPseudo[i][j])) {
          changed.push(label(pseudoTargets[i].el) + pseudoTargets[i].pseudo);
        }
      }
      let boundToLocalThemeScope = false;
      if (changed.length === 0 && normalizedScopes.length) {
        const directScopeEls = [];
        const seenScopeEl = new Set();
        for (const sc of normalizedScopes) {
          if (!sc.tokenSet.has(token)) continue;
          try {
            for (const scEl of document.querySelectorAll(sc.selector)) {
              if (!seenScopeEl.has(scEl) && visibleConsumer(scEl)) {
                seenScopeEl.add(scEl);
                directScopeEls.push(scEl);
              }
            }
          } catch {}
        }
        if (directScopeEls.length) {
          const saved = directScopeEls.map(el => ({ el, style: el.getAttribute('style') }));
          let afterScope, afterScopePseudo;
          try {
            for (const { el } of saved) {
              const localRaw = getComputedStyle(el).getPropertyValue(token).trim();
              const scopeControl = pickControl(localRaw || sample, localRaw || raw);
              el.style.setProperty(token, scopeControl, 'important');
            }
            afterScope = snapshot();
            afterScopePseudo = pseudoSnapshot();
          } finally {
            for (const { el, style: origSt } of saved) {
              if (origSt === null) el.removeAttribute('style');
              else el.setAttribute('style', origSt);
            }
          }
          for (let i = 0; i < elements.length; i++) {
            if (before[i].some((v, j) => v !== afterScope[i][j])) changed.push(label(elements[i]));
          }
          for (let i = 0; i < pseudoTargets.length; i++) {
            if (beforePseudo[i].some((v, j) => v !== afterScopePseudo[i][j])) {
              changed.push(label(pseudoTargets[i].el) + pseudoTargets[i].pseudo);
            }
          }
          if (changed.length > 0) boundToLocalThemeScope = true;
        } else {
          const matchingEls = elements.filter(el => (authored.get(el) ?? []).some(st => depends(uses(st.cssText), token)));
          if (matchingEls.length > 0 && matchingEls.every(el => isShadowedByLocalScope(el, token))) {
            boundToLocalThemeScope = true;
          }
        }
      }
      const activeConsumers = applicabilityKnown ? consumers.filter(names => depends(names, token)).length : null;
      const boundToHiddenState = activeConsumers === 0 && hiddenStateConsumers.some(names => depends(names, token));
      const boundToInteractiveState = activeConsumers === 0 && interactiveConsumers.some(names => depends(names, token));
      results.push({ token, changed: changed.length, examples: changed.slice(0, 5), activeConsumers, boundToHiddenState, boundToInteractiveState, boundToLocalThemeScope, duplicates: duplicates.slice(0, 8), duplicateCount: duplicates.length, restored, ...(!restored && { restoration }) });
    }
    return { results, elements: elements.length, viewport: innerWidth, applicabilityLimits: [...applicabilityLimits] };
  } finally { restore(); probe.remove(); freeze.remove(); }
}

async function browserCheck(file, widths, tokens, semanticTokens, report, { mode = 'auto', suffix = '', theme = null, tokenKinds = {}, localCssByUrl = {}, localThemeScopes = [] } = {}, sharedBrowser = null) {
  let browser = sharedBrowser;
  let ownsBrowser = false;
  if (!browser) {
    if (!findBrowser() || typeof WebSocket !== 'function') return false;
    browser = await launchBrowser({ prefix: 'craft-design-tokens-' });
    ownsBrowser = true;
  }
  const absFile = resolve(file);
  const effectiveLocalCssByUrl = { ...localCssByUrl };
  try {
    const realFile = realpathSync(absFile);
    if (realFile !== absFile) {
      const logicalDirUrl = pathToFileURL(dirname(absFile)).href.replace(/\/?$/, '/');
      const realDirUrl = pathToFileURL(dirname(realFile)).href.replace(/\/?$/, '/');
      for (const [key, css] of Object.entries(localCssByUrl)) {
        if (key.startsWith(realDirUrl)) {
          const mapped = logicalDirUrl + key.slice(realDirUrl.length);
          if (!(mapped in effectiveLocalCssByUrl)) effectiveLocalCssByUrl[mapped] = css;
        } else if (key.startsWith(logicalDirUrl)) {
          const mapped = realDirUrl + key.slice(logicalDirUrl.length);
          if (!(mapped in effectiveLocalCssByUrl)) effectiveLocalCssByUrl[mapped] = css;
        }
      }
    }
  } catch {}
  try {
    for (const width of widths) {
      const page = await browser.openPage();
      const s = page.send;
      try {
        await s('Page.enable');
        if (theme === 'high-contrast') {
          await s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-contrast', value: 'more' }] });
        }
        const mobile = mode === 'mobile' || (mode === 'auto' && width < 600);
        await s('Emulation.setDeviceMetricsOverride', { width, height: mobile ? 844 : 900, deviceScaleFactor: 1, mobile });
        const loaded = page.once('Page.loadEventFired', 20000);
        const nav = await s('Page.navigate', { url: pathToFileURL(absFile).href + suffix });
        if (nav.errorText) throw new Error(nav.errorText);
        await loaded;
        await s('Runtime.evaluate', { expression: 'Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,5000))]).then(()=>true)', awaitPromise: true });
        if (theme) await s('Runtime.evaluate', { expression: `document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)})` });
        const result = await s('Runtime.evaluate', { expression: `(${mutateTheme.toString()})(${JSON.stringify(tokens)},${JSON.stringify(semanticTokens)},${pureReferences.toString()},${JSON.stringify(tokenKinds)},${JSON.stringify(effectiveLocalCssByUrl)},${JSON.stringify(localThemeScopes)})`, awaitPromise: true, returnByValue: true });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
        report(width, result.result.value);
      } finally {
        await page.close();
      }
    }
    return true;
  } finally {
    if (ownsBrowser) await browser.close();
  }
}

export async function runTokensCheck(rawOpts, sharedBrowser = null) {
  const opts = {
    widths: [1440, 390],
    mode: 'auto',
    theme: null,
    strict: false,
    json: false,
    projectCss: false,
    suffix: '',
    logger: null,
    ...rawOpts,
  };
  const [, rawFile, parsedSuffix = ''] = String(opts.file).match(/^([^?#]*)(.*)$/);
  const file = resolve(rawFile);
  const suffix = opts.suffix || parsedSuffix;
  const html = readFileSync(file, 'utf8');
  const sourceDigest = computeSourceDigest(file, { projectCss: opts.projectCss });
  const { warnings, tokens, tokenKinds, exceptions, semanticTokens, localThemeScopes, localCssFiles, localCssByUrl, projectCssTheme } = inspectHtml(html, {
    sourceFile: file,
    projectCss: opts.projectCss,
  });

  const findings = [], frames = [], logLines = [];
  const emitLog = (...values) => {
    const line = values.join(' ');
    logLines.push(line);
    if (opts.logger?.log) opts.logger.log(line);
    else if (!opts.json) console.log(line);
  };
  const warning = (code, message, line, selector, phase = 'static', severity = 'warning') => {
    findings.push({ code, severity, message, line: line ?? null, selector: selector ?? null, phase });
    emitLog(`${severity === 'advisory' ? 'advisory' : 'warning'} ${code}: ${file}${line ? ':' + line : ''}${selector ? ' [' + selector + ']' : ''}: ${message}`);
  };
  warnings.forEach(w => warning(w.code, w.message, w.line, w.selector, 'static', w.severity ?? 'warning'));
  for (const item of exceptions) {
    if (item.code === 'project-css-registry') {
      emitLog(`accepted ${item.code}: ${item.files.join(', ')}, ${item.tokens.length} shared project token(s) retained`);
    } else {
      emitLog(`accepted ${item.code}: ${item.matchingSystems.join(', ')}, ${item.tokens.length} ${item.adapted ? 'adapted ' : 'unchanged '}library token(s) retained`);
    }
  }

  const available = await browserCheck(
    file,
    opts.widths,
    tokens,
    semanticTokens,
    (width, result) => { frames.push({ width, ...result }); },
    { mode: opts.mode, suffix, theme: opts.theme, tokenKinds, localCssByUrl, localThemeScopes },
    sharedBrowser,
  );

  for (const result of frames) {
    const { width } = result;
    emitLog(`${width}px: inspected ${result.elements} rendered element(s)`);
    if (result.viewport !== width) warning('viewport-mismatch', `${width}px requested, page laid out at ${result.viewport}px; check the viewport meta tag`, null, null, 'runtime');
    for (const row of result.results) {
      if (row.skipped) {
        emitLog(`  ${width}px ${row.token}: skipped (unsupported property kind)`);
        continue;
      }
      emitLog(`  ${width}px ${row.token}: ${row.changed} element(s) changed; ${row.restored ? 'restored' : 'RESTORATION FAILED'}`);
      if (!row.restored) throw new Error(`could not restore ${row.token}: ${JSON.stringify(row.restoration)}`);
      const changedElsewhere = frames.some(frame => frame.results.some(other => other.token === row.token && other.changed > 0));
      const inactive = !row.changed && changedElsewhere && (row.activeConsumers === 0 || row.duplicateCount === 0);
      row.inactiveInThisViewport = inactive;
      row.deferredToHiddenState = !row.changed && row.activeConsumers === 0 && Boolean(row.boundToHiddenState);
      row.deferredToInteractiveState = !row.changed && row.activeConsumers === 0 && Boolean(row.boundToInteractiveState);
      row.deferredToLocalThemeScope = !row.changed && Boolean(row.boundToLocalThemeScope);
      if (inactive) emitLog(`  ${width}px ${row.token}: inactive here; binding observed at another requested width`);
      else if (row.deferredToHiddenState) emitLog(`  ${width}px ${row.token}: bound to hidden state ([hidden]/dialog/aria-hidden/display:none)`);
      else if (row.deferredToInteractiveState) emitLog(`  ${width}px ${row.token}: deferred to interactive/conditional state (:hover/:focus/:active/:disabled/:checked/:invalid/@media/aria-*/data-*/.is-*/.has-*)`);
      else if (row.deferredToLocalThemeScope) emitLog(`  ${width}px ${row.token}: bound inside local theme scope`);
      else if (!row.changed) warning('mutation-no-effect', `${width}px ${row.token}: no visible effect; review overrides, hidden components or local themes`, null, null, 'runtime');
      if (row.duplicateCount) warning('possible-duplicate', `${width}px ${row.token}: ${row.duplicateCount} element(s) matched the old value but did not follow it: ${row.duplicates.map(d => d.element + ' (' + d.properties.join(', ') + ')').join('; ')}`, null, null, 'runtime');
    }
  }
  if (!available) emitLog('browser unavailable: static checks only (set CHROME_PATH; Node 22+ required)');
  const blockingFindings = findings.filter(f => f.severity !== 'advisory');
  const advisoryFindings = findings.filter(f => f.severity === 'advisory');
  emitLog(`tokens: ${blockingFindings.length} warning(s)${advisoryFindings.length ? `, ${advisoryFindings.length} advisory` : ''}; HTML unchanged`);

  const report = {
    schemaVersion: 1,
    source: file,
    sourceSha256: sourceDigest.sourceSha256,
    ...(sourceDigest.assetsSha256 ? { assetsSha256: sourceDigest.assetsSha256 } : {}),
    ...(localCssFiles.length ? { localCssFiles, projectCssTheme } : {}),
    browserAvailable: available,
    widths: opts.widths,
    theme: opts.theme,
    findings,
    advisories: advisoryFindings,
    exceptions,
    summary: { warnings: blockingFindings.length, advisory: advisoryFindings.length },
    frames,
  };
  const exitCode = opts.strict && blockingFindings.length ? 1 : available ? 0 : 3;
  return { exitCode, report, logText: logLines.join('\n') + (logLines.length ? '\n' : '') };
}

// ---- import: token JSON → theme CSS ----------------------------------------
// Contract (also in charter.md, "One brand or product, one theme"):
// - DTCG: a token is an object with $value; $type inherits down groups; $root
//   is the group's own token; $description/$extensions/$deprecated are skipped;
//   $extensions["craft-design"].name sets the custom property name; $ref and
//   $extends are rejected.
// - Style Dictionary: a token is an object with value; type, comment and other
//   keys beside it are metadata; token: "--name" sets the name.
// - Plain JSON: every string or number is a token, every object a group, except
//   {light, dark} with scalar values (a themed token), {px, rem} with numbers
//   (px wins) and a top-level {light, dark} of groups (a file split by mode).
// - A key token: "--prefix" on a group prefixes its children.
// Aliases {a.b.c} become var(); arithmetic becomes calc(); colors, composites
// and arithmetic are rendered to valid CSS or rejected with the token path.
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const dict = () => Object.create(null);
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const RESERVED_DTCG_KEYS = new Set([
  ...UNSAFE_KEYS,
  'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf',
  'propertyIsEnumerable', 'toLocaleString', '__defineGetter__',
  '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);
const NAME = /^--[\p{L}\p{N}_-]+$/u;
const kebab = s => String(s).replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1-$2').replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toLowerCase();
const quoteFamily = f => /[^\w-]/.test(f) && !/^["']|^var\(/.test(f) ? `"${f}"` : f;
const WEIGHTS = { thin: 100, hairline: 100, 'extra-light': 200, 'ultra-light': 200, light: 300, normal: 400, regular: 400, book: 400, medium: 500, 'semi-bold': 600, 'demi-bold': 600, bold: 700, 'extra-bold': 800, 'ultra-bold': 800, black: 900, heavy: 900, 'extra-black': 950, 'ultra-black': 950 };
const COLOR_SPACES = { srgb: 'rgb', hsl: 'hsl', hwb: 'hwb', lab: 'lab', lch: 'lch', oklab: 'oklab', oklch: 'oklch', 'srgb-linear': 'color', 'display-p3': 'color', 'a98-rgb': 'color', 'prophoto-rgb': 'color', rec2020: 'color', 'xyz-d65': 'color', 'xyz-d50': 'color', xyz: 'color' };
const DIMENSIONAL = new Set(['dimension', 'duration']);
const sameKeys = (node, keys) => { const own = Object.keys(node); return own.length > 0 && own.every(k => keys.includes(k)); };
const scalar = v => typeof v === 'string' || typeof v === 'number';
const round = n => Math.round(n * 10000) / 10000;

// Deep copy into prototype-free objects; inputs stay untouched.
function clone(value, where) {
  if (Array.isArray(value)) return value.map((v, i) => clone(v, `${where}[${i}]`));
  if (!isObject(value)) return value;
  const out = dict();
  for (const key of Object.keys(value)) {
    if (UNSAFE_KEYS.has(key)) throw new Error(`${where || 'root'}: key "${key}" is not allowed in token JSON`);
    out[key] = clone(value[key], where ? `${where}.${key}` : key);
  }
  return out;
}
function merge(target, source, file, where, warn) {
  for (const key of Object.keys(source)) {
    const path = where ? `${where}.${key}` : key;
    if (isObject(source[key]) && isObject(target[key])) merge(target[key], source[key], file, path, warn);
    else { if (key in target) warn(`${path}: redefined by ${file ?? 'a later file'} (the later file wins)`); target[key] = source[key]; }
  }
  return target;
}

// Arithmetic: numbers with units, var(), + - * / and parentheses. Binary
// operators are either spaced on both sides or on neither; "a -b" stays a list.
// A lone "/" without an alias is a literal (12px/1.5, 1/-1), not a division.
function arithmetic(text) {
  const out = []; let i = 0;
  const operand = () => out.length > 0 && !/^[-+*/(]$/.test(out[out.length - 1]);
  const number = /^[-+]?\d*\.?\d+(?:e[-+]?\d+)?(?:[a-z]+|%)?/i;
  while (i < text.length) {
    const c = text[i], rest = text.slice(i);
    let m;
    if (/\s/.test(c)) { i++; continue; }
    if ((m = rest.match(/^var\(--[^\s()]+\)/))) { if (operand()) return null; out.push(m[0]); i += m[0].length; continue; }
    if (c === '(') { if (operand()) return null; out.push(c); i++; continue; }
    if (c === ')') { if (!operand()) return null; out.push(c); i++; continue; }
    if ('+-*/'.includes(c)) {
      const before = i > 0 && /\s/.test(text[i - 1]), after = /\s/.test(text[i + 1] ?? ' ');
      if (operand() && before === after) { out.push(c); i++; continue; }
      if (operand() || !(m = rest.match(number))) return null;
      out.push(m[0]); i += m[0].length; continue;
    }
    if ((m = rest.match(number))) { if (operand()) return null; out.push(m[0]); i += m[0].length; continue; }
    return null;
  }
  if (!operand()) return null;
  let depth = 0;
  for (const t of out) { if (t === '(') depth++; else if (t === ')' && --depth < 0) return null; }
  if (depth) return null;
  const operators = out.filter(t => /^[-+*/]$/.test(t));
  if (!operators.length || operators.every(t => t === '/') && !out.some(t => t.startsWith('var('))) return null;
  return out.map(t => /^[-+*/]$/.test(t) ? ` ${t} ` : t).join('');
}

// Collect leaves: { path, name, type, light, dark } with raw JSON values.
function flatten(node, name, path, type, out, ctx) {
  const where = path || 'root';
  if (!isObject(node)) {
    if (!scalar(node)) { ctx.error(`${where}: ${node === null ? 'null' : Array.isArray(node) ? 'an array without $type' : typeof node} is not a token value`); return; }
    out.push({ path, name, type, light: node }); return;
  }
  const has = k => Object.hasOwn(node, k);
  const leaf = (raw, own, t) => {
    if (isObject(raw) && sameKeys(raw, ['light', 'dark'])) out.push({ path, name: own, type: t, light: raw.light, dark: raw.dark });
    else out.push({ path, name: own, type: t, light: raw });
  };
  if (has('$value')) {
    const t = typeof node.$type === 'string' ? node.$type : type;
    const craftExt = isObject(node.$extensions?.['craft-design']) ? node.$extensions['craft-design'] : null;
    const ext = craftExt?.name;
    if (has('$extends') || has('$ref')) ctx.error(`${where}: $extends and $ref are not supported`);
    const craftModes = isObject(craftExt?.modes) ? craftExt.modes : null;
    const modeDark = craftModes && Object.hasOwn(craftModes, 'dark') ? craftModes.dark : undefined;
    const extraModes = {};
    if (craftModes) {
      for (const mk of Object.keys(craftModes)) {
        if (mk === 'dark' || mk === 'light') continue;
        if (/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(mk)) extraModes[mk.toLowerCase()] = craftModes[mk];
      }
    }
    const hasExtraModes = Object.keys(extraModes).length > 0;
    if (craftExt?.darkOnly === true) {
      const darkVal = modeDark !== undefined ? modeDark : node.$value;
      out.push({ path, name: typeof ext === 'string' ? ext : name, type: t, light: undefined, dark: darkVal, darkOnly: true, ...(hasExtraModes ? { extraModes } : {}) });
      return;
    }
    if ((modeDark !== undefined || hasExtraModes) && !(isObject(node.$value) && sameKeys(node.$value, ['light', 'dark']))) {
      out.push({ path, name: typeof ext === 'string' ? ext : name, type: t, light: node.$value, dark: modeDark, ...(hasExtraModes ? { extraModes } : {}) });
      return;
    }
    leaf(node.$value, typeof ext === 'string' ? ext : name, t); return;
  }
  if (has('value')) {
    if (has('unit') && sameKeys(node, ['value', 'unit']) && typeof node.value === 'number') { out.push({ path, name, type: type ?? 'dimension', light: `${node.value}${node.unit}` }); return; }
    const t = typeof node.type === 'string' ? node.type : type;
    leaf(node.value, typeof node.token === 'string' ? node.token : name, t); return;
  }
  if (sameKeys(node, ['light', 'dark']) && Object.values(node).every(scalar)) { out.push({ path, name, type, light: node.light, dark: node.dark }); return; }
  if (sameKeys(node, ['px', 'rem']) && Object.values(node).every(v => typeof v === 'number')) { out.push({ path, name, type: type ?? 'dimension', light: has('px') ? `${node.px}px` : `${node.rem}rem` }); return; }
  const t = typeof node.$type === 'string' ? node.$type : type;
  const own = typeof node.token === 'string' && node.token.startsWith('--') ? node.token : name;
  for (const key of Object.keys(node)) {
    const child = node[key], childPath = path ? `${path}.${key}` : key;
    if (key === '$root') { flatten(child, own, path, t, out, ctx); continue; }
    if (key === '$extends') { ctx.error(`${childPath}: $extends is not supported`); continue; }
    if (/^\$(?:type|description|extensions|deprecated|schema)$/.test(key)) continue;
    if (key.startsWith('$')) { ctx.warn(`${childPath}: unknown $-key ignored`); continue; }
    if (key === 'token' && own !== name) continue;
    const part = kebab(key);
    if (!part) { ctx.error(`${childPath}: key cannot become a CSS name`); continue; }
    flatten(child, own === '--' ? '--' + part : `${own}-${part}`, childPath, t, out, ctx);
  }
}

// Render one raw value to CSS text; aliases become var(), formulas calc().
function render(raw, type, where, ctx, emit) {
  const text = (value, t = type, at = where) => render(value, t, at, ctx, emit);
  if (raw == null || typeof raw === 'boolean') { ctx.error(`${where}: ${raw === undefined ? 'missing' : String(raw)} is not a token value`); return null; }
  if (typeof raw === 'number') {
    if (DIMENSIONAL.has(type) && raw !== 0) { ctx.error(`${where}: ${type} needs a unit (${raw})`); return null; }
    return String(raw);
  }
  if (typeof raw === 'string') {
    if (type === 'fontWeight' && WEIGHTS[raw.toLowerCase()] != null) return String(WEIGHTS[raw.toLowerCase()]);
    if (DIMENSIONAL.has(type) && /^[-+]?\d*\.?\d+$/.test(raw) && Number(raw) !== 0) { ctx.error(`${where}: ${type} needs a unit (${raw})`); return null; }
    let failed = false;
    const substituted = raw.replace(/\{([^{}]+)\}/g, (all, ref) => {
      const path = ref.trim().replace(/\.\$?value$/, ''), name = ctx.names.get(path);
      if (!name) { failed = true; ctx.error(`${where}: unresolved alias {${ref}}`); return all; }
      return `var(${name})`;
    }).trim();
    if (failed) return null;
    if (/[;}]/.test(substituted)) { ctx.error(`${where}: value contains ; or } (${substituted.slice(0, 60)})`); return null; }
    if (/^calc\(/.test(substituted)) return substituted;
    const formula = arithmetic(substituted);
    return formula ? `calc(${formula})` : substituted;
  }
  if (Array.isArray(raw)) {
    if (type === 'cubicBezier') {
      if (raw.length === 4 && raw.every(n => typeof n === 'number')) return `cubic-bezier(${raw.join(', ')})`;
      ctx.error(`${where}: cubicBezier needs four numbers`); return null;
    }
    if (type === 'shadow') { const parts = raw.map((v, i) => text(v, 'shadow', `${where}[${i}]`)); return parts.includes(null) ? null : parts.join(', '); }
    if (type === 'gradient') {
      const stops = raw.map((stop, i) => isObject(stop) && 'color' in stop && typeof stop.position === 'number' ? [text(stop.color, 'color', `${where}[${i}].color`), `${round(stop.position * 100)}%`] : null);
      if (stops.some(s => !s)) { ctx.error(`${where}: gradient stops need color and position`); return null; }
      return stops.some(([c]) => c === null) ? null : `linear-gradient(${stops.map(s => s.join(' ')).join(', ')})`;
    }
    if (!raw.every(scalar)) { ctx.error(`${where}: array of ${type ?? 'unknown'} values is not supported`); return null; }
    const parts = raw.map((v, i) => text(v, type === 'fontFamily' ? 'fontFamily' : type, `${where}[${i}]`));
    return parts.includes(null) ? null : (type === 'fontFamily' ? parts.map(quoteFamily) : parts).join(', ');
  }
  if ('$ref' in raw) { ctx.error(`${where}: $ref is not supported`); return null; }
  if (sameKeys(raw, ['px', 'rem']) && Object.values(raw).every(v => typeof v === 'number')) return Object.hasOwn(raw, 'px') ? `${raw.px}px` : `${raw.rem}rem`;
  if (type === 'color' || 'colorSpace' in raw || 'hex' in raw) {
    const { colorSpace, components, alpha, hex } = raw;
    if (typeof hex === 'string' && !Array.isArray(components)) return alpha != null && alpha !== 1 ? `color(from ${hex} srgb r g b / ${alpha})` : hex;
    const fn = COLOR_SPACES[colorSpace];
    if (!fn || !Array.isArray(components) || components.length !== 3 || !components.every(c => typeof c === 'number' || c === 'none')) {
      ctx.error(`${where}: color needs colorSpace (${Object.keys(COLOR_SPACES).join(', ')}) and three components`); return null;
    }
    const a = alpha != null && alpha !== 1 ? ` / ${alpha}` : '';
    const c = components.map(v => typeof v === 'number' ? round(v) : v);
    if (fn === 'rgb') { if (typeof hex === 'string' && !a) return hex; return `rgb(${c.map(v => typeof v === 'number' ? round(v * 255) : v).join(' ')}${a})`; }
    if (fn === 'hsl' || fn === 'hwb') return `${fn}(${c[0]} ${c[1]}% ${c[2]}%${a})`;
    if (fn === 'color') return `color(${colorSpace} ${c.join(' ')}${a})`;
    return `${fn}(${c.join(' ')}${a})`;
  }
  if ('value' in raw && 'unit' in raw && sameKeys(raw, ['value', 'unit'])) return typeof raw.value === 'number' ? `${raw.value}${raw.unit}` : text(raw.value, type);
  const field = (key, t, required = true) => {
    if (!(key in raw)) { if (required) { ctx.error(`${where}: ${type} needs ${key}`); return null; } return ''; }
    return text(raw[key], t, `${where}.${key}`);
  };
  const join = parts => parts.includes(null) ? null : parts.filter(Boolean).join(' ');
  if (type === 'shadow' || 'offsetX' in raw && 'offsetY' in raw) {
    return join([raw.inset ? 'inset' : '', field('offsetX', 'dimension'), field('offsetY', 'dimension'), field('blur', 'dimension', false), field('spread', 'dimension', false), field('color', 'color')]);
  }
  if (type === 'border') return join([field('width', 'dimension'), field('style', 'strokeStyle'), field('color', 'color')]);
  if (type === 'transition') return join([field('duration', 'duration'), field('timingFunction', 'cubicBezier'), field('delay', 'duration', false)]);
  if (type === 'typography') {
    // The token is the `font` shorthand; letter-spacing cannot join it and
    // becomes a sibling token.
    const family = field('fontFamily', 'fontFamily'), size = field('fontSize', 'dimension');
    const weight = field('fontWeight', 'fontWeight', false), leading = field('lineHeight', 'number', false);
    const spacing = field('letterSpacing', 'dimension', false);
    if ([family, size, weight, leading, spacing].includes(null)) return null;
    if (spacing) emit('-letter-spacing', spacing);
    return `${weight ? weight + ' ' : ''}${size}${leading ? '/' + leading : ''} ${family}`;
  }
  ctx.error(`${where}: unsupported ${type ? type + ' ' : ''}value (an object; supported composites: color, dimension, shadow, border, transition, typography, gradient)`);
  return null;
}

export function importTokens({ sources, dark = [], map = null, prefix = '', darkSelector = '[data-theme=dark]', mappedOnly = false, command = '' }) {
  const warnings = [], errors = [];
  const ctx = { names: new Map(), warn: m => warnings.push(m), error: m => errors.push(m) };
  if (!/^[^{};]+$/.test(darkSelector)) throw new Error(`dark selector "${darkSelector}" is not a selector`);
  const root = prefix ? `--${kebab(prefix)}` : '--';
  if (prefix && !NAME.test(root)) throw new Error(`prefix "${prefix}" cannot become a CSS name`);
  // A file split by mode contributes its light groups to the sources and its
  // dark groups to the dark set.
  const split = (set, into, darkInto) => set.forEach(s => {
    const json = clone(s.json, '');
    if (sameKeys(json, ['light', 'dark']) && Object.values(json).every(isObject)) {
      if (json.light) into.push({ file: s.file, json: json.light });
      if (json.dark) darkInto.push({ file: s.file, json: json.dark });
    } else into.push({ file: s.file, json });
  });
  const lightSet = [], darkSet = [];
  split(sources, lightSet, darkSet); split(dark, darkSet, darkSet);
  const tree = (set, label) => set.reduce((acc, s) => merge(acc, s.json, s.file && `${s.file}${label}`, '', ctx.warn), dict());
  const leaves = [], overlay = [];
  flatten(tree(lightSet, ''), root, '', undefined, leaves, ctx);
  flatten(tree(darkSet, ' (dark)'), root, '', undefined, overlay, ctx);
  // Names come from the light set only; a dark value reassigns by path.
  const owners = new Map();
  for (const leaf of leaves) {
    if (!NAME.test(leaf.name)) { ctx.error(`${leaf.path || 'root'}: "${leaf.name}" is not a custom property name`); continue; }
    const owner = owners.get(leaf.name);
    if (owner !== undefined && owner !== leaf.path) ctx.error(`${leaf.path} and ${owner} both become ${leaf.name}; rename one or set an explicit name`);
    owners.set(leaf.name, leaf.path);
    ctx.names.set(leaf.path, leaf.name);
  }
  for (const leaf of overlay) {
    const name = ctx.names.get(leaf.path);
    if (!name) { ctx.error(`${leaf.path || 'root'} (dark): declared only in the dark set; give it a light value too`); continue; }
    leaf.name = name;
  }
  const light = new Map(), night = new Map(), extraScopes = new Map();
  const getExtraScope = id => {
    let scope = extraScopes.get(id);
    if (!scope) { scope = new Map(); extraScopes.set(id, scope); }
    return scope;
  };
  const put = (scope, name, raw, where, type) => {
    if (raw === undefined) return;
    const css = render(raw, type, where, ctx, (suffix, value) => scope.set(name + suffix, value));
    if (css !== null) scope.set(name, css);
  };
  for (const leaf of leaves) {
    put(light, leaf.name, leaf.light, leaf.path || 'root', leaf.type);
    put(night, leaf.name, leaf.dark, `${leaf.path} (dark)`, leaf.type);
    if (leaf.extraModes) {
      for (const [modeId, modeVal] of Object.entries(leaf.extraModes)) {
        put(getExtraScope(modeId), leaf.name, modeVal, `${leaf.path} (${modeId})`, leaf.type);
      }
    }
  }
  for (const leaf of overlay) put(night, leaf.name, leaf.dark ?? leaf.light, `${leaf.path} (dark)`, leaf.type);
  if (map) {
    if (!isObject(map)) throw new Error('map must be an object of { "--name": value }');
    for (const name of Object.keys(map)) {
      if (!NAME.test(name)) { ctx.error(`map: "${name}" is not a custom property name`); continue; }
      const spec = map[name], themed = isObject(spec) && sameKeys(spec, ['light', 'dark']);
      const value = themed ? spec.light : spec, darkValue = themed ? spec.dark : undefined;
      const own = typeof value === 'string' && ctx.names.get(value.trim().replace(/^\{|\}$/g, ''));
      if (own === name) { if (darkValue !== undefined) put(night, name, darkValue, `map ${name} (dark)`); continue; } // identity: already named so
      if (light.has(name) && value !== undefined) ctx.warn(`map ${name} replaces the source token of the same name`);
      put(light, name, value, `map ${name}`); put(night, name, darkValue, `map ${name} (dark)`);
    }
  }
  // Reference graph: every var() must resolve, no cycles in either scope.
  const check = (scope, label, fallback) => {
    const expr = name => scope.get(name) ?? fallback?.get(name);
    const state = new Map();
    const visit = (name, trail) => {
      if (state.get(name) === 'done') return;
      if (state.get(name) === 'open') { ctx.error(`${label}: alias cycle ${[...trail.slice(trail.indexOf(name)), name].join(' → ')}`); return; }
      state.set(name, 'open');
      for (const ref of refs(expr(name) ?? '')) {
        if (expr(ref) === undefined) ctx.warn(`${label}: ${name} uses ${ref}, which this import does not declare`);
        else visit(ref, [...trail, name]);
      }
      state.set(name, 'done');
    };
    for (const name of scope.keys()) visit(name, []);
  };
  check(light, ':root'); check(night, darkSelector, light);
  for (const [modeId, modeScope] of extraScopes) check(modeScope, `[data-theme="${modeId}"]`, light);
  if (errors.length) throw new Error(`${errors.length} error(s), nothing written:\n  ${errors.join('\n  ')}`);
  // Custom properties resolve where they are declared, so a theme scope on an
  // inner element needs every token whose chain reaches an overridden value.
  const propagateDeps = scope => {
    for (let grew = true; grew;) {
      grew = false;
      for (const [name, css] of light) if (!scope.has(name) && refs(css).some(ref => scope.has(ref))) { scope.set(name, css); grew = true; }
    }
  };
  propagateDeps(night);
  for (const modeScope of extraScopes.values()) propagateDeps(modeScope);
  if (mappedOnly && map) {
    const keep = new Set();
    const add = name => {
      if (keep.has(name)) return;
      keep.add(name);
      for (const ref of refs(light.get(name) ?? '')) add(ref);
      for (const ref of refs(night.get(name) ?? '')) add(ref);
      for (const modeScope of extraScopes.values()) {
        for (const ref of refs(modeScope.get(name) ?? '')) add(ref);
      }
    };
    Object.keys(map).forEach(add);
    for (const name of [...light.keys()]) if (!keep.has(name)) light.delete(name);
    for (const name of [...night.keys()]) if (!keep.has(name)) night.delete(name);
    for (const modeScope of extraScopes.values()) {
      for (const name of [...modeScope.keys()]) if (!keep.has(name)) modeScope.delete(name);
    }
  }
  const ordered = scope => [...light.keys(), ...[...scope.keys()].filter(n => !light.has(n))].filter(n => scope.has(n));
  const block = (selector, scope) => scope.size ? `${selector} {\n${ordered(scope).map(n => `  ${n}: ${scope.get(n)};`).join('\n')}\n}\n` : '';
  const extraBlocks = [...extraScopes.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([modeId, modeScope]) => block(`[data-theme="${modeId}"]`, modeScope)).join('');
  const files = [...sources, ...dark].map(s => s.file).filter(Boolean).join(', ');
  const css = `/* Imported by tokens.mjs import${command ? ': ' + command : files ? ' from ' + files : ''}. Edit the sources or the map and re-import; do not edit by hand. */\n`
    + block(':root', light) + block(darkSelector, night) + extraBlocks;
  const extraThemeCounts = Object.fromEntries([...extraScopes.entries()].filter(([, sc]) => sc.size > 0).map(([k, sc]) => [k, sc.size]));
  return { css, warnings, count: light.size, darkCount: night.size, ...(Object.keys(extraThemeCounts).length ? { extraThemes: extraThemeCounts } : {}) };
}

export const REGISTRY = ['--bg', '--surface', '--surface-2', '--fg', '--fg-2', '--muted', '--border', '--border-strong', '--accent', '--accent-on', '--font-display', '--font-body', '--font-mono'];

// ---- export: HTML / tokens.css → clean CSS | W3C DTCG JSON | Tailwind v4 ---
const EXPORT_FORMATS = new Set(['css', 'dtcg', 'tailwind-v4']);
const REGISTRY_ORDER = new Map(REGISTRY.map((name, idx) => [name, idx]));
const SCALE_TOKEN_ORDER = {
  '2xs': 1, xs: 2, sm: 3, base: 4, md: 5, lg: 6, xl: 7,
  '2xl': 8, '3xl': 9, '4xl': 10, '5xl': 11, pill: 12, full: 13,
};

function splitCssList(text) {
  const out = [];
  let cur = '', quote = '', parens = 0, brackets = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\' && i + 1 < text.length) { cur += c + text[++i]; continue; }
    if (quote) { cur += c; if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if (c === '(') parens++;
    else if (c === ')') parens = Math.max(0, parens - 1);
    else if (c === '[') brackets++;
    else if (c === ']') brackets = Math.max(0, brackets - 1);
    else if (c === ',' && !parens && !brackets) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function normalizeCssValue(raw) {
  const cleaned = uncomment(String(raw ?? '')).trim();
  let out = '', quote = '', prevSpace = false;
  for (let i = 0; i < cleaned.length; i++) {
    const c = cleaned[i];
    if (quote) {
      out += c;
      if (c === '\\' && i + 1 < cleaned.length) { out += cleaned[++i]; }
      else if (c === quote) quote = '';
      prevSpace = false;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; out += c; prevSpace = false; continue; }
    if (/\s/.test(c)) {
      if (!prevSpace) { out += ' '; prevSpace = true; }
    } else {
      if ((c === ',' || c === ')') && prevSpace && out.endsWith(' ')) out = out.slice(0, -1);
      out += c;
      prevSpace = false;
    }
  }
  return out.trim();
}

function tokenOrderGroup(name) {
  if (/^--(?:bg|surface|canvas|panel)(?:-|$)/i.test(name)) return 0;
  if (/^--(?:fg|ink|muted|meta|text-color)(?:-|$)/i.test(name)) return 1;
  if (/^--(?:border|divider|outline|stroke)(?:-|$)/i.test(name)) return 2;
  if (/^--(?:accent|primary|secondary|success|warn|warning|danger|error|info|color)(?:-|$)/i.test(name)) return 3;
  if (/^--(?:font|text|leading|line-height|tracking|letter-spacing|weight)(?:-|$)/i.test(name)) return 4;
  if (/^--(?:space|spacing|gap|section|container|gutter)(?:-|$)/i.test(name)) return 5;
  if (/^--radius(?:-|$)/i.test(name)) return 6;
  if (/^--(?:elev|elevation|shadow|focus|ring)(?:-|$)/i.test(name)) return 7;
  if (/^--(?:motion|duration|time|ease|transition)(?:-|$)/i.test(name)) return 8;
  return 9;
}

function compareTokenNames(a, b) {
  const ga = tokenOrderGroup(a), gb = tokenOrderGroup(b);
  if (ga !== gb) return ga - gb;
  const ra = REGISTRY_ORDER.get(a), rb = REGISTRY_ORDER.get(b);
  if (ra !== undefined && rb !== undefined) return ra - rb;
  if (ra !== undefined) return -1;
  if (rb !== undefined) return 1;
  const ma = a.match(/^(--[a-z-]+-)([^-]+)$/i), mb = b.match(/^(--[a-z-]+-)([^-]+)$/i);
  if (ma && mb && ma[1] === mb[1]) {
    const sa = SCALE_TOKEN_ORDER[ma[2].toLowerCase()], sb = SCALE_TOKEN_ORDER[mb[2].toLowerCase()];
    if (sa !== undefined && sb !== undefined && sa !== sb) return sa - sb;
  }
  return a.localeCompare(b, 'en', { numeric: true });
}

function toTokenMap(input, label) {
  const map = new Map();
  if (!input) return map;
  const entries = input instanceof Map ? [...input.entries()] : isObject(input) ? Object.entries(input) : null;
  if (!entries) throw new Error(`${label} must be a Map or plain object`);
  for (const [name, rawVal] of entries) {
    if (!NAME.test(name)) throw new Error(`${label}: "${name}" is not a valid CSS custom property name`);
    const value = normalizeCssValue(rawVal);
    if (!value) continue;
    if (/[;}]/.test(value)) throw new Error(`${label}: ${name} value contains ; or }`);
    map.set(name, value);
  }
  return map;
}

const THEME_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

function collectThemeTokensFromCss(cssText, rootMap, darkMap, lightMap, extraThemes = new Map()) {
  const range = cssMarkerRange(cssText, 0);
  const slice = range ? cssText.slice(range.start, range.end) : cssText;
  for (const d of declarations(slice, 0)) {
    if (d.ignored || !d.prop.startsWith('--')) continue;
    let selectorText = d.selector;
    if (selectorText.includes(' > ')) {
      const chain = selectorText.split(' > ').map(s => s.trim());
      // Ignore conditional media/supports/container overrides; keep @layer scopes.
      if (chain.slice(0, -1).some(parent => !/^@layer\b/i.test(parent))) continue;
      selectorText = chain[chain.length - 1];
    }
    const val = normalizeCssValue(d.value);
    if (!val) continue;
    for (const part of splitCssList(selectorText)) {
      const s = part.trim().replace(/\s+/g, ' ');
      if (/^(?::root|:host)$/i.test(s)) rootMap.set(d.prop, val);
      else if (/^(?:(?::root|html)\s*)?\[data-theme\s*=\s*["']?dark["']?\]$/i.test(s) || s === '.dark') darkMap.set(d.prop, val);
      else if (/^(?:(?::root|html)\s*)?\[data-theme\s*=\s*["']?light["']?\]$/i.test(s)) lightMap.set(d.prop, val);
      else {
        const tm = s.match(/^(?:(?::root|html)\s*)?\[data-theme\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\]]+))\]$/i);
        const rawId = (tm?.[1] ?? tm?.[2] ?? tm?.[3] ?? '').trim().toLowerCase();
        if (rawId && THEME_ID_RE.test(rawId) && rawId !== 'dark' && rawId !== 'light') {
          let map = extraThemes.get(rawId);
          if (!map) { map = new Map(); extraThemes.set(rawId, map); }
          map.set(d.prop, val);
        }
      }
    }
  }
}

function loadTokenScopes(source, { projectCss = false, sourceLabel = null } = {}) {
  if (isObject(source)) {
    const isDirectMap = Object.keys(source).length > 0 && Object.keys(source).every(k => k.startsWith('--'));
    const root = toTokenMap(isDirectMap ? source : (source.root ?? source.tokens ?? null), 'root');
    const dark = toTokenMap(isDirectMap ? null : source.dark, 'dark');
    const light = toTokenMap(isDirectMap ? null : source.light, 'light');
    const extraThemes = new Map();
    if (!isDirectMap && isObject(source.extraThemes)) {
      for (const [id, map] of Object.entries(source.extraThemes)) {
        const cleanId = id.trim().toLowerCase();
        if (THEME_ID_RE.test(cleanId) && cleanId !== 'dark' && cleanId !== 'light') {
          const m = toTokenMap(map, cleanId);
          if (m.size) extraThemes.set(cleanId, m);
        }
      }
    }
    if (!root.size && light.size) {
      for (const [k, v] of light) root.set(k, v);
      light.clear();
    }
    if (!root.size && !dark.size) throw new Error('no CSS tokens provided for export');
    return { root, dark, light, extraThemes, sourceLabel: sourceLabel ?? source.sourceLabel ?? null };
  }
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('export requires a source HTML/CSS file path or parsed token object');
  }
  const absPath = resolve(source);
  if (!existsSync(absPath) || !statSync(absPath).isFile()) {
    throw new Error(`source file not found: ${source}`);
  }
  const content = readFileSync(absPath, 'utf8');
  const relPath = relative(process.cwd(), absPath);
  const label = sourceLabel ?? (relPath && !relPath.startsWith('..') && !isAbsolute(relPath) ? relPath : basename(absPath));
  const root = new Map(), dark = new Map(), light = new Map(), extraThemes = new Map();
  const isCssFile = /\.css$/i.test(absPath) || (!/\.html?$/i.test(absPath) && !/<(?:!doctype|html|head|body|style)\b/i.test(content));

  if (isCssFile) {
    collectThemeTokensFromCss(content, root, dark, light, extraThemes);
  } else {
    const parts = htmlParts(content);
    let inlineRange = null;
    try { inlineRange = themeRange(content, parts); } catch {}
    const assets = collectLocalAssets(absPath, content, { projectCss });
    if (projectCss || !inlineRange) {
      for (const cssFile of assets.cssFiles) {
        collectThemeTokensFromCss(cssFile.content, root, dark, light, extraThemes);
      }
    }
    if (inlineRange) {
      collectThemeTokensFromCss(content.slice(inlineRange.start, inlineRange.end), root, dark, light, extraThemes);
    } else {
      for (const styleBlock of parts.styles) {
        collectThemeTokensFromCss(styleBlock.css, root, dark, light, extraThemes);
      }
    }
  }

  if (!root.size && light.size) {
    for (const [k, v] of light) root.set(k, v);
    light.clear();
  }
  if (!root.size && !dark.size) {
    throw new Error(`no CSS custom properties found in ${label}`);
  }
  return { root, dark, light, extraThemes, sourceLabel: label };
}

function isPureShadowValue(name, clean) {
  if (!clean || /^none$/i.test(clean)) return false;
  const shadowNamed = /^--(?:shadow|elev|elevation|focus-ring|ring)(?:-|$)/i.test(name);
  if (shadowNamed && /\d/.test(clean)) return true;
  if (/(?:^|,)\s*(?:inset\s+)?-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em)?\s+-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em)?\s+(?:-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em)?|rgba?\(|hsla?\(|oklch\(|oklab\(|color-mix\(|#[0-9a-f]{3,8}|var\()/i.test(clean)) {
    return true;
  }
  if (/(?:^|,)\s*(?:rgba?|hsla?|oklch|oklab|color-mix)\([^)]*\)\s+-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em)?\s+-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em)?\b/i.test(clean)) {
    return true;
  }
  return false;
}

const CUBIC_BEZIER_RE = /^cubic-bezier\(\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*\)$/i;
const DURATION_RE = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/i;
const DIMENSION_RE = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em|vw|vh|dvh|svh|lvh|vmin|vmax|ch|ex|%|cm|mm|in|pt|pc|cqw|cqh|cqi|cqb)$/i;
const NUMBER_RE = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/;

function inferDirectDtcgType(name, rawValue) {
  const clean = normalizeCssValue(rawValue);
  if (!clean) return 'string';
  if (/^var\(\s*--[\w-]+\s*\)$/.test(clean)) return null; // resolve from target token
  if (CUBIC_BEZIER_RE.test(clean)) return 'cubicBezier';
  if (DURATION_RE.test(clean)) return 'duration';
  if (isPureColorValue(clean)) return 'color';
  if (isPureShadowValue(name, clean)) return 'shadow';
  // Check explicit syntactic value types (dimension, number) BEFORE name heuristics such as `--font-*`,
  // so `--font-display-size: 48px` is `dimension` and `--font-heading-weight: 600` is `number`.
  if (
    DIMENSION_RE.test(clean) ||
    (/^(?:clamp|min|max|calc)\s*\(/i.test(clean) && !colorLiterals(clean).length && !/\bcolor-mix\s*\(/i.test(clean)) ||
    (clean === '0' && (
      /^--(?:space|spacing|gap|radius|text|size|font-size|tracking|letter-spacing|section|container|gutter|width|height|padding|margin|border-width)(?:-|$)/i.test(name) ||
      /-(?:size|tracking|letter-spacing|space|spacing|gap|radius|width|height)$/i.test(name)
    ))
  ) {
    return 'dimension';
  }
  if (NUMBER_RE.test(clean)) return 'number';
  if (
    (name === '--font' || (/^--font-/i.test(name) && !/(?:^|-)(?:size|weight|style|leading|line-height|tracking|letter-spacing)$/i.test(name))) ||
    (/["']/.test(clean) && !/^(?:calc|clamp|min|max|color-mix|url)\(/i.test(clean) && !/\b(?:px|rem|em|ms)\b/i.test(clean)) ||
    /(?:^|,)\s*(?:sans-serif|serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace|cursive|fantasy)\b/i.test(clean)
  ) {
    return 'fontFamily';
  }
  return 'string';
}

function inferAllDtcgTypes(root, dark, extraThemes = new Map()) {
  const types = new Map();
  const allScopes = [root, dark, ...extraThemes.values()];
  for (const scope of allScopes) {
    for (const [name, value] of scope) {
      if (!types.has(name)) {
        const direct = inferDirectDtcgType(name, value);
        if (direct) types.set(name, direct);
      }
    }
  }
  // Propagate types across pure var(--target) aliases in all scopes.
  for (let changed = true; changed;) {
    changed = false;
    for (const scope of allScopes) {
      for (const [name, value] of scope) {
        if (types.has(name)) continue;
        const m = value.match(/^var\(\s*(--[\w-]+)\s*\)$/);
        if (m && types.has(m[1])) {
          types.set(name, types.get(m[1]));
          changed = true;
        }
      }
    }
  }
  // Fallback heuristic by name for unresolved aliases.
  const allNames = new Set(allScopes.flatMap(sc => [...sc.keys()]));
  for (const name of allNames) {
    if (types.has(name)) continue;
    if (/^--(?:bg|surface|canvas|panel|fg|ink|muted|meta|border|accent|primary|secondary|success|warn|warning|danger|error|info|color)(?:-|$)/i.test(name)) types.set(name, 'color');
    else if (/^--(?:space|spacing|gap|radius|text|size|font-size|section|container|gutter|tracking)(?:-|$)/i.test(name) || /^--font-.*-(?:size|tracking|letter-spacing)$/i.test(name)) types.set(name, 'dimension');
    else if (/^--(?:leading|line-height|weight|font-weight|opacity|z)(?:-|$)/i.test(name) || /^--font-.*-(?:weight|leading|line-height)$/i.test(name)) types.set(name, 'number');
    else if (name === '--font' || (/^--font-/i.test(name) && !/(?:^|-)(?:size|weight|style|leading|line-height|tracking|letter-spacing)$/i.test(name))) types.set(name, 'fontFamily');
    else if (/^--(?:shadow|elev|elevation|focus-ring)(?:-|$)/i.test(name)) types.set(name, 'shadow');
    else if (/^--(?:motion|duration|time)(?:-|$)/i.test(name)) types.set(name, 'duration');
    else if (/^--ease(?:-|$)/i.test(name)) types.set(name, 'cubicBezier');
    else types.set(name, 'string');
  }
  return types;
}

function dtcgGroupFor(name, type) {
  if (type === 'color') return { group: 'color', strip: /^color-/i };
  if (type === 'fontFamily') return { group: 'font', strip: /^font-/i };
  if (type === 'shadow') return { group: 'shadow', strip: /^shadow-/i };
  if (type === 'duration' || type === 'cubicBezier') return { group: 'motion', strip: /^motion-/i };
  if (/^--radius(?:-|$)/i.test(name)) return { group: 'radius', strip: /^radius-/i };
  if (/^--(?:space|spacing|gap|section|container|gutter)(?:-|$)/i.test(name)) return { group: 'spacing', strip: /^(?:space|spacing)-/i };
  if (/^--(?:text|font-size|leading|line-height|tracking|letter-spacing|weight)(?:-|$)/i.test(name) || /^--font-.*-(?:size|leading|line-height|tracking|letter-spacing|weight)$/i.test(name)) return { group: 'typography', strip: null };
  return { group: 'other', strip: null };
}

function toDtcgValue(rawValue, type, pathByToken) {
  const clean = normalizeCssValue(rawValue);
  const replaceAliases = text => text.replace(/var\(\s*(--[\w-]+)\s*\)/g, (all, ref) => {
    const targetPath = pathByToken.get(ref);
    return targetPath ? `{${targetPath}}` : all;
  });
  if (type === 'cubicBezier') {
    const m = clean.match(CUBIC_BEZIER_RE);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  }
  if (type === 'number' && NUMBER_RE.test(clean)) {
    return Number(clean);
  }
  if (type === 'fontFamily' && !/\bvar\s*\(/i.test(clean)) {
    const list = splitCssList(clean).map(item => item.replace(/^["']|["']$/g, '').trim()).filter(Boolean);
    if (list.length) return list;
  }
  return replaceAliases(clean);
}

function tailwindNameFor(name, type) {
  const stem = name.slice(2);
  if (type === 'color') {
    return `--color-${stem.replace(/^color-/i, '')}`;
  }
  if (type === 'fontFamily') {
    return `--font-${stem.replace(/^font-/i, '')}`;
  }
  if (type === 'shadow') {
    if (/^(?:shadow|elev|elevation)-/i.test(stem)) return `--shadow-${stem.replace(/^(?:shadow|elev|elevation)-/i, '')}`;
    return `--shadow-${stem}`;
  }
  if (type === 'cubicBezier') {
    return `--ease-${stem.replace(/^ease-/i, '')}`;
  }
  if (type === 'dimension') {
    if (/^radius-/i.test(stem)) return `--radius-${stem.slice(7)}`;
    if (/^(?:space|spacing)-/i.test(stem)) return `--spacing-${stem.replace(/^(?:space|spacing)-/i, '')}`;
    if (/^(?:text|font-size)-/i.test(stem)) return `--text-${stem.replace(/^(?:text|font-size)-/i, '')}`;
    if (/^(?:tracking|letter-spacing)-/i.test(stem)) return `--tracking-${stem.replace(/^(?:tracking|letter-spacing)-/i, '')}`;
    if (/^container-/i.test(stem)) return `--container-${stem.slice(10)}`;
    return null;
  }
  if (type === 'number') {
    if (/^(?:leading|line-height)-/i.test(stem)) return `--leading-${stem.replace(/^(?:leading|line-height)-/i, '')}`;
    if (/^(?:weight|font-weight)-/i.test(stem)) return `--font-weight-${stem.replace(/^(?:weight|font-weight)-/i, '')}`;
    return null;
  }
  return null;
}

function writeFileAtomic(target, content) {
  mkdirSync(dirname(target), { recursive: true });
  const tmp = `${target}.${randomUUID()}.tmp`;
  writeFileSync(tmp, content, { flag: 'wx' });
  renameSync(tmp, target);
}

export function exportTokens(source, { format = 'css', projectCss = false, sourceLabel = null } = {}) {
  if (!EXPORT_FORMATS.has(format)) {
    throw new Error(`unsupported export format "${format}"; expected css, dtcg or tailwind-v4`);
  }
  const { root, dark, light, extraThemes = new Map(), sourceLabel: resolvedLabel } = loadTokenScopes(source, { projectCss, sourceLabel });
  const rootNames = [...root.keys()].sort(compareTokenNames);
  const darkNames = [...dark.keys()].sort(compareTokenNames);
  const lightNames = [...light.keys()].sort(compareTokenNames);
  const extraThemeIds = [...extraThemes.keys()].sort();
  const extraThemeCounts = Object.fromEntries(extraThemeIds.map(id => [id, extraThemes.get(id).size]));
  const types = inferAllDtcgTypes(root, dark, extraThemes);

  const renderCssBlock = (selector, map, names) => (
    names.length ? `${selector} {\n${names.map(n => `  ${n}: ${map.get(n)};`).join('\n')}\n}\n` : ''
  );
  const renderExtraBlocks = () => extraThemeIds.map(id => {
    const map = extraThemes.get(id);
    return renderCssBlock(`[data-theme="${id}"]`, map, [...map.keys()].sort(compareTokenNames));
  }).filter(Boolean);

  if (format === 'css') {
    const header = resolvedLabel
      ? `/* Exported by tokens.mjs export (--format css) from ${resolvedLabel} */\n`
      : '/* Exported by tokens.mjs export (--format css) */\n';
    const blocks = [
      renderCssBlock(':root', root, rootNames),
      renderCssBlock('[data-theme="light"]', light, lightNames),
      renderCssBlock('[data-theme="dark"]', dark, darkNames),
      ...renderExtraBlocks(),
    ].filter(Boolean);
    const output = `${header}\n${blocks.join('\n')}`;
    return { format, output, count: rootNames.length, darkCount: darkNames.length, lightCount: lightNames.length, ...(extraThemeIds.length ? { extraThemes: extraThemeCounts } : {}) };
  }

  if (format === 'dtcg') {
    const groupOrder = ['color', 'font', 'typography', 'spacing', 'radius', 'shadow', 'motion', 'other'];
    const buckets = new Map(groupOrder.map(g => [g, []]));
    const usedGroupKeys = new Map(groupOrder.map(g => [g, new Set()]));
    const pathByToken = new Map();
    const planned = [];
    const isUnsafeDtcgKey = k => !k || RESERVED_DTCG_KEYS.has(k) || k.startsWith('$');
    const planToken = (name, darkOnly) => {
      const type = types.get(name) ?? 'string';
      const { group, strip } = dtcgGroupFor(name, type);
      const rawKey = name.slice(2);
      const candidate = strip ? (rawKey.replace(strip, '') || rawKey) : rawKey;
      const used = usedGroupKeys.get(group);
      let key;
      if (!isUnsafeDtcgKey(candidate) && !used.has(candidate)) {
        key = candidate;
      } else if (!isUnsafeDtcgKey(rawKey) && !used.has(rawKey)) {
        key = rawKey;
      } else {
        const safeBase = isUnsafeDtcgKey(rawKey) ? `token-${rawKey}` : rawKey;
        key = safeBase;
        for (let n = 2; used.has(key); n++) key = `${safeBase}-${n}`;
      }
      used.add(key);
      const path = `${group}.${key}`;
      pathByToken.set(name, path);
      planned.push({ name, type, group, key, path, darkOnly });
    };

    for (const name of rootNames) planToken(name, false);
    for (const name of darkNames) {
      if (!root.has(name)) planToken(name, true);
    }

    const doc = {};
    doc.$extensions = {
      'craft-design': {
        schemaVersion: 1,
        ...(resolvedLabel ? { source: resolvedLabel } : {}),
        ...(darkNames.length ? { darkSelector: '[data-theme="dark"]' } : {}),
        ...(extraThemeIds.length ? { extraThemes: extraThemeIds } : {}),
      },
    };

    for (const item of planned) {
      if (item.darkOnly) {
        const darkVal = toDtcgValue(dark.get(item.name), item.type, pathByToken);
        buckets.get(item.group).push([item.key, {
          $value: darkVal,
          $type: item.type,
          $extensions: {
            'craft-design': {
              name: item.name,
              darkOnly: true,
              modes: { dark: darkVal },
            },
          },
        }]);
        continue;
      }
      const lightVal = toDtcgValue(root.get(item.name), item.type, pathByToken);
      const modes = {};
      if (dark.has(item.name)) modes.dark = toDtcgValue(dark.get(item.name), item.type, pathByToken);
      if (light.has(item.name)) modes.light = toDtcgValue(light.get(item.name), item.type, pathByToken);
      for (const id of extraThemeIds) {
        const m = extraThemes.get(id);
        if (m.has(item.name)) modes[id] = toDtcgValue(m.get(item.name), item.type, pathByToken);
      }
      const ext = { name: item.name, ...(Object.keys(modes).length ? { modes } : {}) };
      buckets.get(item.group).push([item.key, {
        $value: lightVal,
        $type: item.type,
        $extensions: { 'craft-design': ext },
      }]);
    }

    for (const group of groupOrder) {
      const entries = buckets.get(group);
      if (!entries.length) continue;
      doc[group] = Object.fromEntries(entries);
    }

    const output = JSON.stringify(doc, null, 2) + '\n';
    return { format, output, json: doc, count: rootNames.length, darkCount: darkNames.length, lightCount: lightNames.length, ...(extraThemeIds.length ? { extraThemes: extraThemeCounts } : {}) };
  }

  // format === 'tailwind-v4'
  const header = resolvedLabel
    ? `/* Exported by tokens.mjs export (--format tailwind-v4) from ${resolvedLabel} */\n`
    : '/* Exported by tokens.mjs export (--format tailwind-v4) */\n';
  const baseBlocks = [
    renderCssBlock(':root', root, rootNames),
    renderCssBlock('[data-theme="light"]', light, lightNames),
    renderCssBlock('[data-theme="dark"]', dark, darkNames),
    ...renderExtraBlocks(),
  ].filter(Boolean);

  const seenTw = new Set();
  const twDynamicLines = [];
  const twInlineLines = [];
  const hasThemeOverride = name => dark.has(name) || light.has(name) || extraThemeIds.some(id => extraThemes.get(id).has(name));
  for (const name of rootNames) {
    const type = types.get(name) ?? 'string';
    const twName = tailwindNameFor(name, type);
    if (!twName || seenTw.has(twName)) continue;
    seenTw.add(twName);
    // Avoid self-referential `--x: var(--x)` when a token already uses the Tailwind namespace.
    if (twName === name) {
      // Dynamic theme-overridden prefix tokens must go in plain `@theme` (not `@theme inline`)
      // so Tailwind v4 utilities reference `var(--color-*)` and react to `[data-theme="*"]`.
      if (hasThemeOverride(name)) {
        twDynamicLines.push(`  ${twName}: ${root.get(name)};`);
      } else {
        twInlineLines.push(`  ${twName}: ${root.get(name)};`);
      }
    } else {
      twInlineLines.push(`  ${twName}: var(${name});`);
    }
  }
  const themeDynamicBlock = twDynamicLines.length ? `@theme {\n${twDynamicLines.join('\n')}\n}\n` : '';
  const themeInlineBlock = twInlineLines.length ? `@theme inline {\n${twInlineLines.join('\n')}\n}\n` : '';
  const output = `${header}\n${[...baseBlocks, themeDynamicBlock, themeInlineBlock].filter(Boolean).join('\n')}`;
  return { format, output, count: rootNames.length, darkCount: darkNames.length, lightCount: lightNames.length, ...(extraThemeIds.length ? { extraThemes: extraThemeCounts } : {}) };
}

const TOKENS_STDOUT_CAP = 7500;
const TOKENS_OUT_SUMMARY_CAP = 1000;

function prioritizeTokenFindings(findings) {
  const seenCode = new Set();
  const primary = [], secondary = [];
  for (const f of findings) {
    const k = `${f.severity ?? 'warning'}|${f.code ?? ''}`;
    if (!seenCode.has(k)) { seenCode.add(k); primary.push(f); }
    else secondary.push(f);
  }
  return [...primary, ...secondary];
}

function formatBoundedTokensJson(report, cap = TOKENS_STDOUT_CAP, reportOutPath = null) {
  if (!reportOutPath) {
    const full = JSON.stringify(report);
    if (Buffer.byteLength(full, 'utf8') <= cap) return full;
  }
  const ordered = prioritizeTokenFindings(report.findings ?? []);
  const compactPayload = {
    schemaVersion: report.schemaVersion ?? 1,
    source: report.source,
    sourceSha256: report.sourceSha256,
    ...(reportOutPath ? { report: reportOutPath } : { truncatedStdout: true }),
    browserAvailable: report.browserAvailable,
    widths: report.widths,
    ...(report.theme ? { theme: report.theme } : {}),
    summary: report.summary,
    ...(report.exceptions?.length ? { exceptionsCount: report.exceptions.length } : {}),
    ...(reportOutPath ? {} : {
      frameSummary: (report.frames ?? []).map(fr => ({
        width: fr.width,
        elements: fr.elements,
        tokensChecked: (fr.results ?? []).length,
      })),
      hint: `Full JSON exceeded ${cap} bytes; re-run with --out <file> for complete per-token frames and findings.`,
    }),
    findings: [],
  };
  const project = f => ({
    code: f.code,
    severity: f.severity,
    ...(f.line != null ? { line: f.line } : {}),
    ...(f.selector ? { selector: f.selector } : {}),
    message: typeof f.message === 'string' && f.message.length > 140 ? f.message.slice(0, 137) + '...' : f.message,
  });
  for (let i = 0; i < ordered.length; i++) {
    const candidate = project(ordered[i]);
    compactPayload.findings.push(candidate);
    const rem = ordered.length - compactPayload.findings.length;
    if (rem > 0) compactPayload.remainingFindings = rem;
    else delete compactPayload.remainingFindings;
    if (Buffer.byteLength(JSON.stringify(compactPayload), 'utf8') > cap) {
      compactPayload.findings.pop();
      compactPayload.remainingFindings = ordered.length - compactPayload.findings.length;
      break;
    }
  }
  if (!compactPayload.findings.length && ordered.length) {
    compactPayload.remainingFindings = ordered.length;
  }
  let serialized = JSON.stringify(compactPayload);
  while (Buffer.byteLength(serialized, 'utf8') > cap && compactPayload.findings.length > 0) {
    compactPayload.findings.pop();
    compactPayload.remainingFindings = ordered.length - compactPayload.findings.length;
    serialized = JSON.stringify(compactPayload);
  }
  if (Buffer.byteLength(serialized, 'utf8') > cap) {
    // Final safety fallback for ultra-long (>250-char) source/output paths so stdout stays <= cap and valid JSON.
    for (const key of ['hint', 'frameSummary', 'exceptionsCount', 'theme', 'widths', 'sourceSha256', 'source', 'browserAvailable']) {
      if (key in compactPayload) {
        delete compactPayload[key];
        serialized = JSON.stringify(compactPayload);
        if (Buffer.byteLength(serialized, 'utf8') <= cap) break;
      }
    }
  }
  if (Buffer.byteLength(serialized, 'utf8') > cap) {
    const minimal = {
      schemaVersion: report.schemaVersion ?? 1,
      ...(reportOutPath ? { report: reportOutPath } : { truncatedStdout: true }),
      summary: report.summary,
      ...(ordered.length ? { remainingFindings: ordered.length } : {}),
    };
    serialized = JSON.stringify(minimal);
    if (Buffer.byteLength(serialized, 'utf8') > cap && typeof minimal.report === 'string') {
      const overhead = Buffer.byteLength(JSON.stringify({ ...minimal, report: '', truncatedPath: true }), 'utf8');
      const allow = Math.max(16, cap - overhead - 4);
      minimal.report = '...' + minimal.report.slice(-allow);
      minimal.truncatedPath = true;
      serialized = JSON.stringify(minimal);
    }
  }
  return serialized;
}

function formatBoundedTokensText(report, logText, cap = TOKENS_STDOUT_CAP, reportOutPath = null) {
  if (reportOutPath) {
    const outBytes = Buffer.byteLength(logText, 'utf8');
    const summaryLine = `tokens: ${report.summary.warnings} warning(s)${report.summary.advisory ? `, ${report.summary.advisory} advisory` : ''}; widths=${report.widths.join(',')}; browser=${report.browserAvailable ? 'ok' : 'unavailable'}`;
    let headerLine = `tokens report: ${reportOutPath} (${outBytes} bytes)`;
    if (Buffer.byteLength(`${headerLine}\n${summaryLine}\n`, 'utf8') > cap) {
      headerLine = `tokens report: .../${basename(reportOutPath)} (${outBytes} B)`;
    }
    const lines = [headerLine, summaryLine];
    const ordered = prioritizeTokenFindings(report.findings ?? []);
    let shown = 0;
    for (const f of ordered) {
      const itemLine = `  ${f.severity === 'advisory' ? 'advisory' : 'warning'} ${f.code}${f.line ? ':' + f.line : ''}${f.selector ? ' [' + f.selector + ']' : ''}: ${String(f.message ?? '').slice(0, 120)}`;
      const rem = ordered.length - (shown + 1);
      const trailer = rem > 0 ? `\n  ... (+${rem} more; see report)` : '';
      const candidate = [...lines, itemLine].join('\n') + trailer + '\n';
      if (Buffer.byteLength(candidate, 'utf8') > cap) break;
      lines.push(itemLine);
      shown++;
    }
    if (ordered.length > shown) {
      const fullTrailer = `  ... (+${ordered.length - shown} more; see ${reportOutPath})`;
      const shortTrailer = `  ... (+${ordered.length - shown} more; see report)`;
      const chosen = Buffer.byteLength([...lines, fullTrailer].join('\n') + '\n', 'utf8') <= cap ? fullTrailer : shortTrailer;
      if (Buffer.byteLength([...lines, chosen].join('\n') + '\n', 'utf8') <= cap) lines.push(chosen);
    }
    let out = lines.join('\n') + '\n';
    if (Buffer.byteLength(out, 'utf8') > cap) out = `${summaryLine}\n`;
    return out;
  }
  if (Buffer.byteLength(logText, 'utf8') <= cap) return logText;
  const rawLines = logText.trimEnd().split('\n');
  const warningLines = rawLines.filter(l => /^(?:warning|advisory)\s/.test(l));
  const acceptedLines = rawLines.filter(l => /^accepted\s/.test(l));
  const footerLines = rawLines.filter(l => /^(?:browser unavailable:|tokens:\s)/.test(l));
  const omittedVerbose = rawLines.length - warningLines.length - acceptedLines.length - footerLines.length;
  const noteLine = `[stdout capped at <= ${cap} B; omitted ${Math.max(0, omittedVerbose)} verbose per-token line(s) — pass --out <file> for the complete report]`;
  const fixedTail = [...acceptedLines, ...footerLines, noteLine];
  const fixedBytes = Buffer.byteLength(fixedTail.join('\n') + '\n', 'utf8');
  const keptWarnings = [];
  let used = fixedBytes;
  for (let i = 0; i < warningLines.length; i++) {
    const line = warningLines[i];
    const rem = warningLines.length - i - 1;
    const remNote = rem > 0 ? `... (+${rem} more warning(s); pass --out <file> for full report)\n` : '';
    const needed = Buffer.byteLength(line + '\n' + remNote, 'utf8');
    if (used + needed > cap) {
      keptWarnings.push(`... (+${warningLines.length - i} more warning(s); pass --out <file> for full report)`);
      break;
    }
    keptWarnings.push(line);
    used += Buffer.byteLength(line + '\n', 'utf8');
  }
  return [...keptWarnings, ...fixedTail].join('\n') + '\n';
}

const HELP = [
  'usage: tokens.mjs <check|sync|extract|import|export> [options]',
  '  check   <file.html> [--width 1440,390] [--mode auto|desktop|mobile] [--theme dark|light] [--project-css] [--strict] [--json] [--out <file>]',
  '  export  <file.html|tokens.css> --format <css|dtcg|tailwind-v4> [--out <file>] [--project-css]',
  '  import  <tokens.json...> [--dark <dark.json>] [--map <map.json>] [--mapped-only] [--prefix <name>] [--dark-selector <sel>] [--out <tokens.css>]',
  '  extract <file.html> [--out <tokens.css>] | sync <tokens.css> <file.html...>',
  '',
  'Theme linking:',
  '  - Inline theme: place :root tokens between /* tokens:start [system=<id>] */ and /* tokens:end */ at the top of the first <style>.',
  '  - External CSS: link local relative <link rel="stylesheet" href="./tokens.css"> and pass --project-css (bounded to project root).',
  '  - Dual themes: declare light base tokens in :root and dark overrides in [data-theme="dark"] (DTCG roundtrip preserves modes.dark; dark-first dual-theme pages start on <html data-theme="dark">).',
  'Auto-grouping in export (DTCG & Tailwind v4 @theme):',
  '  - Colors: --bg, --surface, --fg, --muted, --border, --accent, --success, --warn, --danger -> color.* / --color-*',
  '  - Type: --font-* -> font.* / --font-*; --text-*/--font-size-*, --leading-*/--line-height-*, --tracking-*/--letter-spacing-*, --weight-*/--font-weight-* -> typography.* / --text-*, --leading-*, --tracking-*, --font-weight-*',
  '  - Scales & motion: --space-* -> spacing.* / --spacing-*; --radius-* -> radius.* / --radius-*; --shadow-*/--elev-* -> shadow.* / --shadow-*; --motion-*/--ease-* -> motion.* / --ease-*',
].join('\n');

export async function main(argv) {
  const args = [...argv], command = args.shift();
  if (command === '--help' || command === '-h' || command === 'help' || args.includes('--help') || args.includes('-h')) {
    console.log(HELP);
    return 0;
  }
  const take = (name, fallback) => { const i = args.indexOf(name); if (i < 0) return fallback; if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`missing value for ${name}`); return args.splice(i, 2)[1]; };
  if (command === 'export') {
    const format = take('--format');
    const out = take('--out');
    const projectCssIndex = args.indexOf('--project-css'), projectCss = projectCssIndex >= 0;
    if (projectCss) args.splice(projectCssIndex, 1);
    if (!format || args.length !== 1 || args.some(a => a.startsWith('--'))) {
      throw new Error('usage: tokens.mjs export <source.html|tokens.css> --format <css|dtcg|tailwind-v4> [--out <file>] [--project-css]');
    }
    const sourceFile = resolve(args[0]);
    const result = exportTokens(sourceFile, { format, projectCss });
    if (!out) { process.stdout.write(result.output); return 0; }
    const target = resolve(out);
    if (target === sourceFile) throw new Error('export output must differ from the source input');
    writeFileAtomic(target, result.output);
    console.log(target);
    return 0;
  }
  if (command === 'import') {
    const out = take('--out'), darkFiles = take('--dark', ''), mapFile = take('--map'), prefix = take('--prefix', ''), darkSelector = take('--dark-selector', '[data-theme=dark]');
    const mappedIndex = args.indexOf('--mapped-only'), mappedOnly = mappedIndex >= 0;
    if (mappedOnly) args.splice(mappedIndex, 1);
    if (!args.length || args.some(a => a.startsWith('--'))) throw new Error('usage: tokens.mjs import tokens.json… [--dark dark.json[,…]] [--map map.json] [--mapped-only] [--prefix name] [--dark-selector "[data-theme=dark]"] [--out tokens.css]');
    const load = file => { try { const json = JSON.parse(readFileSync(file, 'utf8')); if (!isObject(json)) throw new Error('top level must be an object'); return { file: relative(process.cwd(), file) || file, json }; } catch (err) { throw new Error(`${file}: ${err.message}`); } };
    const sources = args.map(load), dark = darkFiles.split(',').filter(Boolean).map(load), mapSource = mapFile ? load(mapFile) : null;
    const cmd = ['import', ...sources.map(s => s.file), ...(dark.length ? ['--dark', dark.map(s => s.file).join(',')] : []), ...(mapSource ? ['--map', mapSource.file] : []),
      ...(mappedOnly ? ['--mapped-only'] : []), ...(prefix ? ['--prefix', prefix] : []), ...(darkSelector !== '[data-theme=dark]' ? ['--dark-selector', darkSelector] : [])].join(' ');
    const result = importTokens({ sources, dark, map: mapSource?.json ?? null, prefix, darkSelector, mappedOnly, command: cmd });
    for (const w of result.warnings) console.error(`warning: ${w}`);
    if (mapSource) {
      const unbound = REGISTRY.filter(name => !new RegExp(`^  ${name}: `, 'm').test(result.css));
      if (unbound.length) console.error(`note: registry names not bound by the map: ${unbound.join(', ')}`);
    }
    if (!out) { process.stdout.write(result.css); return 0; }
    const target = resolve(out);
    if (/\.html?$/i.test(target)) throw new Error('import writes CSS; use sync to place it into HTML');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, result.css);
    console.log(`imported: ${target} (${result.count} token(s), ${result.darkCount} dark, ${result.warnings.length} warning(s))`);
    return 0;
  }
  if (command === 'extract') {
    const out = take('--out');
    if (args.length !== 1 || args[0].startsWith('--')) throw new Error('usage: tokens.mjs extract file.html [--out tokens.css]');
    const file = resolve(args[0]), html = readFileSync(file, 'utf8'), theme = themeRange(html);
    const target = resolve(out ?? join(dirname(file), 'tokens.css'));
    if (file === target) throw new Error('extract output must differ from the HTML input');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, html.slice(theme.start, theme.end));
    console.log(`extracted: ${target}`); return 0;
  }
  if (command === 'sync') {
    if (args.length < 2 || args.some(a => a.startsWith('--'))) throw new Error('usage: tokens.mjs sync tokens.css file.html…');
    const css = readFileSync(args.shift(), 'utf8');
    if (/<\/style\b/i.test(css) || /\/\*\s*tokens:(?:start(?:\s+system=[a-z0-9_-]+)?|end)\s*\*\//i.test(css)) throw new Error('tokens.css must contain CSS only, without theme markers or </style>');
    let failed = false;
    for (const file of args) {
      try {
        const html = readFileSync(file, 'utf8'), theme = themeRange(html);
        const next = html.slice(0, theme.start) + css + html.slice(theme.end);
        if (next !== html) { writeFileSync(file, next); console.log(`updated: ${resolve(file)}`); }
        else console.log(`unchanged: ${resolve(file)}`);
      } catch (err) { failed = true; console.error(`not changed: ${file}: ${err.message}`); }
    }
    return failed ? 2 : 0;
  }
  if (command !== 'check') throw new Error('usage: tokens.mjs check|sync|extract|import|export …');
  const out = take('--out', null);
  const jsonIndex = args.indexOf('--json'), json = jsonIndex >= 0;
  if (json) args.splice(jsonIndex, 1);
  const projectCssIndex = args.indexOf('--project-css'), projectCss = projectCssIndex >= 0;
  if (projectCss) args.splice(projectCssIndex, 1);
  const widths = String(take('--width', '1440,390')).split(',').map(Number);
  const mode = take('--mode', 'auto');
  const theme = take('--theme', null);
  const strictIndex = args.indexOf('--strict'), strict = strictIndex >= 0;
  if (strict) args.splice(strictIndex, 1);
  if (args.length !== 1 || args[0].startsWith('--') || widths.some(w => !Number.isInteger(w) || w < 1 || w > 10000) || !['auto', 'desktop', 'mobile'].includes(mode) || (theme !== null && !THEME_ID_RE.test(theme))) {
    throw new Error('usage: tokens.mjs check file.html [--width 1440,390] [--mode auto|desktop|mobile] [--theme <name>] [--project-css] [--strict] [--json] [--out <file>]');
  }
  const sourcePath = resolve(String(args[0]).replace(/[?#].*$/, ''));
  const targetOut = out ? resolve(out) : null;
  if (targetOut && targetOut === sourcePath) throw new Error('check --out must differ from the HTML source input');
  const { exitCode, report, logText } = await runTokensCheck({
    file: args[0],
    widths,
    mode,
    theme,
    strict,
    json,
    projectCss,
    logger: { log: () => {} },
  });
  if (targetOut) {
    const fullPayload = json ? JSON.stringify(report, null, 2) + '\n' : logText;
    writeFileAtomic(targetOut, fullPayload);
    if (json) console.log(formatBoundedTokensJson(report, TOKENS_OUT_SUMMARY_CAP, targetOut));
    else process.stdout.write(formatBoundedTokensText(report, logText, TOKENS_OUT_SUMMARY_CAP, targetOut));
  } else if (json) {
    console.log(formatBoundedTokensJson(report, TOKENS_STDOUT_CAP));
  } else {
    process.stdout.write(formatBoundedTokensText(report, logText, TOKENS_STDOUT_CAP));
  }
  return exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void (async () => {
    try { exitClean(await main(process.argv.slice(2))); }
    catch (err) { console.error(`tokens failed: ${err.message}`); exitClean(2); }
  })();
}
