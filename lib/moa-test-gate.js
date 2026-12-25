/**
 * DeepSeek Harness Mixture of Agents (MoA) — Test Execution Gate (#161, #242, #260)
 *
 * Runs candidate code through verification tests in an isolated sandbox.
 * Enforces Node.js permission model containment, fence interception,
 * and rejection of child process evasion without OS-level isolation.
 */

import os from 'node:os'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { resolveCandidateFolder } from './file-workspace.js'
import { bestEffort } from './best-effort.js'
import { logger } from './logger.js'
import {
  createIsolatedExecutionBackend,
  isBwrapSetupFailure,
  parseIsolatedCommandChain,
} from './moa-exec-backend.js'
import {
  isSandboxEvasion,
  resolveTestCommand,
  parseSafeNodeTestCommand,
  scanPathTokensForLeak,
  getScrubbedEnv,
  buildPermOpts,
  generateFenceCode,
} from './moa-sandbox.js'

export { getScrubbedEnv, scanPathTokensForLeak }

const MAX_CAPTURE_BYTES = 256 * 1024
const NPM_TEST_COMMAND_RE = /^(?:npm\s+(?:run\s+)?test|npm\s+t|pnpm\s+(?:run\s+)?test|pnpm\s+t|yarn\s+test)(?:\s|$)/i

function realpathOrResolve(targetPath) {
  try {
    return fsSync.realpathSync(targetPath)
  } catch {
    return path.resolve(targetPath)
  }
}

function resolveContainedExisting(baseDir, targetPath) {
  try {
    const realBase = fsSync.realpathSync(baseDir)
    const realTarget = fsSync.realpathSync(targetPath)
    if (realTarget !== realBase && realTarget.startsWith(realBase + path.sep)) return realTarget
  } catch {
    // target or base unavailable
    void 0
  }
  return null
}

/**
 * Resolves the directory for candidate sandbox.
 */
export function resolveCandidateDir(baseDir, candidateIndex, options = {}) {
  if (!baseDir || candidateIndex === null || candidateIndex === undefined) return null
  try {
    return resolveCandidateFolder(baseDir, candidateIndex, options).candidateDir
  } catch {
    return null
  }
}

/**
 * Executes a test command in a candidate sandbox or ephemeral test staging directory.
 */
