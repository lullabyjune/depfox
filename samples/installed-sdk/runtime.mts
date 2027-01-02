import { runQuery, type Execution } from '@nightyang/depfox/runtime'
import { graph, type GraphProjection } from '@nightyang/depfox/consumers/graph'
import { impactForReport } from '@nightyang/depfox/consumers/impact'
import {
  renderGraphHtml,
  renderGraphText,
  renderImpactHtml,
  renderImpactText,
  type ImpactResult,
} from '@nightyang/depfox/renderers'

// The installed runtime takes the same arguments as the executable, without the
// executable name. It returns the result to its caller instead of writing files.
const file = 'shop.tsx'
const name = 'discount'
async function offlineTask(): Promise<Execution> {
  const task = await runQuery([
    'consume',
    'impact',
    '--snapshot',
    'quick-start/shop.json',
    '--file',
    file,
    '--symbol',
    name,
  ])
  if (typeof task === 'string' || task.id !== 'impact' || task.custom)
    throw new Error('Expected the built-in impact consumer')
  const result = task.result
  if (!result || typeof result !== 'object' || !('pages' in result) || !('features' in result))
    throw new Error('Expected an impact result')
  if (
    JSON.stringify(result.pages) !== '["/cart"]' ||
    JSON.stringify(result.features) !== '["cart.discount"]'
  )
    throw new Error('The audited page must remain outside the discount impact')
  return task
}

const { graph: reader } = await offlineTask()
const view: GraphProjection = graph(reader, { file, name, depth: 2 })
const hit: ImpactResult = impactForReport(reader, { selectors: [{ file, name }] })
const [id] = view.focus.ids
if (id === undefined || view.focus.ids.length !== 1 || view.symbols[id]?.name !== name)
  throw new Error('Expected one discount declaration')
const path = hit.featurePaths[0]
const featureName = '计算购物车折扣'
if (
  path?.root !== id ||
  path.feature.data.key !== 'cart.discount' ||
  path.feature.data.name !== featureName ||
  path.path.map((step) => step.symbol.name).join('/') !== 'discount/Total'
)
  throw new Error('The label belongs to Total, which calls discount')
if (hit.paths[0]?.path.map((step) => step.symbol.name).join('/') !== 'discount/Total/Cart')
  throw new Error('A label must not stop propagation to a route')
if (!renderGraphText(view).includes(name) || !renderImpactText(hit).includes('cart.discount'))
  throw new Error('Missing evidence in text output')
const local = renderImpactHtml(hit, view)
const full = renderGraphHtml(view, hit)
if (
  !local.includes('"propagation":') ||
  !local.includes(featureName) ||
  !full.includes('/audit') ||
  !full.includes('/cart')
)
  throw new Error('Expected feature evidence and a browsable graph of both routes')
