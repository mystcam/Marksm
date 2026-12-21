// Builds release/marksm-windows.zip. Engines are not included, the launcher downloads them.
import { execFileSync, execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE = path.join(ROOT, 'release');
// The package is put together in its own folder, so a copy someone runs from releasemarksm is never touched.
const BUILD = path.join(RELEASE, '.build');
const STAGE = path.join(BUILD, 'marksm');
const APP = path.join(STAGE, 'app');
const ZIP = path.resolve(process.env.MARKSM_PACKAGE_OUTPUT || path.join(RELEASE, 'marksm-windows.zip'));

const crlf = async (from, to) => {
  const text = await readFile(path.join(ROOT, 'packaging', from), 'utf8');
  await writeFile(to, text.replace(/\r?\n/g, '\r\n'));
};
const rootCrLf = async (from, to) => {
  const text = await readFile(path.join(ROOT, from), 'utf8');
  await writeFile(to, text.replace(/\r?\n/g, '\r\n'));
};

execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'generate-icons.js')], { cwd: ROOT, stdio: 'inherit' });
// Only this script's own output is replaced, because people may unzip a copy next to it.
await rm(STAGE, { recursive: true, force: true });
await rm(ZIP, { force: true });
await mkdir(path.dirname(ZIP), { recursive: true });
await mkdir(path.join(APP, 'scripts'), { recursive: true });
await cp(path.join(ROOT, 'packaging', 'icons'), path.join(APP, 'assets'), { recursive: true });

await cp(path.join(ROOT, 'dist'), path.join(APP, 'dist'), { recursive: true });
await cp(path.join(ROOT, 'server'), path.join(APP, 'server'), {
  recursive: true,
  filter: (file) => !file.endsWith('.test.js'),
});
await cp(path.join(ROOT, 'scripts', 'setup-engines.js'), path.join(APP, 'scripts', 'setup-engines.js'));
await crlf('Start marksm.cmd', path.join(STAGE, 'Start marksm.cmd'));
await rootCrLf('Marksm.cmd', path.join(STAGE, 'Marksm.cmd'));
await crlf('Install marksm.cmd', path.join(STAGE, 'Install marksm.cmd'));
await crlf('Update marksm.cmd', path.join(STAGE, 'Update marksm.cmd'));
await crlf('README.txt', path.join(STAGE, 'README.txt'));
await crlf('installer.ps1', path.join(STAGE, 'installer.ps1'));
await crlf('launcher.ps1', path.join(APP, 'launcher.ps1'));
await crlf('updater.ps1', path.join(APP, 'updater.ps1'));
const githubRepo = process.env.MARKSM_GITHUB_REPO || 'mystcam/Marksm';
if (githubRepo && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(githubRepo)) {
  throw new Error('MARKSM_GITHUB_REPO must look like owner/repository.');
}
await writeFile(path.join(APP, 'update.json'), JSON.stringify({ githubRepo, releaseTag: 'Marksm-Release' }, null, 2));

const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
await writeFile(path.join(APP, 'version.json'), JSON.stringify({ version: pkg.version }, null, 2));
const { express, 'onnxruntime-web': onnx } = pkg.dependencies;
await writeFile(
  path.join(APP, 'package.json'),
  JSON.stringify(
    { name: pkg.name, version: pkg.version, private: true, type: 'module', dependencies: { express, 'onnxruntime-web': onnx } },
    null,
    2,
  ),
);
// Reuse the production packages already installed in the workspace; packaging stays offline.
await mkdir(path.join(APP, 'node_modules'), { recursive: true });
for (const name of ['express', 'onnxruntime-web']) {
  const source = path.join(ROOT, 'node_modules', name);
  await cp(source, path.join(APP, 'node_modules', name), { recursive: true });
}
// Copy every package those two need, however deep. A version nested inside its parent came along with the parent,
// but its own dependencies may sit higher up, so each one is looked up the way Node looks it up.
const seen = new Set(['express', 'onnxruntime-web'].map((name) => path.join(ROOT, 'node_modules', name)));
const find = (from, name) => {
  for (let dir = from; dir.startsWith(ROOT); dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
  }
  throw new Error(`Missing package ${name}. Run npm install, then package again.`);
};
const addDependencies = async (folder) => {
  const packageJson = JSON.parse(await readFile(path.join(folder, 'package.json'), 'utf8'));
  for (const dependency of Object.keys(packageJson.dependencies || {})) {
    const source = find(folder, dependency);
    if (seen.has(source)) continue;
    seen.add(source);
    await cp(source, path.join(APP, path.relative(ROOT, source)), { recursive: true });
    await addDependencies(source);
  }
};
for (const name of ['express', 'onnxruntime-web']) await addDependencies(path.join(ROOT, 'node_modules', name));

// The server only uses the plain WebAssembly build of the face detection runtime.
const onnxDist = path.join(APP, 'node_modules', 'onnxruntime-web', 'dist');
for (const name of await readdir(onnxDist)) {
  if (/\.map$|jsep|jspi|asyncify|webgpu|webgl|^ort\.all/.test(name)) {
    await rm(path.join(onnxDist, name), { force: true });
  }
}

// Windows' own tar writes real zip files. Other copies on PATH may write a tar file with a .zip name.
const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe');
execFileSync(tar, ['-a', '-c', '-f', ZIP, 'marksm'], { cwd: BUILD, stdio: 'inherit' });
await rm(BUILD, { recursive: true, force: true });
console.log(`Created ${ZIP}`);