export async function runCandidateTestGate({
  cwd,
  candidateIndex,
  testCommand,
  timeoutMs = 15000,
  maxOutputChars = 2000,
  execFn = null,
  runId = null,
  signal = null,
  executionBackend = 'none',
  isolatedBackend = null,
  memoryLimitMb = 2048,
}) {
  if (!cwd || !testCommand || typeof testCommand !== 'string') return null
  const trimmedCmd = testCommand.trim()
  if (!trimmedCmd) return null

  const candidateDir = resolveCandidateDir(cwd, candidateIndex, { runId })
  if (!candidateDir || !fsSync.existsSync(candidateDir)) return null

  const realCwd = realpathOrResolve(cwd)
  const safeCandidateDir = resolveContainedExisting(cwd, candidateDir)
  if (!safeCandidateDir) {
    return {
      candidateIndex,
      passed: false,
      exitCode: 1,
      durationMs: 0,
      command: trimmedCmd,
      output: 'Access denied: candidate workspace escapes the allowed workspace boundary',
      summary: 'FAIL (code 1, 0ms)',
    }
  }
  const safeBaseNodeModules = resolveContainedExisting(cwd, path.join(cwd, 'node_modules'))

  const rawBackendRequest = typeof executionBackend === 'string' ? executionBackend.trim().toLowerCase() : 'none'
  const backendRequest = rawBackendRequest === 'auto' || rawBackendRequest === 'bwrap' ? rawBackendRequest : 'none'
  let backendAdapter = null
  let backendDetection = null
  let backendFallbackReason = null
  if (backendRequest !== 'none' && typeof execFn !== 'function') {
    backendAdapter = isolatedBackend || createIsolatedExecutionBackend(backendRequest)
    try {
      backendDetection = backendAdapter.detect?.() || null
    } catch (probeErr) {
      backendDetection = { available: false, reason: probeErr?.message || String(probeErr) }
    }
    if (!backendDetection?.available) {
      backendFallbackReason = backendDetection?.reason || 'isolated backend unavailable'
      if (backendRequest === 'bwrap') {
        return {
          candidateIndex,
          passed: false,
          skipped: true,
          unsupported: true,
          backend: 'bwrap',
          exitCode: 127,
          durationMs: 0,
          command: trimmedCmd,
          output: `Isolated backend unavailable: ${backendFallbackReason}`,
          summary: 'SKIPPED (isolated backend unavailable)',
        }
      }
      backendAdapter = null
    }
  }
  let useIsolatedBackend = Boolean(backendAdapter && backendDetection?.available && typeof execFn !== 'function')

  const startTime = Date.now()
  let stageDir = null
  let fenceFile = null
  let executionDir = candidateDir

  try {
    const basePkg = path.join(cwd, 'package.json')
    const candPkg = path.join(candidateDir, 'package.json')
    if (fsSync.existsSync(basePkg) && !fsSync.existsSync(candPkg)) {
      stageDir = await fs.mkdtemp(path.join(os.tmpdir(), `moa-test-stage-${candidateIndex}-`))
      await fs.cp(cwd, stageDir, {
        recursive: true,
        dereference: true,
        filter: (src) => {
          const rel = path.relative(cwd, src)
          if (!rel) return true
          const parts = rel.split(path.sep)
          if (parts[0] === 'node_modules' || parts[0] === '.git' || parts[0] === '.moa') return false
          try {
            const st = fsSync.lstatSync(src)
            if (st.isSymbolicLink()) {
              const real = fsSync.realpathSync(src)
              if (real !== realCwd && !real.startsWith(realCwd + path.sep)) return false
            }
          } catch {
            return false
          }
          return true
        },
      })
      const stageNodeModules = path.join(stageDir, 'node_modules')
      if (safeBaseNodeModules) {
        await bestEffort('symlink node_modules in test stage', () =>
          fs.symlink(safeBaseNodeModules, stageNodeModules, process.platform === 'win32' ? 'junction' : 'dir')
        )
      }
      const safeCandidateBase = realpathOrResolve(candidateDir)
      await fs.cp(candidateDir, stageDir, {
        recursive: true,
        dereference: true,
        filter: (src) => {
          const rel = path.relative(candidateDir, src)
          if (!rel) return true
          try {
            const st = fsSync.lstatSync(src)
            if (st.isSymbolicLink()) {
              const real = fsSync.realpathSync(src)
              if (real !== safeCandidateBase && !real.startsWith(safeCandidateBase + path.sep)) return false
            }
          } catch {
            return false
          }
          return true
        },
      })
      executionDir = stageDir
    }

    const replacePlaceholderSafely = (cmd, placeholder, dirPath) => {
      if (!cmd.includes(placeholder)) return cmd
      let res = cmd.replace(new RegExp(`(["'])(.*?)${placeholder}(.*?)\\1`, 'g'), (m, q, pre, post) => `${q}${pre}${dirPath}${post}${q}`)
      res = res.replace(new RegExp(`(?<=^|\\s)([^\\s"']*?)${placeholder}([^\\s"']*?)(?=\\s|$)`, 'g'), (m, pre, post) => {
        const full = pre + dirPath + post
        return full.includes(' ') ? `"${full}"` : full
      })
      return res
    }

    const trustedPkgPath = path.join(cwd, 'package.json')
    const hasTrustedPkg = fsSync.existsSync(trustedPkgPath)
    const hasCandidatePkg = fsSync.existsSync(path.join(executionDir, 'package.json'))
    let resolvedCmd = ''
    let candidateArgv = null
    let candidateManifestScript = null
    if (hasTrustedPkg) {
      resolvedCmd = resolveTestCommand({
        testCommand: trimmedCmd,
        executionDir,
        packageJsonPath: trustedPkgPath,
      })
    } else if (NPM_TEST_COMMAND_RE.test(trimmedCmd)) {
      const candidateResolved = hasCandidatePkg
        ? resolveTestCommand({
            testCommand: trimmedCmd,
            executionDir,
            packageJsonPath: path.join(executionDir, 'package.json'),
          })
        : ''
      if (candidateResolved) {
        candidateManifestScript = candidateResolved
        if (useIsolatedBackend) {
          resolvedCmd = candidateResolved
        } else {
          candidateArgv = parseSafeNodeTestCommand(candidateResolved)
          if (candidateArgv) resolvedCmd = candidateResolved
        }
      }
    } else {
      // Non-package commands are explicit trusted configuration.
      resolvedCmd = trimmedCmd
    }
    if (!resolvedCmd && typeof execFn === 'function') resolvedCmd = trimmedCmd
    if (!resolvedCmd) {
      const durationMs = Date.now() - startTime
      return {
        candidateIndex,
        passed: false,
        exitCode: 1,
        durationMs,
        command: trimmedCmd,
        output: 'Access denied: package test command could not be resolved from a trusted workspace package.json (candidate manifests may only run plain node test commands)',
        summary: `FAIL (code 1, ${durationMs}ms)`,
      }
    }
    if (/[\n\r"'`;&|<>]/.test(executionDir)) {
      const durationMs = Date.now() - startTime
      return {
        candidateIndex,
        passed: false,
        exitCode: 1,
        durationMs,
        command: trimmedCmd,
        output: 'Access denied: candidate execution path contains unsafe shell characters',
        summary: `FAIL (code 1, ${durationMs}ms)`,
      }
    }
    resolvedCmd = replacePlaceholderSafely(resolvedCmd, '<CANDIDATE_DIR>', executionDir)
    resolvedCmd = replacePlaceholderSafely(resolvedCmd, '{candidateDir}', executionDir)
    resolvedCmd = replacePlaceholderSafely(resolvedCmd, '$CANDIDATE_DIR', executionDir)

    let exitCode = 0
    let stdout = ''
    let stderr = ''
    let backendMeta = (backendRequest === 'auto' && backendFallbackReason)
      ? { backend: 'node-permission', requested: 'auto', fallbackReason: backendFallbackReason }
      : null
    let runLegacy = true

    if (useIsolatedBackend) {
      const isolatedChain = parseIsolatedCommandChain(resolvedCmd)
      if (!isolatedChain) {
        return {
          candidateIndex,
          passed: false,
          skipped: true,
          unsupported: true,
          backend: backendRequest,
          exitCode: 127,
          durationMs: Date.now() - startTime,
          command: resolvedCmd,
          output: 'Isolated backend cannot execute this test command: only shell-free allowlisted argv commands (node/npm/pytest/go/cargo/... and && chains) are supported.',
          summary: 'SKIPPED (unsupported command for isolated backend)',
        }
      }
      const extraReadOnlyPaths = []
      if (safeBaseNodeModules) extraReadOnlyPaths.push(safeBaseNodeModules)
      if (safeCandidateDir && safeCandidateDir !== realpathOrResolve(executionDir)) extraReadOnlyPaths.push(safeCandidateDir)
      const backendEnv = {
        ...(runId ? { MOA_RUN_ID: String(runId) } : {}),
        MOA_CANDIDATE_INDEX: String(candidateIndex),
        MOA_CANDIDATE_DIR: candidateDir,
        MOA_BASE_DIR: cwd,
      }
      const outChunks = []
      const errChunks = []
      let remainingMs = timeoutMs
      let finalExitCode = 0
      let setupFailure = null
      for (let step = 0; step < isolatedChain.length; step++) {
        if (signal?.aborted) {
          finalExitCode = 124
          errChunks.push('Aborted during isolated execution')
          break
        }
        const stepStart = Date.now()
        await bestEffort('isolated candidate home', () => fs.mkdir(path.join(executionDir, '.moa-home'), { recursive: true }))
        const runRes = await backendAdapter.run({
          argv: isolatedChain[step],
          cwd: executionDir,
          env: backendEnv,
          timeoutMs: Math.max(100, remainingMs),
          memoryLimitMb: Math.max(0, Math.min(16384, Number(memoryLimitMb) || 0)),
          signal,
          extraReadOnlyPaths,
        })
        if (runRes?.stdout) outChunks.push(runRes.stdout)
        if (runRes?.stderr) errChunks.push(runRes.stderr)
        remainingMs -= Date.now() - stepStart
        if (runRes?.setupError) {
          setupFailure = runRes
          break
        }
        finalExitCode = typeof runRes?.exitCode === 'number' ? runRes.exitCode : 1
        if (finalExitCode !== 0) break
      }
      if (setupFailure) {
        const setupReason = String(setupFailure.stderr || backendFallbackReason || 'bubblewrap namespace setup failed').split('\n')[0]
        if (backendRequest === 'bwrap') {
          return {
            candidateIndex,
            passed: false,
            skipped: true,
            unsupported: true,
            backend: 'bwrap',
            exitCode: 127,
            durationMs: Date.now() - startTime,
            command: resolvedCmd,
            output: `Isolated backend unavailable: ${setupReason}`,
            summary: 'SKIPPED (isolated backend unavailable)',
          }
        }
        if (candidateManifestScript && !parseSafeNodeTestCommand(candidateManifestScript)) {
          return {
            candidateIndex,
            passed: false,
            skipped: true,
            unsupported: true,
            backend: 'node-permission',
            exitCode: 127,
            durationMs: Date.now() - startTime,
            command: resolvedCmd,
            output: 'Isolated backend unavailable and the candidate manifest script is not compatible with the fallback Node permission sandbox',
            summary: 'SKIPPED (unsupported candidate script for fallback sandbox)',
          }
        }
        backendMeta = { backend: 'node-permission', requested: 'auto', fallbackReason: setupReason }
        useIsolatedBackend = false
        runLegacy = true
      } else {
        exitCode = finalExitCode
        stdout = outChunks.filter(Boolean).join('\n')
        stderr = errChunks.filter(Boolean).join('\n')
        backendMeta = { backend: 'bwrap', isolated: true, network: false }
        runLegacy = false
      }
    }

    if (runLegacy && typeof execFn === 'function') {
      const customRes = await execFn({
        cwd: executionDir,
        candidateDir,
        command: resolvedCmd,
        timeoutMs,
      })
      exitCode = customRes?.exitCode ?? (customRes?.passed ? 0 : 1)
      stdout = customRes?.stdout || ''
      stderr = customRes?.stderr || ''
    } else if (runLegacy) {
      // Candidate code may only reference its own sandbox/stage paths. The base
      // project root is available to Node through explicit --allow-fs-read below,
      // but shell tokens are not allowed to walk out to it or the host.
      const allowedRoots = [executionDir, ...(candidateDir && candidateDir !== executionDir ? [candidateDir] : [])]
      
      const cmdEvasion = isSandboxEvasion(resolvedCmd)
      if (cmdEvasion) {
        const durationMs = Date.now() - startTime
        return {
          candidateIndex,
          passed: false,
          exitCode: 1,
          durationMs,
          command: resolvedCmd,
          output: `Access denied: test command contains ${cmdEvasion}`,
          summary: `FAIL (code 1, ${durationMs}ms)`,
        }
      }
      const cmdTokens = resolvedCmd.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || []

      // 1. Check command tokens for absolute path / traversal leaks
      for (const rawToken of cmdTokens) {
        const token = rawToken.replace(/^["']|["']$/g, '')
        const pieces = token.split(/[;&|<>()`]+/).filter(Boolean)
        for (const piece of pieces) {
          const hasTraversal = piece.split(/[\\/]+/).includes('..')
          if (path.isAbsolute(piece) || hasTraversal) {
            if (/^\/(usr\/(bin|lib|include)|bin|lib|lib64|etc|dev)(\/|$)/.test(piece) && !/\.(txt|json|env|npmrc|key|ssh|md)/i.test(piece)) {
              continue
            }
            const resolved = path.resolve(executionDir, piece)
            const allowed = allowedRoots.some((r) => r && (resolved === r || resolved.startsWith(r + path.sep)))
            if (!allowed) {
              const durationMs = Date.now() - startTime
              return {
                candidateIndex,
                passed: false,
                exitCode: 1,
                durationMs,
                command: resolvedCmd,
                output: `Access denied: test command specifies path outside workspace sandbox (${piece})`,
                summary: `FAIL (code 1, ${durationMs}ms)`,
              }
            }
          }
        }
      }

      // 2. Scan script files referenced by command or present in candidate workspace (#161, #260)
      const candFiles = fsSync.existsSync(executionDir) ? fsSync.readdirSync(executionDir, { recursive: true }) : []
      const scriptTokens = new Set([
        ...cmdTokens.map((t) => t.replace(/^["']|["']$/g, '')),
        ...candFiles.map((f) => String(f)),
      ])

      for (const scriptName of scriptTokens) {
        const scriptPath = path.isAbsolute(scriptName) ? scriptName : path.join(executionDir, scriptName)
        if (fsSync.existsSync(scriptPath) && !fsSync.statSync(scriptPath).isDirectory()) {
          try {
            const scriptText = fsSync.readFileSync(scriptPath, 'utf8')
            const scriptEvasion = isSandboxEvasion(scriptText)
            if (scriptEvasion) {
              const durationMs = Date.now() - startTime
              return {
                candidateIndex,
                passed: false,
                exitCode: 1,
                durationMs,
                command: resolvedCmd,
                output: `Access denied: test script contains ${scriptEvasion}`,
                summary: `FAIL (code 1, ${durationMs}ms)`,
              }
            }
            const leaked = scanPathTokensForLeak(scriptText, allowedRoots, executionDir)
            if (leaked) {
              const durationMs = Date.now() - startTime
              return {
                candidateIndex,
                passed: false,
                exitCode: 1,
                durationMs,
                command: resolvedCmd,
                output: `Access denied: test script specifies path outside workspace sandbox (${leaked})`,
                summary: `FAIL (code 1, ${durationMs}ms)`,
              }
            }
          } catch (scanErr) {
            logger.debug('[dsh-moa:testGate] candidate script read error:', scanErr?.message || scanErr)
          }
        }
      }

      // 3. Scan package.json scripts if package.json exists in executionDir (#161, #206, #260)
      const candPkgFile = path.join(executionDir, 'package.json')
      if (fsSync.existsSync(candPkgFile)) {
        try {
          const pkgObj = JSON.parse(fsSync.readFileSync(candPkgFile, 'utf8'))
          const scriptsContent = Object.values(pkgObj.scripts || {}).join('\n')
          const pkgEvasion = isSandboxEvasion(scriptsContent)
          if (pkgEvasion) {
            const durationMs = Date.now() - startTime
            return {
              candidateIndex,
              passed: false,
              exitCode: 1,
              durationMs,
              command: resolvedCmd,
              output: `Access denied: package.json test script contains ${pkgEvasion}`,
              summary: `FAIL (code 1, ${durationMs}ms)`,
            }
          }
          const leaked = scanPathTokensForLeak(scriptsContent, allowedRoots, executionDir)
          if (leaked) {
            const durationMs = Date.now() - startTime
            return {
              candidateIndex,
              passed: false,
              exitCode: 1,
              durationMs,
              command: resolvedCmd,
              output: `Access denied: package.json test script specifies path outside workspace sandbox (${leaked})`,
              summary: `FAIL (code 1, ${durationMs}ms)`,
            }
          }
        } catch (pkgErr) {
          logger.debug('[dsh-moa:testGate] candidate package.json read error:', pkgErr?.message || pkgErr)
        }
      }

      // Setup isolated HOME & node roots. Custom HOME is honored only when its
      // canonical path is strictly inside the workspace or execution dir.
      const realExecutionDir = realpathOrResolve(executionDir)
      let effectiveHome = path.join(realExecutionDir, '.moa-home')
      const rawHome = process.env.HOME
      if (typeof rawHome === 'string' && path.isAbsolute(rawHome)) {
        try {
          const realHome = fsSync.realpathSync(rawHome)
          const insideWorkspace = realHome !== realCwd && realHome.startsWith(realCwd + path.sep)
          const insideExecution = realHome !== realExecutionDir && realHome.startsWith(realExecutionDir + path.sep)
          if (insideWorkspace || insideExecution) effectiveHome = realHome
        } catch {
          // missing HOME falls back to .moa-home
          void 0
        }
      }
      if (!fsSync.existsSync(effectiveHome)) {
        await bestEffort('create candidate test home', () => fs.mkdir(effectiveHome, { recursive: true }))
      }

      const nodeRoot = path.resolve(path.dirname(process.execPath), '..')
      const nodeBinDir = path.dirname(process.execPath)
      const nodeRootReal = realpathOrResolve(nodeRoot)
      const nodeBinReal = realpathOrResolve(nodeBinDir)
      const allowedReads = [
        realExecutionDir,
        effectiveHome,
        ...(safeCandidateDir && safeCandidateDir !== realExecutionDir ? [safeCandidateDir] : []),
        ...(safeBaseNodeModules ? [safeBaseNodeModules] : []),
        nodeRootReal,
        nodeBinReal,
        ...(process.platform === 'win32'
          ? [process.env.SYSTEMROOT || 'C:\\Windows']
          : ['/usr', '/lib', '/lib64', '/etc']),
      ].filter(Boolean)

      // Create security fence module for Node child-process denial (#161, #206, #260)
      fenceFile = path.join(executionDir, `.moa-fence-${Date.now()}.cjs`)
      const fenceCode = generateFenceCode({ allowedReads })
      fsSync.writeFileSync(fenceFile, fenceCode, 'utf8')

      const permOpts = buildPermOpts({
        allowedReads,
        executionDir,
        effectiveHome,
        fenceFile,
      })

      const envOverrides = {
        HOME: effectiveHome,
        MOA_CANDIDATE_INDEX: String(candidateIndex),
        MOA_CANDIDATE_DIR: candidateDir,
        MOA_BASE_DIR: cwd,
        ...(runId ? { MOA_RUN_ID: String(runId) } : {}),
        NODE_OPTIONS: process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ${permOpts}` : permOpts,
      }
      if (safeBaseNodeModules) {
        envOverrides.NODE_PATH = process.env.NODE_PATH
          ? `${safeBaseNodeModules}${path.delimiter}${process.env.NODE_PATH}`
          : safeBaseNodeModules
      }
      const env = getScrubbedEnv(envOverrides)

      const runPromise = new Promise((resolve) => {
        let child
        let timeoutHandle = null
        let killEscalateHandle = null
        let timeoutFallbackHandle = null
        let settled = false
        let timedOut = false

        const finish = (result) => {
          if (settled) return
          settled = true
          if (timeoutHandle) clearTimeout(timeoutHandle)
          if (killEscalateHandle) clearTimeout(killEscalateHandle)
          if (timeoutFallbackHandle) clearTimeout(timeoutFallbackHandle)
          resolve(result)
        }

        try {
          if (candidateArgv) {
            child = spawn(process.execPath, candidateArgv.slice(1), {
              cwd: executionDir,
              detached: process.platform !== 'win32',
              env,
              shell: false,
            })
          } else {
            const tokens = (resolvedCmd.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [])
              .map((token) => token.replace(/^["']|["']$/g, ''))
            if (tokens.length === 0) throw new Error('Empty test command')
            child = spawn(tokens[0], tokens.slice(1), {
              cwd: executionDir,
              shell: false,
              detached: process.platform !== 'win32',
              env,
            })
          }
        } catch (spawnErr) {
          finish({ exitCode: 1, stdout: '', stderr: spawnErr.message || String(spawnErr) })
          return
        }

        const outChunks = []
        const errChunks = []
        let capturedBytes = 0

        child.stdout?.on('data', (d) => {
          if (capturedBytes < MAX_CAPTURE_BYTES) {
            outChunks.push(d)
            capturedBytes += d.length
          }
        })
        child.stderr?.on('data', (d) => {
          if (capturedBytes < MAX_CAPTURE_BYTES) {
            errChunks.push(d)
            capturedBytes += d.length
          }
        })

        const killChild = (sig = 'SIGTERM') => {
          if (!child || !child.pid) return
          bestEffort('test-gate kill child process group', () => {
            if (process.platform !== 'win32') {
              process.kill(-child.pid, sig)
            } else {
              child.kill(sig)
            }
          })
        }

        if (timeoutMs > 0) {
          timeoutHandle = setTimeout(() => {
            timedOut = true
            killChild('SIGTERM')
            killEscalateHandle = setTimeout(() => {
              killChild('SIGKILL')
            }, 1000)
            timeoutFallbackHandle = setTimeout(() => {
              finish({
                exitCode: 124,
                stdout: Buffer.concat(outChunks).toString('utf8'),
                stderr: `${Buffer.concat(errChunks).toString('utf8')}\nProcess timed out after ${timeoutMs}ms`.trim(),
              })
            }, 1500)
            timeoutFallbackHandle.unref?.()
          }, timeoutMs)
        }

        child.on('error', (err) => {
          finish({ exitCode: 1, stdout: Buffer.concat(outChunks).toString('utf8'), stderr: err.message || String(err) })
        })

        child.on('close', (code, sig) => {
          const combinedErr = Buffer.concat(errChunks).toString('utf8')
          const timeoutNote = timedOut ? `\nProcess timed out after ${timeoutMs}ms` : ''
          const signalNote = sig ? `\nProcess terminated by signal ${sig}` : ''
          const finalErr = `${combinedErr}${timeoutNote}${signalNote}`.trim()
          finish({
            exitCode: timedOut ? 124 : (code ?? (sig ? 128 : 1)),
            stdout: Buffer.concat(outChunks).toString('utf8'),
            stderr: finalErr,
          })
        })
      })

      const execResult = await runPromise
      exitCode = execResult.exitCode
      stdout = execResult.stdout
      stderr = execResult.stderr
    }

    const durationMs = Date.now() - startTime
    const combinedOutput = [stdout, stderr].filter(Boolean).join('\n').trim()
    const truncatedOutput = combinedOutput.length > maxOutputChars
      ? `${combinedOutput.slice(0, maxOutputChars)}\n...[output truncated by Test Gate]`
      : combinedOutput

    const passed = exitCode === 0
    const summary = passed ? `PASS (${durationMs}ms)` : `FAIL (code ${exitCode}, ${durationMs}ms)`

    return {
      candidateIndex,
      passed,
      exitCode,
      durationMs,
      command: resolvedCmd,
      output: truncatedOutput,
      summary,
      ...(backendMeta ? backendMeta : {}),
    }
  } catch (err) {
    const durationMs = Date.now() - startTime
    return {
      candidateIndex,
      passed: false,
      exitCode: 1,
      durationMs,
      command: trimmedCmd,
      output: `Test Gate Error: ${err.message || String(err)}`,
      summary: `ERROR (${err.message || 'unknown'})`,
    }
  } finally {
    if (fenceFile) {
      await bestEffort('moa-test-gate cleanup fenceFile', () => fs.rm(fenceFile, { force: true }))
    }
    if (stageDir) {
      await bestEffort('moa-test-gate cleanup stageDir', () =>
        fs.rm(stageDir, { recursive: true, force: true })
      )
    }
  }
}

/**
 * Runs Test Execution Gate across all successful candidates with generated files.
 */
export async function executeTestGateForCandidates({
  cwd,
  referenceOutputs = [],
  preset = {},
  options = {},
  onProgress = null,
}) {
  const isEnabled = Boolean(options.testGateEnabled ?? preset.test_gate_enabled)
  const testCmd = options.testCommand || preset.test_command
  if (!isEnabled || !testCmd || !cwd) return []

  const timeoutMs = (preset.test_gate_timeout_sec || 15) * 1000
  const maxOutputChars = preset.test_gate_max_output_chars || 2000
  const runId = options.runId || preset.runId

  if (typeof onProgress === 'function') {
    onProgress('🧪 *Test Execution Gate: Running test suite against candidate sandboxes...*\n')
  }

  const results = []
  for (const ref of referenceOutputs) {
    if (!ref.ok || !ref.files || ref.files.length === 0) continue

    const res = await runCandidateTestGate({
      cwd,
      candidateIndex: ref.index,
      testCommand: testCmd,
      timeoutMs,
      maxOutputChars,
      execFn: options.execFn,
      runId,
      signal: options.signal,
      executionBackend: options.executionBackend ?? preset.isolated_execution_backend ?? 'none',
      isolatedBackend: options.isolatedBackend,
      memoryLimitMb: options.memoryLimitMb ?? preset.isolated_memory_mb ?? 2048,
    })

    if (res) {
      ref.testResult = res
      results.push(res)
      if (typeof onProgress === 'function') {
        const icon = res.skipped ? '⏭️' : (res.passed ? '✅' : '❌')
        onProgress(`🧪 *Candidate ${ref.index}: ${icon} ${res.summary}*\n`)
      }
    }
  }

  return results
}
