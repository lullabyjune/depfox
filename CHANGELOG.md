# DepFox changelog

## 0.1.0-alpha.4 · M1.5 local candidate

- Run `depfox consume impact` for working tree changes against HEAD. Use `--base main` for committed changes, `--base main --head topic` for a specific tip, or `--base main --worktree` to include local changes.
- Enable `features` in `depfox.config.json` to trace `/** @feat order.submit 提交订单 */` to its declaration. Inspect feature and route evidence separately. Label changes are recorded as metadata.
- Use `consume graph` to explore dependencies and `doctor` to inspect the project. The ESM package adds `/runtime`, `/consumers/graph` and `/renderers`. A configured custom consumer runs with the permissions of the current Node.js process.
- **CLI migration.** Replace `build --out graph.json` with `snapshot -o graph.json`. Prefix query commands with `consume`. Replace `diff` followed by `impact --changes` with one online Impact query. For offline Git replay, keep a matched snapshot and changes from the SDK and use `replay`. Scripts should request `--format json` explicitly. Interactive built-ins default to text.
- **Data migration.** Regenerate both snapshots and Git changes for schema v5. Online paths now resolve from the calling directory and offline paths remain relative to the snapshot root. Recheck analysis scope and feature settings when migrating from alpha.3.

## 0.1.0-alpha.3

The public npm package is `@nightyang/depfox`. Update imports from the internal preview to use the scoped package name. The CLI command remains `depfox`.

- Build dependency snapshots for JavaScript, TypeScript, JSX and TSX, including workspace source packages, re-exports and static React routes.
- Query direct references, JSX usage and change impact with the CLI or the ESM API. Replay committed Git changes offline.
- Keep call sites and dynamic key reads separate when explaining declaration-level impact. Report unresolved imports, unsupported analysis and scope limits.
- **Breaking change.** Rebuild earlier snapshots and regenerate Git change files with this version. Both now use schema v4.

This preview may include unrelated pages when multiple fields share a declaration. See the [scope and examples](https://github.com/lullabyjune/depfox/blob/main/docs/usage.md).
