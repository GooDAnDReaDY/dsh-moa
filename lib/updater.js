import { getWebServer } from './services.js'
import { isTrustedLocalHost } from './access.js';
// lib/updater.js — Host-side one-click updater for @goodandready/dsh-moa
// Implements canonical DSH plugin-updater specification.

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, resolve } from 'node:path';

const UPDATE_HEADER = 'x-dsh-plugin-update';
const UPDATE_TIMEOUT_MS = 10 * 60_000;
const VERSION_CACHE_MS = 5 * 60_000;
let latestCache;

function header(request, name) {
  const value = request?.headers?.[name];
  return Array.isArray(value) ? value[0] : value;
}

export function isLoopback(value) {
  const address = value?.toLowerCase().replace(/^\[|\]$/g, '');
  return address === 'localhost' || address === 'localhost.' || address === '::1'
    || address?.startsWith('127.') === true
    || address?.startsWith('::ffff:127.') === true;
}

function ownerPeer(peer) { return Boolean(peer) && peer.principal?.kind === 'owner'; }

export function isTrustedUpdateRequest(request, ctx = null, peer = undefined) {
  if (header(request, UPDATE_HEADER) !== '1') return false;
  if (!isLoopback(request.socket?.remoteAddress)) return false;
  const host = header(request, 'host');
  if (!isTrustedLocalHost(host, ctx)) return false;
  if (peer !== undefined) return ownerPeer(peer);
  const site = header(request, 'sec-fetch-site');
  if (site !== undefined && site !== 'same-origin') return false;
  const origin = header(request, 'origin');
  if (origin === undefined || host === undefined) return false;
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:')
      && isLoopback(url.hostname) && url.host === host;
  } catch {
    return false;
  }
}

/** General safe write check for plugin write endpoints (CSRF / Cross-Site protection, #234, #351) */
export function isSafeWriteRequest(request, ctx = null) {
  const remote = request?.socket?.remoteAddress || request?.connection?.remoteAddress;
  if (!remote || !isLoopback(remote)) return false;

  const host = header(request, 'host');
  if (!isTrustedLocalHost(host, ctx)) return false;

  const site = header(request, 'sec-fetch-site');
  if (site === 'cross-site') return false;

  const origin = header(request, 'origin');

  if (site === 'same-site') {
    if (!origin || !host) return false;
  }

  if (origin) {
    if (origin === 'null') return false;
    try {
      const url = new URL(origin);
      if (host && url.host !== host) return false;
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    } catch {
      return false;
    }
  }

  return true;
}

function validProfileName(value) {
  return typeof value === 'string' && /^[0-9A-Za-z][0-9A-Za-z_-]*$/.test(value);
}

function safePid(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2147483647
    ? value
    : undefined;
}

function parsePackageSpec(value) {
  if (typeof value !== 'string') return undefined;
  const match = value.match(/^((?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*)@([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)$/);
  if (match === null || parseSemver(match[2]) === undefined) return undefined;
  return { packageName: match[1], version: match[2], spec: `${match[1]}@${match[2]}` };
}

function safeRegistryUrl(value) {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return undefined;
    return url.href.endsWith('/') ? url.href : `${url.href}/`;
  } catch {
    return undefined;
  }
}

function profileNameFromArgv(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--profile' && index + 1 < argv.length) return argv[index + 1];
    if (arg.startsWith('--profile=')) return arg.slice('--profile='.length);
  }
  return undefined;
}

function findDshCliEntry() {
  const entry = process.argv[1];
  if (typeof entry !== 'string' || entry === '') return undefined;
  const entryPath = resolve(entry).replace(/\\/g, '/');
  return /(?:^|\/)@deepseek-ai\/dsh\/lib\/bin\.js$/.test(entryPath) ? entry : undefined;
}

function runtime() {
  const profileDir = resolve(process.env.DSH_PROFILE_DIR
    ?? resolve(process.env.DSH_HOME || resolve(homedir(), '.dsh'), 'profiles', 'web'));
  const selected = profileNameFromArgv(process.argv);
  const profileName = validProfileName(selected)
    ? selected
    : validProfileName(basename(profileDir)) ? basename(profileDir) : 'web';
  const cliEntry = findDshCliEntry();
  return cliEntry === undefined ? { profileName, profileDir } : { profileName, profileDir, cliEntry };
}

