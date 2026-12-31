# DepFox

Which features and pages need testing after a price change? DepFox traces JavaScript and TypeScript dependencies to annotated functions and static React routes. A snapshot can be queried offline, including on a machine without the source repository.

**M1.5 candidate · 0.1.0-alpha.4** requires Node.js 22.14 or later. The commands below use the local archive. The published `@nightyang/depfox@0.1.0-alpha.3` has the earlier CLI and schema v4. Rebuild snapshots and regenerate Git changes for schema v5.

## Try it

In a new directory containing the candidate archive, install DepFox. The CLI includes its analysis dependencies. You do not need React or a running application for this example.

```sh
npm install --save-dev ./nightyang-depfox-0.1.0-alpha.4.tgz
```

Create `depfox.config.json` to enable feature labels. Static React routes are enabled by default.

```json
{ "features": true, "routes": true }
```

Create `shop.tsx`. Each `@feat` tag has a stable key followed by a display name.

```tsx
export const discount = (price: number) => price * 0.9
/** @feat cart.discount Apply cart discount */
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

Run these commands once with new output paths. For the last five commands only `shop.json` and DepFox are needed.

```sh
npx depfox snapshot --root . -o shop.json
npx depfox consume impact --snapshot shop.json --file shop.tsx --symbol discount
npx depfox consume refs --snapshot shop.json --file shop.tsx --symbol discount
npx depfox consume components --snapshot shop.json --page /cart
npx depfox consume graph --snapshot shop.json --file shop.tsx --symbol discount --depth 2 --format html -o explore.html
npx depfox consume impact --snapshot shop.json --file shop.tsx --symbol discount --format html -o impact.html --graph-out graph.html --json-out result.json --text-out result.txt
```

`Total` calls `discount` and `Cart` renders `Total`. The only affected feature is `cart.discount` and the only affected page is `/cart`. The adjacent `/audit` page has no dependency on the calculation. Open `impact.html` for the explanation, `graph.html` for the same query in the full graph, or `explore.html` to start with the discount symbol.

## Node.js

Run this ESM example in the same directory. The read-only SDK works without the original application or Git.

```js
import { readFileSync } from 'node:fs'
import { parse } from '@nightyang/depfox'
import { impact } from '@nightyang/depfox/consumers/impact'

const graph = parse(readFileSync('shop.json', 'utf8'))
const hit = impact(graph, [{ file: 'shop.tsx', name: 'discount' }])
console.log(hit.features, hit.pages)
```

## Working in a repository

Use `npx depfox consume impact --base main` for committed changes or `npx depfox consume impact --worktree` for local changes since HEAD. Use `npx depfox doctor` to inspect analysis scope and diagnostics. Interactive output defaults to text, piped output to JSON. Only load trusted custom consumers, as selecting one runs its module.

Keep snapshots and reports private when they describe private code. They include file paths, symbol names and dependency information. Check `diagnostics` and individual `origins` when a result is `incomplete`. Dynamic routing, runtime data flow and exact field-level filtering are outside this preview. Alpha APIs and snapshot formats may change.

[CLI and SDK guide](https://github.com/lullabyjune/depfox/blob/main/docs/usage.md) · [Examples](https://github.com/lullabyjune/depfox/tree/main/samples) · [Issues](https://github.com/lullabyjune/depfox/issues)

Distributed under the MIT license. Bundled dependency licenses are in `dist/THIRD_PARTY_NOTICES.txt`.
