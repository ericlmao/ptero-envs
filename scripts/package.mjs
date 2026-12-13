// Checks a built extension and copies its runtime files into <out>/<id>/, ready to zip and
// install with `php artisan p:extension:install <id>.zip --enable`.
//
// The copy holds what the panel's own `p:extension:pack` puts in an archive: the manifest,
// routes, database, resources, dist, vendor and the autoloaded source directories, without
// dotfiles, symbolic links, node_modules, tests or source maps.
//
// Usage: node scripts/package.mjs <extension-folder> [out-directory]
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? '');
const out = path.resolve(process.argv[3] ?? 'out');
const folder = path.basename(dir);

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const exists = (...parts) => fs.existsSync(path.join(dir, ...parts));

if (!exists('extension.json')) {
    console.error(`${dir} has no extension.json`);
    process.exit(1);
}

const manifest = readJson('extension.json');
const errors = [];

if (manifest.id !== folder) errors.push(`extension.json id "${manifest.id}" must match the folder name "${folder}"`);
if (!/^\d+\.\d+\.\d+/.test(manifest.version ?? '')) errors.push('extension.json needs a semantic version');
if (exists('package.json') && readJson('package.json').version !== manifest.version) {
    errors.push(`package.json version ${readJson('package.json').version} differs from extension.json ${manifest.version}`);
}
if (manifest.ui?.entry && !exists(manifest.ui.entry)) errors.push(`${manifest.ui.entry} is missing: run "npm run build" first`);
if (manifest.provider) {
    const [namespace, ...rest] = manifest.provider.split('\\');
    const source = manifest.autoload?.[`${namespace}\\`];
    if (!source || !exists(source, `${rest.join('/')}.php`)) {
        errors.push(`provider ${manifest.provider} has no matching file under "autoload"`);
    }
}

// The panel loads every extension stylesheet into the same cascade layers, so it rejects a
// Tailwind utility or theme variable that does not carry the extension's own prefix.
const prefix = manifest.ui?.prefix;
for (const name of exists('dist') ? fs.readdirSync(path.join(dir, 'dist')).filter((file) => file.endsWith('.css')) : []) {
    const css = fs.readFileSync(path.join(dir, 'dist', name), 'utf8');
    if (!/@layer\s+(utilities|theme)\b/.test(css)) continue;
    if (!/^[a-z]{2,12}$/.test(prefix ?? '')) {
        errors.push('extension.json needs ui.prefix (2-12 lowercase letters) because the build ships Tailwind styles');
        continue;
    }
    const unprefixed = [...css.matchAll(/(?<![\w\\-])\.((?:[a-z][\w-]*)\\:[^\s{,]+)/g)]
        .map((match) => match[1])
        .filter((name) => !name.startsWith(`${prefix}\\:`));
    if (unprefixed.length) errors.push(`dist/${name} has utilities without the "${prefix}:" prefix: ${unprefixed.slice(0, 3).join(', ')}`);
}

if (errors.length) {
    for (const error of errors) console.error(`✗ ${error}`);
    process.exit(1);
}

const SKIPPED = new Set(['node_modules', 'tests', 'test', 'coverage']);
const skip = (entry) =>
    entry.name.startsWith('.') ||
    SKIPPED.has(entry.name) ||
    entry.isSymbolicLink() ||
    entry.name.endsWith('.map') ||
    /\.spec\.[cm]?[jt]sx?$/.test(entry.name);

let files = 0;
const copy = (from, to) => {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        if (skip(entry)) continue;
        const source = path.join(from, entry.name);
        const destination = path.join(to, entry.name);
        if (entry.isDirectory()) {
            copy(source, destination);
        } else if (entry.isFile()) {
            fs.mkdirSync(to, { recursive: true });
            fs.copyFileSync(source, destination);
            files += 1;
        }
    }
};

const target = path.join(out, manifest.id);
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });

const single = ['extension.json', 'composer.json', 'README.md', 'LICENSE', 'LICENSE.md'];
if (/\.(png|jpe?g|webp)$/i.test(manifest.icon ?? '')) single.push(manifest.icon);
for (const name of single) {
    if (!exists(name)) continue;
    fs.mkdirSync(path.dirname(path.join(target, name)), { recursive: true });
    fs.copyFileSync(path.join(dir, name), path.join(target, name));
    files += 1;
}

// The license is kept once, at the repository root above the extension; the archive gets a copy.
if (!exists('LICENSE') && !exists('LICENSE.md') && exists('..', 'LICENSE')) {
    fs.copyFileSync(path.join(dir, '..', 'LICENSE'), path.join(target, 'LICENSE'));
    files += 1;
}

const directories = new Set(['routes', 'database', 'resources', 'dist', 'vendor', ...Object.values(manifest.autoload ?? {})]);
for (const directory of directories) {
    if (exists(directory)) copy(path.join(dir, directory), path.join(target, directory));
}

console.log(`${manifest.id} ${manifest.version}: ${files} files staged in ${path.relative(process.cwd(), target) || '.'}`);