function parseSemver(value) {
  if (typeof value !== 'string') return undefined;
  const match = value.match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (match === null) return undefined;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4]?.split('.') ?? [],
  };
}

function comparePrerelease(left, right) {
  if (left.length === 0 || right.length === 0) return left.length === right.length ? 0 : left.length === 0 ? 1 : -1;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? -1 : 1;
    if (a === b) continue;
    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) {
      const aNumber = BigInt(a);
      const bNumber = BigInt(b);
      if (aNumber !== bNumber) return aNumber > bNumber ? 1 : -1;
      continue;
    }
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return a > b ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(currentValue, candidateValue) {
  const current = parseSemver(currentValue);
  const candidate = parseSemver(candidateValue);
  if (current === undefined || candidate === undefined) return false;
  for (let index = 0; index < 3; index += 1) {
    if (candidate.core[index] !== current.core[index]) return candidate.core[index] > current.core[index];
  }
  return comparePrerelease(candidate.prerelease, current.prerelease) > 0;
}

async function latestVersion(packageName, registry) {
  if (latestCache?.packageName === packageName && latestCache.registry === registry && Date.now() < latestCache.expiresAt) return latestCache.version;
  try {
    const response = await fetch(`${registry.replace(/\/$/, '')}/${encodeURIComponent(packageName)}/latest`, {
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return undefined;
    const value = await response.json();
    if (typeof value.version !== 'string' || parseSemver(value.version) === undefined) return undefined;
    latestCache = { packageName, registry, version: value.version, expiresAt: Date.now() + VERSION_CACHE_MS };
    return value.version;
  } catch {
    return undefined;
  }
}

async function currentVersion(manifestUrl) {
  const value = JSON.parse(await readFile(manifestUrl, 'utf8'));
  if (typeof value.version !== 'string' || value.version === '') throw new Error('Cannot read current plugin version.');
  return value.version;
}

export async function getUpdateStatus(options, target = runtime()) {
  const current = await currentVersion(options.manifestUrl);
  const latest = await latestVersion(options.packageName, options.registry ?? 'https://registry.npmjs.org');
  return {
    packageName: options.packageName,
    currentVersion: current,
    ...(latest === undefined ? {} : { latestVersion: latest }),
    latestCheckFailed: latest === undefined,
    updateAvailable: latest !== undefined && isNewerVersion(current, latest),
    profileName: target.profileName,
    canAutoUpdate: target.cliEntry !== undefined,
  };
}

export function readLockPid(lockPath) {
  try {
    if (!existsSync(lockPath)) return undefined;
    const stat = statSync(lockPath);
    if (stat.isDirectory()) return undefined;
    const content = readFileSync(lockPath, 'utf8').trim();
    if (!content) return undefined;
    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed.pid === 'number') return safePid(parsed.pid);
    } catch (parseErr) { /* ignore json parse error */ void parseErr }
    if (/^[0-9]+$/.test(content)) return safePid(Number(content));
    const match = content.match(/^pid\s*[:=]\s*([0-9]{1,10})$/i);
    if (match) return safePid(Number(match[1]));
    return undefined;
  } catch {
    return undefined;
  }
}

