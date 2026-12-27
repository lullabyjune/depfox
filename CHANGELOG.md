# DepFox changelog

## 0.1.0-alpha.3

The public npm package is `@nightyang/depfox`. Update imports from the internal preview to use the scoped package name. The CLI command remains `depfox`.

- Build dependency snapshots for JavaScript, TypeScript, JSX and TSX, including workspace source packages, re-exports and static React routes.
- Query direct references, JSX usage and change impact with the CLI or the ESM API. Replay committed Git changes offline.
- Keep call sites and dynamic key reads separate when explaining declaration-level impact. Report unresolved imports, unsupported analysis and scope limits.
- **Breaking change.** Rebuild earlier snapshots and regenerate Git change files with this version. Both now use schema v4.

This preview may include unrelated pages when multiple fields share a declaration. See the [scope and examples](https://github.com/lullabyjune/depfox/blob/main/docs/usage.md).
