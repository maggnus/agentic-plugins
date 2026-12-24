#!/usr/bin/env node
// craft-design images: find freely licensed photos or import local generated images with credits.
//
//   node images.mjs search "<query>" [--source commons|openverse] [--limit 8] [--min-width 1000]
//   node images.mjs get <ref> <artifact-dir> [--name <file-stem>] [--max 1600]
//   node images.mjs import <source-file> <artifact-dir> [--name <stem>] [--max 1600] [--format jpg|webp|keep] [--source generated]
//
// search prints one line per result: ref, size, license, author, title, page.
// get downloads the image as <artifact-dir>/img/<name>.<ext>, at most --max px
// wide, prints its path and size, and appends the credit to img/CREDITS.md.
// import copies, resizes (<= --max px wide) and compresses a local image (e.g.
// from a sandboxed image-generator directory) into <artifact-dir>/img/<stem>.<ext>
// and records provenance in img/CREDITS.md.
// Only licenses that allow commercial use and modification are kept: CC0,
// public domain, CC BY, CC BY-SA.

import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { basename, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const UA = 'craft-design/1.0 (https://github.com/maggnus/agentic-plugins)';
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_REDIRECTS = 5;
export const TRUSTED_MEDIA_HOSTS = new Set([
  'commons.wikimedia.org',
  'upload.wikimedia.org',
  'api.openverse.org',
]);

function isFakeIpEnvEnabled() {
  const raw = String(process.env.CRAFT_ALLOW_FAKE_IP ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

function fatalError(message) {
  const err = new Error(message);
  err.noRetry = true;
  return err;
}

function parseIpv4(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map(p => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  if (nums.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

export function isBlockedIpv4(ip) {
  const octets = parseIpv4(ip);
  if (!octets) return true;
  const [a, b, c] = octets;
  if (a === 0) return true;                             // 0.0.0.0/8 ("this" network)
  if (a === 10) return true;                            // 10.0.0.0/8 (RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return true;    // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true;                           // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true;              // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true;     // 172.16.0.0/12 (RFC 1918)
  if (a === 192 && b === 0 && c === 0) return true;     // 192.0.0.0/24 (IETF protocol)
  if (a === 192 && b === 0 && c === 2) return true;     // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 168) return true;              // 192.168.0.0/16 (RFC 1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmark)
  if (a === 198 && b === 51 && c === 100) return true;  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return true;   // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true;                            // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function expandIpv6(rawIp) {
  const ip = rawIp.split('%')[0].toLowerCase();
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const parsePart = part => {
    if (!part) return [];
    const tokens = part.split(':');
    const out = [];
    for (let idx = 0; idx < tokens.length; idx++) {
      const tok = tokens[idx];
      if (tok.includes('.')) {
        if (idx !== tokens.length - 1) return null;
        const v4 = parseIpv4(tok);
        if (!v4) return null;
        out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else {
        if (!/^[\da-f]{1,4}$/.test(tok)) return null;
        out.push(parseInt(tok, 16));
      }
    }
    return out;
  };
  const left = parsePart(halves[0]);
  const right = halves.length === 2 ? parsePart(halves[1]) : [];
  if (!left || !right) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array(missing).fill(0), ...right];
}

export function isBlockedIpv6(ip) {
  const g = expandIpv6(ip);
  if (!g) return true;
  const allZero = g.every(x => x === 0);
  if (allZero) return true;                                                     // ::/128 unspecified
  if (g.slice(0, 7).every(x => x === 0) && g[7] === 1) return true;             // ::1/128 loopback
  // ::ffff:0:0/96 (IPv4-mapped), ::/96 (IPv4-compatible), or ::ffff:0:0:0/96 (RFC 2765 IPv4-translated)
  if (
    (g.slice(0, 5).every(x => x === 0) && (g[5] === 0xffff || g[5] === 0)) ||
    (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0)
  ) {
    const v4 = `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`;
    return isBlockedIpv4(v4);
  }
  // NAT64 well-known 64:ff9b::/96 and local-use 64:ff9b:1::/48
  if (g[0] === 0x0064 && g[1] === 0xff9b) {
    if (g[2] === 1) return true;
    if (g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
      const v4 = `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`;
      return isBlockedIpv4(v4);
    }
  }
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;   // 100::/64 discard
  if ((g[0] & 0xfe00) === 0xfc00) return true;                                  // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true;                                  // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true;                                  // fec0::/10 site-local
  if ((g[0] & 0xff00) === 0xff00) return true;                                  // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;                          // 2001:db8::/32 documentation
  if (g[0] === 0x2001 && g[1] === 0x0000) return true;                          // 2001::/32 Teredo
  if (g[0] === 0x2002) {                                                        // 2002::/16 6to4
    const v4 = `${g[1] >> 8}.${g[1] & 0xff}.${g[2] >> 8}.${g[2] & 0xff}`;
    if (isBlockedIpv4(v4)) return true;
  }
  return false;
}

export function isFakeIpV4(ip) {
  const octets = parseIpv4(ip);
  if (!octets) return false;
  return octets[0] === 198 && (octets[1] === 18 || octets[1] === 19);
}

export function isFakeIp(ip) {
  const clean = String(ip ?? '').split('%')[0];
  const family = isIP(clean);
  if (family === 4) return isFakeIpV4(clean);
  if (family === 6) {
    const g = expandIpv6(clean);
    if (!g) return false;
    if (
      (g.slice(0, 5).every(x => x === 0) && (g[5] === 0xffff || g[5] === 0)) ||
      (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0) ||
      (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0)
    ) {
      const v4 = `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`;
      return isFakeIpV4(v4);
    }
  }
  return false;
}

export function isBlockedIp(ip) {
  const clean = String(ip ?? '').split('%')[0];
  const family = isIP(clean);
  if (family === 4) return isBlockedIpv4(clean);
  if (family === 6) return isBlockedIpv6(clean);
  return true;
}

export async function assertSafeUrl(rawUrl, resolver = lookup, { allowFakeIp = isFakeIpEnvEnabled(), trustedRedirect = false } = {}) {
  let u;
  try { u = new URL(rawUrl); } catch { throw fatalError(`invalid URL: ${rawUrl}`); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw fatalError(`unsupported URL protocol: ${u.protocol}`);
  }
  if (u.username || u.password) {
    throw fatalError('URLs with embedded credentials are not allowed');
  }
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.+$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw fatalError(`refused private/local host: ${host || '(empty)'}`);
  }
  if (isIP(host)) {
    if (isBlockedIp(host)) throw fatalError(`refused private/loopback/link-local IP: ${host}`);
    throw fatalError(`refused raw IP address in URL: ${host}`);
  }
  let records;
  try {
    records = await resolver(host, { all: true, verbatim: true });
  } catch (err) {
    throw new Error(`DNS lookup failed for ${host}: ${err.message}`);
  }
  if (!Array.isArray(records) || !records.length) {
    throw new Error(`DNS lookup returned no addresses for ${host}`);
  }
  const fakeIpAllowed = Boolean(allowFakeIp || trustedRedirect || TRUSTED_MEDIA_HOSTS.has(host));
  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      if (isFakeIp(rec.address)) {
        if (fakeIpAllowed) continue;
        throw fatalError(
          `refused host ${host} resolving to TUN/fake-IP range ${rec.address} (198.18.0.0/15); `
          + 'pass --allow-fake-ip or set CRAFT_ALLOW_FAKE_IP=1 if using a macOS TUN proxy'
        );
      }
      throw fatalError(`refused host ${host} resolving to private/loopback/link-local IP ${rec.address}`);
    }
  }
  return u;
}

async function readBoundedBuffer(res, maxBytes = MAX_IMAGE_BYTES) {
  const cl = res.headers.get('content-length');
  if (cl !== null) {
    const expected = Number(cl);
    if (Number.isFinite(expected) && expected > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw fatalError(`response exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit (${expected} bytes)`);
    }
  }
  if (!res.body) return Buffer.alloc(0);
  const chunks = [];
  let total = 0;
  for await (const chunk of res.body) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw fatalError(`response exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks, total);
}

export async function fetchSafe(url, { json = true, maxBytes = MAX_IMAGE_BYTES, resolver = lookup, fetchImpl = fetch, allowFakeIp = isFakeIpEnvEnabled(), trustedSource = false } = {}) {
  let current = url;
  let trustedChain = Boolean(trustedSource);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const u = await assertSafeUrl(current, resolver, { allowFakeIp, trustedRedirect: trustedChain });
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.+$/, '');
    if (hop === 0 && TRUSTED_MEDIA_HOSTS.has(host)) trustedChain = true;
    const res = await fetchImpl(current, {
      headers: { 'User-Agent': UA },
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!location) throw fatalError(`redirect HTTP ${res.status} without Location header`);
      if (hop === MAX_REDIRECTS) throw fatalError(`too many redirects (>${MAX_REDIRECTS})`);
      current = new URL(location, current).href;
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`HTTP ${res.status}`);
    }
    if (!json) {
      const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ct.startsWith('image/')) {
        await res.body?.cancel().catch(() => {});
        throw fatalError(`expected image/* Content-Type, got ${ct || '(none)'}`);
      }
      return readBoundedBuffer(res, maxBytes);
    }
    const buf = await readBoundedBuffer(res, maxBytes);
    const data = JSON.parse(buf.toString('utf8'));
    if (data?.error) throw new Error(data.error.info || data.error.code);
    return data;
  }
  throw fatalError(`too many redirects (>${MAX_REDIRECTS})`);
}

async function fetchRetry(url, { json = true, tries = 3, allowFakeIp = isFakeIpEnvEnabled(), trustedSource = false } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await fetchSafe(url, { json, allowFakeIp, trustedSource });
    } catch (err) {
      if (err?.noRetry) throw err;
      last = err;
    }
    await new Promise(ok => setTimeout(ok, 1500 * (i + 1)));
  }
  let hostLabel = url;
  try { hostLabel = new URL(url).host; } catch {}
  throw new Error(`${hostLabel}: ${last.message}`);
}

const text = html => String(html ?? '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/\s+/g, ' ').trim();
// Commons short names: "CC BY-SA 4.0", "CC0", "Public domain", "PD-…".
const freeLicense = name => /^(cc0|public domain|pd\b|pd-|cc[ -]by(-sa)?[ -][\d.]+)/i.test(name) && !/\b(nc|nd)\b/i.test(name);

const COMMONS = 'https://commons.wikimedia.org/w/api.php?format=json&formatversion=2&action=query';
async function commonsInfo(titles, max, allowFakeIp) {
  const url = `${COMMONS}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=${max}`
    + `&iiextmetadatafilter=LicenseShortName|Artist|LicenseUrl|ObjectName&titles=${encodeURIComponent(titles.join('|'))}`;
  const pages = (await fetchRetry(url, { allowFakeIp, trustedSource: true })).query?.pages ?? [];
  return pages.filter(p => p.imageinfo).map(p => {
    const ii = p.imageinfo[0], meta = ii.extmetadata ?? {};
    return {
      ref: `commons:${p.title}`, title: text(meta.ObjectName?.value) || p.title.replace(/^File:|\.\w+$/g, ''),
      width: ii.width, height: ii.height, mime: ii.mime, license: text(meta.LicenseShortName?.value),
      licenseUrl: meta.LicenseUrl?.value ?? '', author: text(meta.Artist?.value) || 'unknown', page: ii.descriptionurl,
      file: ii.thumburl || ii.url, fileWidth: ii.thumbwidth || ii.width, fileHeight: ii.thumbheight || ii.height, source: 'Wikimedia Commons',
    };
  });
}
async function commonsSearch(query, { limit, max, allowFakeIp }) {
  const url = `${COMMONS}&list=search&srnamespace=6&srlimit=${Math.min(limit * 4, 50)}&srsearch=${encodeURIComponent(query)}`;
  const titles = ((await fetchRetry(url, { allowFakeIp, trustedSource: true })).query?.search ?? []).map(r => r.title).filter(t => /\.(jpe?g|png|webp)$/i.test(t));
  return titles.length ? commonsInfo(titles, max, allowFakeIp) : [];
}

const OPENVERSE = 'https://api.openverse.org/v1/images/';
const openverseItem = r => ({
  ref: `openverse:${r.id}`, title: r.title || 'untitled', width: r.width, height: r.height, mime: `image/${r.filetype || 'jpeg'}`,
  license: r.license === 'cc0' || r.license === 'pdm' ? r.license.toUpperCase() : `CC ${r.license.toUpperCase()} ${r.license_version ?? ''}`.trim(),
  licenseUrl: r.license_url ?? '', author: r.creator || 'unknown', page: r.foreign_landing_url, file: r.url,
  fileWidth: r.width, fileHeight: r.height, source: `Openverse (${r.source})`,
});
async function openverseSearch(query, { limit, allowFakeIp }) {
  const url = `${OPENVERSE}?q=${encodeURIComponent(query)}&license_type=commercial,modification&page_size=${Math.min(limit * 2, 20)}&mature=false`;
  return ((await fetchRetry(url, { tries: 2, allowFakeIp, trustedSource: true })).results ?? []).map(openverseItem);
}

async function search(query, opts) {
  const { source, limit, minWidth, max, allowFakeIp } = opts;
  const results = (source === 'openverse' ? await openverseSearch(query, { limit, allowFakeIp }) : await commonsSearch(query, { limit, max, allowFakeIp }))
    .filter(r => /^image\/(jpeg|png|webp)$/.test(r.mime) && freeLicense(r.license) && (!r.width || r.width >= minWidth))
    .slice(0, limit);
  if (!results.length) {
    console.log(`no freely licensed results for "${query}"${source === 'commons' ? '; try other words, English terms or --source openverse' : ''}`);
    return;
  }
  for (const r of results) {
    console.log(`${r.ref}\n  ${r.width}x${r.height}  ${r.license}  by ${r.author.slice(0, 60)}  "${r.title.slice(0, 80)}"  ${r.page}`);
  }
}

function dimensions(path) {
  try {
    const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const [w, h] = [/pixelWidth: (\d+)/, /pixelHeight: (\d+)/].map(re => Number(out.match(re)?.[1]));
    if (w && h) return [w, h];
  } catch {}
  try {
    const out = execFileSync('identify', ['-format', '%w %h', `${path}[0]`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const [w, h] = out.split(' ').map(Number);
    if (w && h) return [w, h];
  } catch {}
  return null;
}
function shrink(path, width, max) {
  for (const [cmd, argv] of [['sips', ['--resampleWidth', String(max), path]], ['magick', [path, '-resize', `${max}x>`, path]], ['convert', [path, '-resize', `${max}x>`, path]]]) {
    if (width <= max) return true;
    try { execFileSync(cmd, argv, { stdio: 'ignore' }); return true; } catch {}
  }
  return false;
}

export function validateOpenverseId(rawId) {
  const id = String(rawId ?? '');
  if (!id || id === '.' || id === '..' || !/^[A-Za-z0-9._-]+$/.test(id)) {
    throw fatalError(`invalid openverse ref: openverse:${id}`);
  }
  return id;
}

async function get(ref, dir, opts) {
  const { nameFlag, max, usage, allowFakeIp } = opts;
  if (!ref || !dir) usage();
  let item;
  let trustedSource = false;
  if (ref.startsWith('commons:')) {
    trustedSource = true;
    [item] = await commonsInfo([ref.slice(8)], max, allowFakeIp);
  } else if (ref.startsWith('openverse:')) {
    trustedSource = true;
    const id = validateOpenverseId(ref.slice(10));
    item = openverseItem(await fetchRetry(`${OPENVERSE}${encodeURIComponent(id)}/`, { allowFakeIp, trustedSource: true }));
  } else if (/^https?:\/\//i.test(ref)) {
    const u = await assertSafeUrl(ref, lookup, { allowFakeIp });
    item = { ref, title: '', file: u.href, license: '', author: '', page: u.href, source: u.host };
  }
  if (!item?.file) throw new Error(`not found: ${ref}`);
  if (item.license && !freeLicense(item.license)) throw new Error(`license ${item.license} does not allow commercial use and modification`);
  const imgDir = join(resolve(dir), 'img');
  mkdirSync(imgDir, { recursive: true });
  const ext = (item.file.match(/\.(jpe?g|png|webp)(?:$|\?)/i)?.[1] ?? 'jpg').toLowerCase().replace('jpeg', 'jpg');
  const stem = (nameFlag || item.title || 'image').normalize('NFKD').toLowerCase().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'image';
  let path = join(imgDir, `${stem}.${ext}`);
  for (let n = 2; existsSync(path); n++) path = join(imgDir, `${stem}-${n}.${ext}`);
  const tmp = `${path}.part`;
  writeFileSync(tmp, await fetchRetry(item.file, { json: false, allowFakeIp, trustedSource }));
  renameSync(tmp, path);
  let size = dimensions(path) ?? (item.fileWidth ? [item.fileWidth, item.fileHeight] : null);
  if (size && size[0] > max && shrink(path, size[0], max)) size = dimensions(path) ?? size;
  const rel = `img/${path.slice(imgDir.length + 1)}`;
  const credits = join(imgDir, 'CREDITS.md');
  if (!existsSync(credits)) writeFileSync(credits, '# Image credits\n\n');
  const credit = item.license
    ? `- \`${rel}\` — "${item.title}" by ${item.author}, ${item.license}${item.licenseUrl ? ` (${item.licenseUrl})` : ''}, ${item.source}: ${item.page}\n`
    : `- \`${rel}\` — from ${item.page}; author and license: FILL IN\n`;
  if (!readFileSync(credits, 'utf8').includes(`\`${rel}\``)) appendFileSync(credits, credit);
  console.log(rel);
  console.log(`  ${size ? `${size[0]}x${size[1]}` : 'size unknown'}, ${Math.round(statSync(path).size / 1024)} KB, ${item.license || 'license unknown'}${item.author ? `, by ${item.author}` : ''}`);
  if (item.license && !/^(cc0|public domain|pd)/i.test(item.license)) console.log(`  visible credit required: ${item.author}, ${item.license}`);
}

function tryCmd(cmd, argv) {
  try {
    execFileSync(cmd, argv, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function sanitizeImageStem(raw, fallback = 'image') {
  const leaf = String(raw ?? '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  const cleaned = leaf
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

const IMPORTABLE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'heic', 'tif', 'tiff', 'bmp']);

function upsertCreditLine(creditsPath, rel, line) {
  if (!existsSync(creditsPath)) {
    writeFileSync(creditsPath, `# Image credits\n\n${line}`);
    return;
  }
  const existing = readFileSync(creditsPath, 'utf8');
  const escaped = rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lineRe = new RegExp(`^- \`${escaped}\`[^\\n]*\\n?`, 'm');
  if (lineRe.test(existing)) {
    writeFileSync(creditsPath, existing.replace(lineRe, line));
  } else {
    appendFileSync(creditsPath, (existing.endsWith('\n') || !existing ? '' : '\n') + line);
  }
}

export function importImage(sourceFile, dir, opts = {}) {
  const { nameFlag = null, max = 1600, format = 'jpg', source = 'generated', silent = false } = opts;
  if (!sourceFile || !dir) throw fatalError('import requires <source-file> and <artifact-dir>');
  if (!['jpg', 'webp', 'keep'].includes(format)) throw fatalError(`invalid --format "${format}"; expected jpg, webp, or keep`);
  if (!Number.isFinite(max) || max < 1) throw fatalError(`invalid --max "${max}"`);

  const srcPath = resolve(sourceFile);
  if (!existsSync(srcPath)) throw fatalError(`source file not found: ${srcPath}`);
  const srcStat = statSync(srcPath);
  if (!srcStat.isFile()) throw fatalError(`source path is not a regular file: ${srcPath}`);
  if (srcStat.size > MAX_IMAGE_BYTES) throw fatalError(`source file exceeds ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB limit`);

  const rawExt = extname(srcPath).toLowerCase().replace(/^\./, '');
  if (!IMPORTABLE_EXTS.has(rawExt)) {
    throw fatalError(`unsupported image extension ".${rawExt || '(none)'}" for ${basename(srcPath)}`);
  }
  const origNormExt = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const isSvg = rawExt === 'svg';

  const imgDir = join(resolve(dir), 'img');
  mkdirSync(imgDir, { recursive: true });
  const imgDirResolved = resolve(imgDir);

  const stem = nameFlag ? sanitizeImageStem(nameFlag) : sanitizeImageStem(basename(srcPath, extname(srcPath)));
  let targetExt = isSvg ? 'svg' : (format === 'keep' ? origNormExt : format);

  const pickDest = ext => {
    let dest = join(imgDirResolved, `${stem}.${ext}`);
    if (!nameFlag) {
      for (let n = 2; existsSync(dest); n++) dest = join(imgDirResolved, `${stem}-${n}.${ext}`);
    }
    if (!resolve(dest).startsWith(imgDirResolved + sep)) {
      throw fatalError(`refusing unsafe output path: ${dest}`);
    }
    if (existsSync(dest)) {
      const dstStat = statSync(dest);
      if (dstStat.dev === srcStat.dev && dstStat.ino === srcStat.ino) {
        throw fatalError(`source and destination are the same file: ${dest}`);
      }
    }
    return dest;
  };

  const srcSize = isSvg ? null : dimensions(srcPath);
  const needsResize = Boolean(srcSize && srcSize[0] > max);

  let destPath = pickDest(targetExt);
  let tmpPath = `${destPath}.part-${process.pid}-${Date.now()}`;
  let converted = false;
  let fellBackToCopy = false;

  try {
    if (isSvg || format === 'keep') {
      copyFileSync(srcPath, tmpPath);
      if (!isSvg && needsResize) shrink(tmpPath, srcSize[0], max);
      converted = true;
    } else if (targetExt === 'jpg') {
      const sipsArgs = ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', ...(needsResize ? ['--resampleWidth', String(max)] : []), srcPath, '--out', tmpPath];
      const imArgs = [srcPath, ...(needsResize ? ['-resize', `${max}x>`] : []), '-quality', '82', tmpPath];
      converted =
        tryCmd('sips', sipsArgs) ||
        tryCmd('magick', imArgs) ||
        tryCmd('convert', imArgs);
    } else if (targetExt === 'webp') {
      const cwebpArgs = ['-q', '82', ...(needsResize ? ['-resize', String(max), '0'] : []), srcPath, '-o', tmpPath];
      const imArgs = [srcPath, ...(needsResize ? ['-resize', `${max}x>`] : []), '-quality', '82', tmpPath];
      converted =
        tryCmd('cwebp', cwebpArgs) ||
        tryCmd('magick', imArgs) ||
        tryCmd('convert', imArgs);
    }

    if (!converted || !existsSync(tmpPath) || statSync(tmpPath).size === 0) {
      try { if (existsSync(tmpPath)) unlinkSync(tmpPath); } catch {}
      targetExt = origNormExt;
      destPath = pickDest(targetExt);
      tmpPath = `${destPath}.part-${process.pid}-${Date.now()}`;
      copyFileSync(srcPath, tmpPath);
      if (!isSvg && needsResize) shrink(tmpPath, srcSize[0], max);
      fellBackToCopy = true;
    }

    renameSync(tmpPath, destPath);
  } catch (err) {
    try { if (existsSync(tmpPath)) unlinkSync(tmpPath); } catch {}
    throw err;
  }

  const finalSize = isSvg ? null : (dimensions(destPath) ?? srcSize);
  const finalBytes = statSync(destPath).size;
  const rel = `img/${basename(destPath)}`;
  const sourceLabel = String(source || 'generated').replace(/[\r\n]+/g, ' ').trim() || 'generated';
  const creditsPath = join(imgDirResolved, 'CREDITS.md');
  const creditLine = `- \`${rel}\` — local import (${sourceLabel}) from \`${basename(srcPath)}\`\n`;
  upsertCreditLine(creditsPath, rel, creditLine);

  if (!silent) {
    const dimLabel = finalSize ? `${finalSize[0]}x${finalSize[1]}` : (isSvg ? 'vector' : 'size unknown');
    const kb = Math.max(1, Math.round(finalBytes / 1024));
    const srcKb = Math.max(1, Math.round(srcStat.size / 1024));
    console.log(rel);
    console.log(`  ${dimLabel}, ${kb} KB (source: ${sourceLabel}; from ${basename(srcPath)}, ${srcKb} KB${fellBackToCopy ? '; copied original format' : ''})`);
  }

  return {
    path: destPath,
    relativePath: rel,
    width: finalSize?.[0] ?? null,
    height: finalSize?.[1] ?? null,
    bytes: finalBytes,
    format: targetExt,
    source: sourceLabel,
    creditsPath,
    fellBackToCopy,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const USAGE_TEXT = 'usage: node images.mjs search "<query>" [--source commons|openverse] [--limit 8] [--min-width 1000] [--allow-fake-ip]\n'
    + '       node images.mjs get <ref|url> <artifact-dir> [--name <file-stem>] [--max 1600] [--allow-fake-ip]\n'
    + '       node images.mjs import <source-file> <artifact-dir> [--name <stem>] [--max 1600] [--format jpg|webp|keep] [--source generated]';
  if (args[0] === '--help' || args[0] === '-h' || args[0] === 'help' || args.includes('--help') || args.includes('-h')) {
    console.log(USAGE_TEXT);
    process.exit(0);
  }
  const usage = () => {
    console.error(USAGE_TEXT);
    process.exit(2);
  };
  const flag = (name, fallback) => {
    const i = args.indexOf(name);
    if (i < 0) return fallback;
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) {
      console.error(`missing value for ${name}`);
      process.exit(2);
    }
    return args.splice(i, 2)[1];
  };
  const boolFlag = name => {
    const i = args.indexOf(name);
    if (i < 0) return false;
    args.splice(i, 1);
    return true;
  };
  const allowFakeIp = boolFlag('--allow-fake-ip') || isFakeIpEnvEnabled();
  const sourceFlag = flag('--source', null);
  const limit = Number(flag('--limit', 8));
  const minWidth = Number(flag('--min-width', 1000));
  const max = Number(flag('--max', 1600));
  const nameFlag = flag('--name');
  const formatFlag = flag('--format', 'jpg');
  const unknown = args.filter(a => a.startsWith('--'));
  const [command, ...rest] = args;
  const source = sourceFlag ?? (command === 'import' ? 'generated' : 'commons');
  if (
    unknown.length ||
    (command === 'search' && !['commons', 'openverse'].includes(source)) ||
    (command === 'import' && !['jpg', 'webp', 'keep'].includes(formatFlag)) ||
    !Number.isFinite(limit) || limit < 1 ||
    !Number.isFinite(minWidth) || minWidth < 0 ||
    !Number.isFinite(max) || max < 1
  ) {
    if (unknown.length) console.error(`unknown option: ${unknown.join(' ')}`);
    usage();
  }
  try {
    if (command === 'search' && rest[0]) await search(rest.join(' '), { source, limit, minWidth, max, allowFakeIp });
    else if (command === 'get') await get(rest[0], rest[1], { nameFlag, max, usage, allowFakeIp });
    else if (command === 'import') {
      if (!rest[0] || !rest[1] || rest.length > 2) usage();
      importImage(rest[0], rest[1], { nameFlag, max, format: formatFlag, source });
    }
    else usage();
  } catch (err) {
    console.error(`images: ${err.message}`);
    process.exit(1);
  }
}
