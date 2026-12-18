#!/usr/bin/env node
// Personal-details scan, run before every commit (see CONTRIBUTING.md). Fails on:
//   - any regex in ~/.beaconamp-scan-patterns (one per line, case-insensitive, # comments). That
//     file is local and never committed, so the scan doesn't publish what it hunts for. The scan
//     fails if it is missing.
//   - a home-directory path, a tailnet (ts dot net) name, or a private / CGNAT IPv4 literal (10/8, 172.16/12,
//     192.168/16, 100.64/10), except in the URL guard's CIDR table and the
//     guard's tests (url-guard, upstream).
//   - the trademark outside "Winamp-style", "not affiliated with Winamp" and code comments.
//   - the GitHub owner name outside package.json and README.md.
// It reads every file git would commit (tracked + untracked, not ignored) and, once history
// exists, every commit's patch and author line.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PATTERN_FILE = join(homedir(), '.beaconamp-scan-patterns');
if (!existsSync(PATTERN_FILE)) {
  console.error(`scan: ${PATTERN_FILE} is missing. Create it with one regex per line (your name, email, hostnames, IPs).`);
  process.exit(2);
}
const personal = readFileSync(PATTERN_FILE, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  .map((src) => ({ src, re: new RegExp(src, 'i') }));

// Built from pieces so this file doesn't match itself.
const HOME_PATH = new RegExp(['/', 'Users', '/', '|', '/', 'home', '/[a-z]'].join(''));
const TS_NET = new RegExp(['\\.ts', '\\.net\\b'].join(''), 'i');
const PRIVATE_V4 = /\b(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})\b/;
const IP_EXEMPT = new Set(['lib/beaconamp/url-guard.js', 'lib/beaconamp/url-guard.test.js', 'lib/beaconamp/upstream.test.js']);
const MARK = new RegExp(['win', 'amp'].join(''), 'gi');
const MARK_OK = new RegExp(['win', 'amp-style|not affiliated with win', 'amp'].join(''), 'gi');
const OWNER = new RegExp(['JR', '-BEI'].join(''), 'i');
const OWNER_OK = new Set(['package.json', 'README.md']);

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const isComment = (line) => /^\s*(\/\/|\/\*|\*|#|<!--)/.test(line);
const stripTrailingComment = (line) => line.replace(/(^|\s)\/\/.*$/, '$1').replace(/\/\*.*?\*\//g, '');

const findings = [];
const add = (where, why, line) => findings.push(`${where}: ${why}: ${line.trim().slice(0, 160)}`);

function scanLine(file, where, line) {
  for (const p of personal) if (p.re.test(line)) add(where, `personal pattern /${p.src}/`, line);
  if (HOME_PATH.test(line)) add(where, 'home-directory path', line);
  if (TS_NET.test(line)) add(where, 'tailnet hostname', line);
  if (!IP_EXEMPT.has(file) && PRIVATE_V4.test(line)) add(where, 'private or CGNAT IP literal', line);
  if (!isComment(line)) {
    const code = file.endsWith('.md') ? line : stripTrailingComment(line);
    const bare = code.replace(MARK_OK, '');
    if (MARK.test(bare)) add(where, 'trademark outside "-style" or a comment', line);
    MARK.lastIndex = 0;
  }
  if (file && !OWNER_OK.has(file) && OWNER.test(line)) add(where, 'GitHub owner name outside package.json / README.md', line);
}

// 1. The working tree, as git would commit it.
const files = git(['ls-files', '--others', '--cached', '--exclude-standard']).split('\n').filter(Boolean);
for (const f of files) {
  if (!existsSync(f)) continue;
  const buf = readFileSync(f);
  for (const p of personal) if (p.re.test(f)) add(f, `personal pattern /${p.src}/ in the file name`, f);
  if (buf.includes(0)) continue; // binary
  buf.toString('utf8').split('\n').forEach((line, i) => scanLine(f, `${f}:${i + 1}`, line));
}

// 2. History: every commit's author and patch.
// Commits whose author/committer line is already public and can't be rewritten (main is
// protected). Only that line is skipped; their message and patch are still scanned.
const KNOWN_IDENTITY = ['7b8a02952a33394181e41edea6859b667d506aa7'];
let hasHead = true;
try { git(['rev-parse', '--verify', '-q', 'HEAD']); } catch { hasHead = false; }
if (hasHead) {
  let file = '';
  let commit = '';
  for (const line of git(['log', '-p', '--all', '--format=@@commit %h%nAuthor: %an <%ae>%nCommitter: %cn <%ce>%n%B']).split('\n')) {
    if (line.startsWith('@@commit ')) { commit = line.slice(9); file = ''; continue; }
    const m = /^\+\+\+ b\/(.+)$/.exec(line);
    if (m) { file = m[1]; continue; }
    if (line.startsWith('+++ ') || line.startsWith('--- ') || line.startsWith('diff --git')) continue;
    const text = line.startsWith('+') || line.startsWith('-') ? line.slice(1) : line;
    if (!file && /^(Author|Committer): /.test(line) && KNOWN_IDENTITY.some((h) => h.startsWith(commit))) continue;
    if (file) scanLine(file, `history ${commit} ${file}`, text);
    else for (const p of personal) if (p.re.test(text)) add(`history ${commit}`, `personal pattern /${p.src}/ in the commit message or author`, text);
  }
}

for (const f of findings) console.log(f);
console.log(`${findings.length} findings`);
process.exit(findings.length ? 1 : 0);
