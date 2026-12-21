import * as yaml from 'js-yaml';
import type { LevelScenario } from '../types/gke';

export interface ContainerShellSession {
  podName: string;
  containerName: string;
  image: string;
  mode: 'exec' | 'debug' | 'run';
  cwd: string;
  prompt: string;
}

interface ParsedContainerInfo {
  name: string;
  image: string;
  workingDir: string;
  command: string[];
  args: string[];
  env: Record<string, string>;
  mounts: string[];
}

interface VirtualFs {
  dirs: Map<string, Set<string>>;
  files: Map<string, string>;
  env: Record<string, string>;
  container: ParsedContainerInfo;
  fixedPaths: string[];
}

function getPodSpec(yamlText: string): Record<string, unknown> | undefined {
  try {
    const doc = yaml.loadAll(yamlText).find(Boolean) as Record<string, unknown> | undefined;
    if (!doc) return undefined;
    const spec = doc.spec as Record<string, unknown> | undefined;
    if (!spec) return undefined;
    if (spec.template && typeof spec.template === 'object') {
      return (spec.template as Record<string, unknown>).spec as Record<string, unknown> | undefined;
    }
    if (spec.jobTemplate && typeof spec.jobTemplate === 'object') {
      const jt = spec.jobTemplate as Record<string, unknown>;
      const jtSpec = jt.spec as Record<string, unknown> | undefined;
      const tpl = jtSpec?.template as Record<string, unknown> | undefined;
      return tpl?.spec as Record<string, unknown> | undefined;
    }
    return spec;
  } catch {
    return undefined;
  }
}

export function extractPrimaryContainer(yamlText: string, fallbackName: string): ParsedContainerInfo {
  const podSpec = getPodSpec(yamlText);
  const containers = podSpec?.containers as Array<Record<string, unknown>> | undefined;
  const c = Array.isArray(containers) && containers.length > 0 ? containers[0] : undefined;

  const envMap: Record<string, string> = {};
  const rawEnv = c?.env as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(rawEnv)) {
    for (const item of rawEnv) {
      if (typeof item?.name === 'string') {
        envMap[item.name] = item.value !== undefined ? String(item.value) : '<from-valueFrom>';
      }
    }
  }

  const mounts: string[] = [];
  const rawMounts = c?.volumeMounts as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(rawMounts)) {
    for (const m of rawMounts) {
      if (typeof m?.mountPath === 'string') mounts.push(m.mountPath);
    }
  }

  const toStrArray = (val: unknown): string[] =>
    Array.isArray(val) ? val.map((x) => String(x)) : [];

  return {
    name: typeof c?.name === 'string' ? c.name : fallbackName.replace(/-[a-z0-9]{5}$/, '').replace(/-\d+$/, '') || 'app',
    image: typeof c?.image === 'string' ? c.image : 'us-docker.pkg.dev/acme/app:latest',
    workingDir: typeof c?.workingDir === 'string' ? c.workingDir : '/app',
    command: toStrArray(c?.command),
    args: toStrArray(c?.args),
    env: envMap,
    mounts,
  };
}

function normalizePath(path: string, cwd: string): string {
  const raw = path.startsWith('/') ? path : `${cwd}/${path}`;
  const parts = raw.split('/').filter(Boolean);
  const stack: string[] = [];
  for (const p of parts) {
    if (p === '.') continue;
    if (p === '..') stack.pop();
    else stack.push(p);
  }
  return '/' + stack.join('/');
}

function ensureDir(dirs: Map<string, Set<string>>, dirPath: string): void {
  const clean = normalizePath(dirPath, '/');
  if (!dirs.has(clean)) dirs.set(clean, new Set());
  if (clean === '/') return;
  const idx = clean.lastIndexOf('/');
  const parent = idx === 0 ? '/' : clean.slice(0, idx);
  const base = clean.slice(idx + 1);
  ensureDir(dirs, parent);
  dirs.get(parent)!.add(base);
}

