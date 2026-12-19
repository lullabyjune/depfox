// 仅研究 npm impact-analysis@2.0.8。传入已安装的 dist/cli.js 绝对路径。
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function resolveCli(input) {
  if (!input) {
    throw new Error('Pass the path to impact-analysis@2.0.8/dist/cli.js');
  }
  const cli = resolve(input);
  const pkg = readJson(join(dirname(cli), '..', 'package.json'));
  if (pkg.name !== 'impact-analysis' || pkg.version !== '2.0.8') {
    throw new Error('Expected impact-analysis@2.0.8');
  }
  return cli;
}

function createFiles() {
  return {
    'package.json': '{"private":true,"workspaces":["packages/*","apps/*"]}',
    'packages/ui/package.json': '{"name":"@corp/ui","exports":"./src/index.ts"}',
    'packages/ui/src/index.ts': 'export const Badge = 1;',
    'apps/shop/package.json': '{"name":"shop","dependencies":{"@corp/ui":"workspace:*"}}',
    'apps/shop/main.ts': "import { Badge } from '@corp/ui'; export const badge = Badge;",
    'ui/controls/Button.tsx': 'export const Button = () => <button>Old</button>;',
    'ui/controls/index.ts': "export * from './Button';",
    'ui/index.ts': "export { Button as B } from './controls/index';",
    'Internal.tsx': "import { B } from './ui/index'; export const Internal = () => <B/>;",
    'Page.tsx': "import { Internal } from './Internal'; export const Page = () => <Internal/>;",
    'Routes.tsx': [
      "import { Route } from 'react-router-dom';",
      "import { Page } from './Page';",
      'export const routes = <Route path="/orders" element={<Page/>}/>;',
    ].join('\n'),
    'money.ts': 'export const amount = 1;\nexport const date = 2;\nexport type Money = number;',
    'Order.ts': "import { amount } from './money'; export const value = amount;",
    'Audit.ts': "import { date } from './money'; export const value = date;",
    'Unused.ts': "import { amount } from './money'; export const value = 3;",
    'Types.ts': "import type { Money } from './money'; export type Price = Money;",
    'lib/index.ts': 'export const x = 0;',
    'Explicit.ts': "import { x } from './lib/index'; export const a = x;",
    'Directory.ts': "import { x } from './lib'; export const b = x;",
    'source.ts': 'export const message = 1;',
    'Lazy.ts': "export const load = () => import('./source');",
    'Legacy.js': "module.exports = require('./source');",
    'Late.ts': 'export const current = 0;',
  };
}

function write(root, name, content) {
  const file = join(root, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content + '\n');
}

function initialize(root, files, options) {
  for (const [name, content] of Object.entries(files)) {
    write(root, name, content);
  }
  const git = (...args) => execFileSync('git', args, options);
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'base',
  );
  git('switch', '-qc', 'change');
}

function changeSources(root) {
  write(root, 'ui/controls/Button.tsx', 'export const Button = () => <button>New</button>;');
  write(root, 'packages/ui/src/index.ts', 'export const Badge = 2;');
  write(root, 'lib/index.ts', 'export const x = 1;');
  write(root, 'source.ts', 'export const message = 2;');
}

function run(cli, options, clear) {
  const args = [cli, 'main'];
  if (clear) {
    args.push('--clear-cache');
  }
  const output = execFileSync(process.execPath, args, options);
  const root = options.cwd;
  const normalize = file => relative(root, file).split(sep).join('/');
  const results = readJson(join(root, '.impact-analysis', 'impact.json'));
  const cache = readJson(join(root, '.impact-analysis-cache.json'));
  const importedBy = Object.fromEntries(
    Object.entries(cache.importedBy).map(([file, targets]) => [
      normalize(file),
      targets.map(normalize).sort(),
    ]),
  );
  const report = Object.fromEntries(
    results.map(item => [
      normalize(item.changedFile),
      { files: item.impactedFiles.map(normalize).sort(), risk: item.risk },
    ]),
  );
  return { cached: output.includes('Using cached'), report, importedBy };
}

function main() {
  const cli = resolveCli(process.argv[2]);
  const cwd = mkdtempSync(join(tmpdir(), 'impact-analysis-fixture-'));
  const { PATH, SystemRoot, TEMP, TMP, HOME } = process.env;
  const env = {
    PATH, SystemRoot, TEMP, TMP, HOME,
    GIT_CONFIG_GLOBAL: join(cwd, 'no-global-config'),
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const options = { cwd, env, encoding: 'utf8', timeout: 30000 };
  const files = createFiles();
  initialize(cwd, files, options);
  write(cwd, 'money.ts', files['money.ts'].replace('amount = 1', 'amount = 3'));
  const amount = run(cli, options, true);
  write(cwd, 'money.ts', files['money.ts'].replace('date = 2', 'date = 4'));
  const date = run(cli, options, true);
  write(cwd, 'money.ts', files['money.ts']);
  changeSources(cwd);
  const graph = run(cli, options, true);
  write(cwd, 'Late.ts', "import { message } from './source'; export const current = message;");
  const warm = run(cli, options, false);
  const cold = run(cli, options, true);
  const result = {
    cwd,
    platform: process.platform,
    node: process.version,
    amountOnly: amount.report,
    dateOnly: date.report,
    graph,
    warm: { cached: warm.cached, source: warm.report['source.ts'] },
    rebuilt: { cached: cold.cached, source: cold.report['source.ts'] },
  };
  console.info(JSON.stringify(result, null, 2));
}

main();
