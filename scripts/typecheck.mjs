/**
 * Type check the project in the current folder, failing only on errors in its own files.
 *
 * babel strips types without checking them, so this is the only type check. tsc also checks
 * the dependency source it reaches through imports (ermrestjs's .ts, and chaise's .tsx in
 * downstream repos). Those errors are ignored here, since each package is checked in its own repo.
 *
 * Usage, from the project root (extra arguments go to tsc):
 *   chaise:      make typecheck
 *   downstream:  node node_modules/@isrd-isi-edu/chaise/scripts/typecheck.mjs
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const cwd = process.cwd();
const nodeModules = path.join(cwd, 'node_modules') + path.sep;

// use the typescript installed in the project
const tsc = createRequire(path.join(cwd, 'package.json')).resolve('typescript/bin/tsc');
const result = spawnSync(process.execPath, [tsc, '--noEmit', '--pretty', 'false', ...process.argv.slice(2)], {
  cwd,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});

if (result.error || result.status === null) {
  console.error(result.error || `tsc was terminated by ${result.signal}`);
  process.exit(1);
}

/**
 * Each diagnostic starts with `file(line,col): error TS...`, or `error TS...` when it has no file
 * (e.g. a config error), and may continue on indented lines.
 */
const diagnostics = [];
for (const line of `${result.stdout}${result.stderr}`.split('\n')) {
  if (/^\s/.test(line) && diagnostics.length > 0) {
    diagnostics[diagnostics.length - 1] += `\n${line}`;
  } else if (line.trim()) {
    diagnostics.push(line);
  }
}

/**
 * Whether the diagnostic is about this project: a file inside it but outside node_modules, or no file.
 * A linked package (npm link) resolves outside the project folder, so it counts as a dependency.
 */
const isOwnDiagnostic = (diagnostic) => {
  const match = diagnostic.match(/^(.+?)\(\d+,\d+\): /);
  if (!match) return true;
  const file = path.resolve(cwd, match[1]);
  return file.startsWith(cwd + path.sep) && !file.startsWith(nodeModules);
};

const own = diagnostics.filter(isOwnDiagnostic);
const ignoredNote = `${diagnostics.length - own.length} in dependencies ignored`;

if (own.length > 0) {
  console.log(own.join('\n'));
  console.error(`\nFound ${own.length} type error(s) (${ignoredNote}).`);
  process.exit(1);
}

// tsc failed without printing a diagnostic we could parse
if (result.status !== 0 && diagnostics.length === 0) {
  console.error(`${result.stdout}${result.stderr}`);
  process.exit(result.status);
}

console.log(`No type errors (${ignoredNote}).`);
