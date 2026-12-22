/*
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PKG_DIR = path.join(DIST, 'pkg');
const HOST_OUT = path.join(DIST, 'room.host.js');
const BUNDLE_OUT = path.join(DIST, 'plugin.maka-plugin');
const WEB_DIR = path.join(ROOT, 'web');
const MAX_MANIFEST_BYTES = 1024 * 1024;

function findMakaBin() {
  if (process.env.MAKA_BIN) return process.env.MAKA_BIN;
  try {
    const found = execFileSync('which', ['maka'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return found || null;
  } catch {
    return null;
  }
}

function stripLocalImports(source) {
  return source
    .replace(/^import\s+type\s+[\s\S]*?from\s+['"]\.[^'"]+['"];?\n?/gm, '')
    .replace(/^import\s+[\s\S]*?from\s+['"]\.[^'"]+['"];?\n?/gm, '');
}

function stripExportKeywords(source) {
  return source
    .replace(/^export\s+default\s+/gm, 'const __default_export = ')
    .replace(/^export\s+(?=(?:const|let|var|class|function|async\s+function)\b)/gm, '');
}

function compileTsFragment(relPath, keepExports = false) {
  const fullPath = path.join(ROOT, relPath);
  const raw = fs.readFileSync(fullPath, 'utf8');
  const stripped = stripTypeScriptTypes(raw, { mode: 'strip' });
  const withoutLocalImports = stripLocalImports(stripped);
  const cleaned = keepExports ? withoutLocalImports : stripExportKeywords(withoutLocalImports);
  return '// --- ' + relPath + ' ---\n' + cleaned.trim() + '\n';
}

function buildHostBundle() {
  const parts = [
    '// Auto-generated self-contained host bundle for m4n5ter.moba-5v5\n',
    compileTsFragment('src/engine/constants.ts', false),
    compileTsFragment('src/engine/datagram.ts', false),
    compileTsFragment('src/engine/moba.ts', false),
    compileTsFragment('src/engine/policy.ts', false),
    compileTsFragment('src/room.host.ts', true),
  ];
  fs.mkdirSync(DIST, { recursive: true });
  fs.writeFileSync(HOST_OUT, parts.join('\n'), 'utf8');
}

function buildSharedWebModules() {
  const protocolSrc = [
    '// Auto-generated from src/engine/datagram.ts — do not edit directly\n',
    stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, 'src/engine/datagram.ts'), 'utf8'), { mode: 'strip' }),
  ].join('\n');
  fs.writeFileSync(path.join(WEB_DIR, 'protocol.js'), protocolSrc, 'utf8');

  const i18nSrc = [
    '// Auto-generated from src/i18n.ts — do not edit directly\n',
    stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, 'src/i18n.ts'), 'utf8'), { mode: 'strip' }),
  ].join('\n');
  fs.writeFileSync(path.join(WEB_DIR, 'i18n.js'), i18nSrc, 'utf8');
}

function copyTree(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyTree(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

function collectFiles(dir, prefix = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? prefix + '/' + entry.name : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full, rel));
    else if (entry.isFile()) out.push({ rel, full });
  }
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return out;
}

function assertOfflineWebAssets(webRoot) {
  const forbidden = /(?:https?:\/\/|\/\/cdn\.|unpkg\.com|jsdelivr\.net|fonts\.googleapis\.com)/i;
  for (const { rel, full } of collectFiles(webRoot)) {
    const text = fs.readFileSync(full, 'utf8');
    const stripped = text.replace(/\/\*[\s\S]*?\*\//g, '');
    if (forbidden.test(stripped)) {
      throw new Error('Offline WebView asset "' + rel + '" references an external URL!');
    }
  }
}

export function computePackageDigest(files) {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const hash = crypto.createHash('sha256');
  const lenBuf = Buffer.alloc(8);
  for (const file of sorted) {
    const pathBytes = Buffer.from(file.path, 'utf8');
    const contentBytes = Buffer.isBuffer(file.content)
      ? file.content
      : Buffer.from(file.content, 'base64');
    lenBuf.writeBigUInt64BE(BigInt(pathBytes.length));
    hash.update(lenBuf);
    hash.update(pathBytes);
    lenBuf.writeBigUInt64BE(BigInt(contentBytes.length));
    hash.update(lenBuf);
    hash.update(contentBytes);
  }
  return 'sha256-' + hash.digest('hex');
}

function packStandaloneBundle(pkgDir, outPath) {
  const entries = collectFiles(pkgDir);
  const rawFiles = entries.map(({ rel, full }) => ({
    path: rel,
    content: fs.readFileSync(full),
  }));
  const digest = computePackageDigest(rawFiles);
  const files = rawFiles.map((f) => ({
    path: f.path,
    content: f.content.toString('base64'),
  }));
  const payload = {
    schemaVersion: 1,
    digest,
    files,
  };
  fs.writeFileSync(outPath, JSON.stringify(payload), 'utf8');
  return { fileCount: files.length, digest };
}

function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(PKG_DIR, { recursive: true });

  const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const manifestRaw = fs.readFileSync(path.join(ROOT, 'maka.extension.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);

  if (manifest.version !== pkgJson.version) {
    throw new Error('Version mismatch: maka.extension.json (' + manifest.version + ') != package.json (' + pkgJson.version + ')');
  }
  const manifestBytes = Buffer.byteLength(manifestRaw, 'utf8');
  if (manifestBytes > MAX_MANIFEST_BYTES) {
    throw new Error('maka.extension.json exceeds 1 MiB limit (' + manifestBytes + ' bytes)');
  }

  console.log('1. Building room host bundle -> dist/room.host.js');
  buildHostBundle();
  console.log('   dist/room.host.js: ' + fs.statSync(HOST_OUT).size.toLocaleString() + ' bytes');

  console.log('2. Building shared offline WebView modules -> web/protocol.js, web/i18n.js');
  buildSharedWebModules();
  assertOfflineWebAssets(WEB_DIR);

  console.log('3. Assembling plugin package directory...');
  fs.mkdirSync(path.join(PKG_DIR, 'dist'), { recursive: true });
  fs.copyFileSync(HOST_OUT, path.join(PKG_DIR, 'dist', 'room.host.js'));
  copyTree(WEB_DIR, path.join(PKG_DIR, 'web'));
  fs.writeFileSync(path.join(PKG_DIR, 'maka.extension.json'), JSON.stringify(manifest), 'utf8');

  for (const skillDir of manifest.skills ?? []) {
    const srcSkill = path.join(ROOT, skillDir);
    if (!fs.existsSync(path.join(srcSkill, 'SKILL.md'))) {
      throw new Error('Skill directory ' + skillDir + ' is missing SKILL.md');
    }
    copyTree(srcSkill, path.join(PKG_DIR, skillDir));
  }

  for (const space of manifest.roomSpaces ?? []) {
    for (const field of ['hostEntry', 'uiEntry']) {
      const rel = space[field];
      if (!rel || !fs.existsSync(path.join(PKG_DIR, rel))) {
        throw new Error('Room space "' + space.id + '" is missing declared ' + field + ': ' + rel);
      }
    }
  }

  console.log('4. Exporting plugin.maka-plugin archive...');
  const makaBin = findMakaBin();
  if (makaBin && process.env.MAKA_STANDALONE_PACK !== '1') {
    execFileSync(makaBin, ['application', 'export-package', '--package', PKG_DIR, '--output', BUNDLE_OUT], {
      cwd: ROOT,
      stdio: 'inherit',
    });
  } else {
    const packed = packStandaloneBundle(PKG_DIR, BUNDLE_OUT);
    console.log('   packed ' + packed.fileCount + ' files (digest ' + packed.digest + ')');
  }

  console.log('   dist/plugin.maka-plugin: ' + fs.statSync(BUNDLE_OUT).size.toLocaleString() + ' bytes');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
