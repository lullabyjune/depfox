# DepFox

Which pages need testing after a price change? DepFox traces JavaScript and TypeScript dependencies to static React routes. Build a JSON snapshot once and query it offline, including on a machine without the source repository.

**Alpha preview.** Requires Node.js 22.14 or later. The CLI reads source files without running application code or installing the application's dependencies.

## Try it

In a new directory, install the CLI and create `shop.tsx` with the following contents.

```sh
npm install --save-dev @nightyang/depfox@alpha
```

```tsx
// This static example assumes a global Route component.
export const discount = (price: number) => price * 0.9
const Total = () => <strong>{discount(100)}</strong>
const Cart = () => <Total />
const Audit = () => <p>History</p>
export const routes = (
  <>
    <Route path="/cart" element={<Cart />} />
    <Route path="/audit" element={<Audit />} />
  </>
)
```

```sh
npx depfox build --root . --out shop.json
npx depfox impact --snapshot shop.json --file shop.tsx --symbol discount
npx depfox refs --snapshot shop.json --file shop.tsx --symbol discount
npx depfox components --snapshot shop.json --page /cart
```

The change reaches `/cart` through `Total` and `Cart`. The audit page in the same file is excluded. The direct caller of `discount` is `Total`. Each command prints JSON. Use a fresh output path for each build.

## Query from Node.js

```js
import { readFileSync } from 'node:fs'
import { parse } from '@nightyang/depfox'
import { impact } from '@nightyang/depfox/consumers/impact'

const graph = parse(readFileSync('shop.json', 'utf8'))
const result = impact(graph, [{ file: 'shop.tsx', name: 'discount' }])
console.log(result.pages, result.status, result.diagnostics)
```

## Review a Git branch

Use a clean checkout at `../app` and write the artifacts outside that checkout. Choose a baseline available in its Git history.

```sh
npx depfox build --root ../app --out graph.json
npx depfox diff --root ../app --base main --snapshot graph.json --out changes.json
npx depfox impact --snapshot graph.json --changes changes.json
```

Keep snapshots private when they describe private code. They include file paths, symbol names and dependency information.

## Limits

Impact is conservative at declaration level. A dynamic key can widen the candidate pages. Check `diagnostics` and each origin when the status is `incomplete`. An `out-of-scope` file was excluded from analysis. Dynamic routing, runtime data flow and exact field-level filtering are outside this preview.

The alpha API and snapshot format can change. Rebuild earlier snapshots and change files for schema v4.

[CLI and SDK guide](https://github.com/lullabyjune/depfox/blob/main/docs/usage.md) · [Examples](https://github.com/lullabyjune/depfox/tree/main/samples) · [Issues](https://github.com/lullabyjune/depfox/issues)

Distributed under the MIT license. Bundled dependency licenses are in `dist/THIRD_PARTY_NOTICES.txt`.