function addFile(fs: VirtualFs, filePath: string, content: string): void {
  const clean = normalizePath(filePath, '/');
  const idx = clean.lastIndexOf('/');
  const parent = idx === 0 ? '/' : clean.slice(0, idx);
  const base = clean.slice(idx + 1);
  ensureDir(fs.dirs, parent);
  fs.dirs.get(parent)!.add(base);
  fs.files.set(clean, content);
}

function isAbsoluteUnixPath(token: string): boolean {
  return /^\/[a-zA-Z0-9._\-/]+$/.test(token) && !token.includes('//');
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern
    .replace(/^["']|["']$/g, '')
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i');
}

function buildVirtualFs(level: LevelScenario, currentYaml: string, isSolved: boolean): VirtualFs {
  const current = extractPrimaryContainer(currentYaml, level.kubectl.podName);
  const fixed = extractPrimaryContainer(level.fixedYaml, level.kubectl.podName);

  const dirs = new Map<string, Set<string>>();
  const files = new Map<string, string>();
  const fs: VirtualFs = {
    dirs,
    files,
    env: {
      PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/app/bin',
      HOME: '/root',
      HOSTNAME: level.kubectl.podName,
      ...current.env,
    },
    container: current,
    fixedPaths: [],
  };

  for (const d of ['/', '/bin', '/usr', '/usr/bin', '/usr/local', '/usr/local/bin', '/etc', '/app', '/var', '/var/log', '/tmp']) {
    ensureDir(dirs, d);
  }

  addFile(fs, '/bin/sh', '[binary ELF]');
  addFile(fs, '/usr/bin/env', '[binary ELF]');
  addFile(fs, '/usr/bin/find', '[binary ELF]');
  addFile(fs, '/etc/os-release', 'PRETTY_NAME="Alpine Linux v3.19"\nID=alpine\nVERSION_ID=3.19');
  addFile(fs, '/etc/resolv.conf', `search ${level.kubectl.namespace}.svc.cluster.local svc.cluster.local cluster.local\nnameserver 10.48.0.10\noptions ndots:5`);
  addFile(
    fs,
    '/var/log/app.log',
    isSolved
      ? '[INFO] Service healthy and responding to probes (HTTP 200 OK).'
      : level.kubectl.logsOutput
  );

  // Add volume mount directories from both current and fixed specs
  for (const m of [...current.mounts, ...fixed.mounts]) {
    if (isAbsoluteUnixPath(m)) {
      ensureDir(dirs, m);
      addFile(fs, `${m}/.mounted`, '# volume mount directory');
    }
  }

  // Add workingDir from fixed spec so users inspecting the container see the real layout
  if (isAbsoluteUnixPath(fixed.workingDir)) {
    ensureDir(dirs, fixed.workingDir);
  }

  // Add real executables/scripts from fixedYaml command & args (do NOT add broken missing paths!)
  const candidateTokens = [...fixed.command, ...fixed.args];
  for (const tok of candidateTokens) {
    if (!isAbsoluteUnixPath(tok)) continue;
    // Skip paths that are obviously config/socket/flags unless file-like
    if (tok === '/' || tok === '/bin/sh' || tok === '/bin/bash') continue;
    addFile(
      fs,
      tok,
      `#!/bin/sh\n# Executable bundled in image ${fixed.image}\n# Container entrypoint: ${tok}\nexec /app/server "$@"`
    );
    fs.fixedPaths.push(tok);
  }

  // Guarantee /app has something realistic to browse
  if (!dirs.has('/app/bin') && fs.fixedPaths.some((p) => p.startsWith('/app/'))) {
    ensureDir(dirs, '/app/bin');
  }
  if ((dirs.get('/app')?.size ?? 0) === 0) {
    addFile(fs, '/app/README', `Application image: ${current.image}`);
  }

  return fs;
}

export function buildContainerShellPrompt(session: ContainerShellSession): string {
  const host = session.mode === 'debug'
    ? `${session.podName}-debug`
    : session.mode === 'run'
      ? 'debug-tmp'
      : session.podName;
  const user = session.mode === 'debug' ? 'root' : session.containerName;
  return `${user}@${host}:${session.cwd}#`;
}

export function createContainerShellSession(
  level: LevelScenario,
  currentYaml: string,
  podName: string,
  mode: 'exec' | 'debug' | 'run'
): ContainerShellSession {
  const c = extractPrimaryContainer(currentYaml, podName);
  const cwd = mode === 'exec' && isAbsoluteUnixPath(c.workingDir) ? c.workingDir : '/';
  const session: ContainerShellSession = {
    podName,
    containerName: c.name,
    image: c.image,
    mode,
    cwd,
    prompt: '',
  };
  session.prompt = buildContainerShellPrompt(session);
  return session;
}

export interface ContainerCmdResult {
  output: string;
  nextSession: ContainerShellSession | null;
}

export function runContainerCommand(
  rawInput: string,
  session: ContainerShellSession,
  level: LevelScenario,
  currentYaml: string,
  isSolved: boolean
): ContainerCmdResult {
  const trimmed = rawInput.trim();
  if (!trimmed) return { output: '', nextSession: session };

  const tokens = trimmed.split(/\s+/);
  const cmd = tokens[0];
  const args = tokens.slice(1);
  const fs = buildVirtualFs(level, currentYaml, isSolved);

  if (cmd === 'exit' || cmd === 'logout' || cmd === 'quit') {
    return {
      output: 'exit\n[Returned to GKE Cloud Shell]',
      nextSession: null,
    };
  }

  if (cmd === 'help') {
    return {
      nextSession: session,
      output: [
        `Simulated container shell (${session.mode} · image: ${session.image}):`,
        '  ls [-la] [path]          list directory contents',
        '  cd <dir>                 change directory',
        '  pwd                      print working directory',
        '  find / -name <pattern>   search files in the container image',
        '  which <name>             locate an executable inside the container',
        '  cat <file>               read a file (e.g. /var/log/app.log, /etc/os-release)',
        '  env / printenv           inspect container environment variables',
        '  ps                       list running processes',
        '  whoami / id              show current user',
        '  exit                     return to GKE Cloud Shell',
      ].join('\n'),
    };
  }

  if (cmd === 'pwd') {
    return { output: session.cwd, nextSession: session };
  }

  if (cmd === 'whoami') {
    return { output: session.mode === 'debug' ? 'root' : 'appuser', nextSession: session };
  }

  if (cmd === 'id') {
    return {
      output: session.mode === 'debug'
        ? 'uid=0(root) gid=0(root) groups=0(root)'
        : 'uid=1000(appuser) gid=1000(appuser) groups=1000(appuser)',
      nextSession: session,
    };
  }

  if (cmd === 'uname') {
    return {
      output: 'Linux gke-node 6.1.85+ #1 SMP PREEMPT_DYNAMIC x86_64 Linux',
      nextSession: session,
    };
  }

  if (cmd === 'cd') {
    const target = args[0] ?? '/';
    const resolved = normalizePath(target, session.cwd);
    if (!fs.dirs.has(resolved)) {
      return { output: `sh: cd: can't cd to ${target}: No such file or directory`, nextSession: session };
    }
    const updated = { ...session, cwd: resolved };
    updated.prompt = buildContainerShellPrompt(updated);
    return { output: '', nextSession: updated };
  }

  if (cmd === 'ls') {
    const nonFlag = args.filter((a) => !a.startsWith('-'));
    const longFmt = args.some((a) => a.startsWith('-') && a.includes('l'));
    const target = nonFlag[0] ?? session.cwd;
    const resolved = normalizePath(target, session.cwd);

    if (fs.files.has(resolved)) {
      return {
        output: longFmt ? `-rwxr-xr-x 1 root root 1024 Dec 21 04:00 ${resolved}` : resolved,
        nextSession: session,
      };
    }
    const entries = fs.dirs.get(resolved);
    if (!entries) {
      return { output: `ls: ${target}: No such file or directory`, nextSession: session };
    }
    const list = [...entries].sort();
    if (list.length === 0) return { output: '', nextSession: session };
    if (longFmt) {
      return {
        nextSession: session,
        output: list
          .map((name) => {
            const full = resolved === '/' ? `/${name}` : `${resolved}/${name}`;
            const isDir = fs.dirs.has(full);
            return `${isDir ? 'drwxr-xr-x' : '-rwxr-xr-x'} 1 root root ${isDir ? '4096' : ' 512'} Dec 21 04:00 ${name}`;
          })
          .join('\n'),
      };
    }
    return { output: list.join('  '), nextSession: session };
  }

  if (cmd === 'find') {
    const rootArg = args[0] && !args[0].startsWith('-') ? args[0] : session.cwd;
    const root = normalizePath(rootArg, session.cwd);
    const nameIdx = args.findIndex((a) => a === '-name' || a === '-iname');
    const namePattern = nameIdx >= 0 && args[nameIdx + 1] ? globToRegex(args[nameIdx + 1]) : null;

    if (!fs.dirs.has(root) && !fs.files.has(root)) {
      return { output: `find: ${rootArg}: No such file or directory`, nextSession: session };
    }

    const matches: string[] = [];
    for (const filePath of fs.files.keys()) {
      if (root !== '/' && filePath !== root && !filePath.startsWith(`${root}/`)) continue;
      if (namePattern) {
        const base = filePath.split('/').pop() ?? '';
        if (!namePattern.test(base)) continue;
      }
      matches.push(filePath);
    }
    if (!namePattern) {
      for (const dirPath of fs.dirs.keys()) {
        if (root !== '/' && dirPath !== root && !dirPath.startsWith(`${root}/`)) continue;
        if (!matches.includes(dirPath)) matches.push(dirPath);
      }
    }
    matches.sort();
    return {
      output: matches.length ? matches.join('\n') : '',
      nextSession: session,
    };
  }

  if (cmd === 'which') {
    const target = args[0];
    if (!target) return { output: 'usage: which <command>', nextSession: session };
    const matched = [...fs.files.keys()].find(
      (p) => p === target || p.endsWith(`/${target}`)
    );
    if (matched) return { output: matched, nextSession: session };
    return { output: `${target} not found`, nextSession: session };
  }

  if (cmd === 'cat') {
    const target = args[0];
    if (!target) return { output: 'usage: cat <file>', nextSession: session };
    const resolved = normalizePath(target, session.cwd);
    const content = fs.files.get(resolved);
    if (content === undefined) {
      if (fs.dirs.has(resolved)) {
        return { output: `cat: ${target}: Is a directory`, nextSession: session };
      }
      return { output: `cat: can't open '${target}': No such file or directory`, nextSession: session };
    }
    return { output: content, nextSession: session };
  }

  if (cmd === 'env' || cmd === 'printenv') {
    const lines = Object.entries(fs.env).map(([k, v]) => `${k}=${v}`);
    return { output: lines.join('\n'), nextSession: session };
  }

  if (cmd === 'ps') {
    return {
      nextSession: session,
      output: isSolved
        ? `PID   USER     TIME  COMMAND\n    1 appuser  0:02  ${fs.fixedPaths[0] ?? 'server'}\n   42 root     0:00  sh`
        : `PID   USER     TIME  COMMAND\n    1 root     0:00  /bin/sh (debug session — main container ${fs.container.name} is ${level.kubectl.podStatus})`,
    };
  }

  return {
    nextSession: session,
    output: `sh: ${cmd}: not found (try: ls, cd, find / -name "*...", which, cat, env, ps, help, exit)`,
  };
}