export function isPidAlive(pid) {
  const safe = safePid(pid);
  if (safe === undefined) return false;
  try {
    process.kill(safe, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

export function checkAndCleanLock(profileDir, childPid) {
  const lockPath = resolve(profileDir, 'package.json.lock');
  if (!existsSync(lockPath)) return { locked: false };
  const pid = readLockPid(lockPath);
  if (pid !== undefined) {
    if (isPidAlive(pid)) {
      if (childPid !== undefined && pid === childPid) {
        try {
          rmSync(lockPath, { recursive: true, force: true });
          return { locked: false, cleaned: true };
        } catch (rmErr) { return { locked: true, pid }; }
      }
      return { locked: true, pid };
    }
    // PID is dead, remove stale lock
    try {
      rmSync(lockPath, { recursive: true, force: true });
      return { locked: false, cleaned: true };
    } catch (rmErr) { return { locked: true, pid }; }
  }
  // Unknown or empty lockfile format
  if (childPid !== undefined) {
    try {
      rmSync(lockPath, { recursive: true, force: true });
      return { locked: false, cleaned: true };
    } catch (parseErr) { /* ignore json parse error */ void parseErr }
  }
  return { locked: true };
}

export async function installExact(target, packageSpec, options = {}) {
  if (typeof target?.cliEntry !== 'string' || !isAbsolute(target.cliEntry)) throw new Error('Automatic update is unavailable in this runtime.');
  const parsedSpec = parsePackageSpec(packageSpec);
  if (parsedSpec === undefined) throw new Error('Invalid package specification for update.');
  if (!validProfileName(target.profileName)) throw new Error('Invalid profile name for update.');
  const registry = safeRegistryUrl(options.registry ?? 'https://registry.npmjs.org/');
  if (registry === undefined) throw new Error('Invalid registry URL for update.');

  const lockStatus = checkAndCleanLock(target.profileDir);
  if (lockStatus.locked) {
    const error = new Error('Another plugin installation is currently in progress.');
    error.status = 409;
    error.statusCode = 409;
    error.code = 'ELOCKED';
    throw error;
  }

  await new Promise((resolvePromise, reject) => {
    // Note: Respect strict ecosystem quarantine policy without age bypass
    const args = [
      '--',
      target.cliEntry, 'plugin', '--profile', target.profileName, 'add',
      `--registry=${registry}`,
      '--',
      parsedSpec.spec,
    ];
    const child = spawn(process.execPath, args, {
      cwd: target.profileDir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    });
    let detail = '';
    child.stdout?.on('data', chunk => { detail = (detail + String(chunk)).slice(-4_000); });
    child.stderr?.on('data', chunk => { detail = (detail + String(chunk)).slice(-4_000); });
    let timedOut = false;
    const timeoutMs = options.timeoutMs ?? UPDATE_TIMEOUT_MS;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch (killErr) { /* best-effort */ void killErr }
      setTimeout(() => {
        try { child.kill('SIGKILL'); } catch (killErr) { /* best-effort */ void killErr }
        checkAndCleanLock(target.profileDir, child.pid);
      }, 500).unref?.();
      reject(new Error('Update timed out; use the normal DSH update flow.'));
    }, timeoutMs);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      if (timedOut) {
        checkAndCleanLock(target.profileDir, child.pid);
        return;
      }
      if (code === 0) resolvePromise();
      else reject(new Error(detail.trim() || `Update exited with code ${String(code)}.`));
    });
  });
}

function json(response, statusCode, value) {
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

export function registerPluginUpdater(ctx, options) {
  const ws = getWebServer(ctx);
  if (!ws || typeof ws.register !== 'function') return;
  let installing = false;
  return ws.register({
    kind: 'exact',
    path: options.endpoint,
    handler: async (request, response, peer) => {
      try {
        const target = runtime();
        if (request.method === 'GET' || request.method === 'HEAD') {
          const payload = await getUpdateStatus(options, target);
          response.writeHead(200, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          });
          response.end(request.method === 'HEAD' ? undefined : JSON.stringify(payload));
          return;
        }
        if (request.method !== 'POST') {
          response.writeHead(405, { allow: 'GET, HEAD, POST' });
          response.end();
          return;
        }
        if (!isTrustedUpdateRequest(request, ctx, peer)) {
          json(response, 403, { error: 'Rejected non-local or cross-origin update request.' });
          return;
        }
        if (installing) {
          json(response, 409, { error: 'This plugin is already updating.' });
          return;
        }
        const lockStatus = checkAndCleanLock(target.profileDir);
        if (lockStatus.locked) {
          json(response, 409, { error: 'Another plugin installation is currently in progress.' });
          return;
        }
        installing = true;
        try {
          const before = await getUpdateStatus(options, target);
          if (before.latestVersion === undefined) {
            json(response, 503, { error: 'The latest version is temporarily unavailable.' });
            return;
          }
          if (!before.updateAvailable) {
            json(response, 200, before);
            return;
          }
          await installExact(target, `${options.packageName}@${before.latestVersion}`, options);
          json(response, 200, {
            ok: true,
            updated: true,
            ...before,
            updatedVersion: before.latestVersion,
            restartRequired: true,
          });
        } finally {
          installing = false;
        }
      } catch (error) {
        if (error?.status === 409 || error?.statusCode === 409) {
          json(response, 409, { error: error.message || 'Another plugin installation is currently in progress.' });
          return;
        }
        ctx.logger?.warn?.(`plugin updater failed: ${String(error)}`);
        json(response, 503, { error: 'Plugin update failed; see server logs.' });
      }
    },
  });
}
