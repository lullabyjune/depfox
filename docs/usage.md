# CLI 和 Node API

[返回首页](../README.md) · [电商演示](../samples/showcase/commerce/) · [M1.5 方案](33-m15-runtime.md) · [alpha.3 发布记录](32-m1-v4-acceptance.md)

需要 Node.js 22.14+。在项目根目录执行 `npm install --save-dev @nightyang/depfox@latest`。已有旧版快照的项目请参考[迁移说明](#从-alpha3-迁移)。

## 从订单页开始

在 DepFox 根目录使用 pnpm 11.25.0。依赖只安装在工具仓库。分析 [react-orders](../samples/react-orders/) 不运行应用，也不需要安装应用依赖。所有输出路径须是新文件。

```sh
pnpm install --frozen-lockfile
pnpm build
node packages/cli/dist/depfox.js snapshot --root samples/react-orders -o orders.json
node packages/cli/dist/depfox.js consume impact --snapshot orders.json --file src/ui/Button.tsx --line 2
node packages/cli/dist/depfox.js consume refs --snapshot orders.json --file src/ui/Button.tsx --symbol Button
node packages/cli/dist/depfox.js consume components --snapshot orders.json --page /order
node packages/cli/dist/depfox.js consume components --snapshot orders.json --file src/pages.tsx --symbol InternalButton
node packages/cli/dist/depfox.js consume graph --snapshot orders.json --file src/ui/Button.tsx --symbol Button --depth 2 --format html -o orders-graph.html
```

| 问题 | 看什么 |
| --- | --- |
| 改 `Button` 的第 2 行，需要回归哪些页面？ | `impact` 只命中 `/order`，路径为 `Button → InternalButton → OrderPage`。同文件的 `Badge` 有自己的使用者。 |
| 要下线 `Button`，先修改哪些地方？ | `refs` 的 `direct` 定位到 `InternalButton` 的 JSX。导入绑定、转发和间接使用者分开列出。 |
| 订单页直接渲染了哪些组件？ | `components` 从 `/order` 查到 `InternalButton`，再从此声明查到 `Button`。页面和声明选择器互斥。 |
| 想从这个组件继续查证 | 打开 `orders-graph.html` 搜索声明、查看文件和包、检查引用与传播边。`--depth` 是初始展开层数，搜索仍覆盖全图。 |

## 从项目或子包发起查询

在 Git 仓库中，默认分析根为仓库顶层。无 Git 时向上查找 `depfox.config.json` 或 `pnpm-workspace.yaml`，再尝试最近的 `package.json` 或当前目录。`--root` 显式改变边界。在线的 `--file`、`--scope`、`--config` 和输出路径相对**执行目录**，`--scope` 可重复指定。范围过窄时，跨包使用者可能不在图里。

```sh
npx depfox doctor
npx depfox consume --list
npx depfox consume impact --help
npx depfox consume impact
npx depfox consume impact --base main
npx depfox consume impact --base main --head topic
npx depfox consume impact --base main --worktree
```

以上分支示例假设本地有 `main` 和 `topic`。`doctor` 展示根目录、来源、范围、可用查询、证据数量和诊断。`--list` 不加载业务查询实现。

| Impact 输入 | 旧侧 | 新侧 |
| --- | --- | --- |
| 无参数或 `--worktree` | HEAD | 最终工作区 |
| `--base main` | main 与 HEAD 的共同祖先 | HEAD 提交 |
| `--base main --head topic` | main 与 topic 的共同祖先 | topic 提交 |
| `--base main --worktree` | main 与 HEAD 的共同祖先 | 最终工作区 |

工作区分析以最终内容计算净变更，包含符合规则的未跟踪文件。暂存后又撤销的内容不会被重复计入。提交分析直接读取指定版本的文件和项目配置，无需切换分支。`--head` 必须带 `--base`，且与 `--worktree` 互斥。没有 Git 或尚无 HEAD 提交时可直接查源码，无法做分支比较。

### 按文件或符号查

在有 `src/price.ts` 文件的应用中，选一种方式指定起点。选择器不能和 Git 比较合用。查询特定提交的文件时加 `--ref HEAD` 或其他版本，默认读取当前工作区。

| 参数 | 语义 |
| --- | --- |
| `--file src/price.ts` | Impact 检查文件内全部适用起点。Graph 可聚焦到该文件。 |
| `--file src/price.ts --line 12-30` | 第 12 至 30 行，两端都包含，行号从 1 开始。单行可写 `--line 12`。 |
| `--file src/price.ts --symbol calculate` | 按名称查找。若声明与出口同名且指向不同对象，需明确身份。 |
| `--file src/price.ts --declaration calculate` | 查询本地声明及其使用者。 |
| `--file src/price.ts --export calculate` | 只沿经过该公共出口的关系传播。直接导入底层实现的调用方不计入。 |

`refs` 和按声明查询的 `components` 需要文件配合名称或行号。`graph` 可省略焦点，或使用 `--file`、`--symbol` 和正整数 `--depth`。

### 用功能名描述业务入口

在项目根创建 `depfox.config.json`。功能分析默认关闭，React 静态路由默认开启。纯 TypeScript 库可将 `routes` 设为 `false`，避免把没有页面挂载当成证据缺口。

```json
{ "features": true, "routes": true }
```

在模块顶层函数、类或单个运行时变量声明前添加 JSDoc。下例中修改 `calculatePrice` 会经过 `submitOrder`，命中 `order.submit`，并继续向调用者和页面传播。

```ts
const calculatePrice = (amount: number) => amount * 0.9

/** @feat order.submit 提交订单 */
export function submitOrder(amount: number) {
  return calculatePrice(amount)
}
```

- `@feat <key> <name>` 两项必填。key 使用字母、数字、下划线和连字符，可用点分段，每段首字符不能是连字符。名称可含中文和空格。
- 同一功能可以标在多个声明上。结果按 key 汇总，每处声明保留自己的名称、位置和可达证据。同名标签不会在两个声明间创建依赖。
- 无法绑定、缺字段、同一声明同一 key 名称冲突都有诊断。只改标签可在 `changes.metadata` 查看前后值。混合编辑保留标签记录，按实际实现变化分析业务影响。
- 查询已有快照不会补跑插件。变更构图配置后重新生成快照。展开[快速开始](../README.md#quick-start)中的购物车示例，可同时验证命中与排除。

## 输出和证据

终端中的内置查询默认返回文本，管道默认返回 JSON。脚本建议显式指定 `--format json`。`--verbose` 展开文本证据，`--metrics` 把耗时和内存指标写到标准错误。`-o` 或 `--output` 保存主产物，拒绝覆盖或复用输出路径。`snapshot` 写快照并在标准输出返回摘要。

```sh
npx depfox consume impact --snapshot orders.json --file src/ui/Button.tsx --symbol Button --format html -o impact.html --graph-out graph.html --json-out result.json --text-out result.txt
```

一条命令执行一次查询。`impact.html` 解释此次影响，`graph.html` 在完整图里展示同一查询，`result.json` 供自动化处理，`result.txt` 便于快速查阅。`impact` 和 `graph` 支持 HTML。`--graph-out` 只适用于 Impact。文件路径、声明名、业务标签和使用关系可能敏感，共享前检查报告和快照的接收范围。

### 在影响图中追踪一条改动

打开 `impact.html`。首屏展示本次变更的起点、功能与全部候选页面。没有已确认的业务终点时，报告直接说明查询状态、未命中的输入与诊断。新画布随本仓库构建提供，已发布的 alpha.4 仍使用原版报告。

1. 选择功能和页面，只保留从起点经过该功能到达该挂载的链路。相同名称由文件和行号辅助区分，同一行时再显示声明名或序号。无业务名的页面用路径表示。命中对象会持续高亮。
2. 点普通节点或直接连线聚焦经过它的链路，再点一次退出。搜索只在当前筛选范围内定位。拖动画布平移，滚轮缩放，「适配全图」恢复全景。
3. 悬停节点或直接连线看摘要，点浮层里的「查看详情」核对证据。也可以先聚焦，再点画布上的「查看详情」或节点旁的 ⓘ。用键盘选中节点或连线后按 `I` 可直接查看。面板中的对象有蓝色标记。可以聚焦一个功能，同时查看另一个节点，关闭面板后仍保留原来的聚焦。
4. 节点详情列出当前筛选下的直接上下游，以及本次查询在该文件中命中的导入、别名和导出。长列表支持搜索。要知道某一步用了哪个名字，打开连线详情查看具体引用，同一行的多次使用分别保留。
5. 虚线表示省略或汇总。点加号或可展开的虚线，在原图插入中间声明。粉色回边表示循环，橙色感叹号表示该段含保守传播。点淡色区域的「收起」撤销该层及其子层，其他分支仍在。

有未到达功能或页面的输入、标注变化或需要单独说明的诊断时，画布上方会出现相应入口。需要查看整份快照的依赖时，单独打开 `--graph-out` 生成的 `graph.html`。

| 结果 | 如何判断 |
| --- | --- |
| `matched`、`zero` | 当前分析范围内有命中或没有命中。先看 `targets.pages` 和 `targets.features` 判断对应终点有没有启用。 |
| `out-of-scope` | 输入未纳入快照，检查 `scope`。 |
| `incomplete` | 已有证据仍可查看，同时有缺口需要人工核实。全图 `graphDiagnostics` 不一定与每个输入都有关。 |
| `unknown-page` | Components 找不到可确认的页面挂载。Impact 在页面分析开启时也可能给出同名诊断。 |

参数、输入格式、快照版本或运行失败会以非零状态退出。查询缺口通过结果状态表达。对 Impact 的批量输入，分别查看 `origins[i].status`、`diagnostics`、`pages`、`features`。`pathIds` 和 `featurePathIds` 指向本批次的 `paths` 与 `featurePaths`。页面和功能的路径分别保留调用位置、挂载或标签信息。`source`、`analysis`、`snapshotId`、`query.id` 可用于核对来源和查询身份。

例如[订单自定义页](../samples/react-enterprise/system/apps/customer/orders.tsx#L41)第 43 行调用 `useDetail()` 并解构 `price`，第 44 行读取 `price[field]`。直接引用仍为第 43 行的 `call`。查金额影响时，`/custom` 留在候选页面内，`member-widened` 指向第 44 行。字段级排除还需人工核对。

## 在 Node 中离线使用

将 `orders.json` 交给安装了同版候选的 ESM 项目。`--snapshot` 和 SDK 的 `parse` 都只读取图。离线的 `--file` 按**快照根坐标**填写，禁止越界。CLI 不再接受 `--root`、`--scope`、`--ref` 或分支比较参数，离线 Impact 需要明确选择器。

```js
import { readFileSync } from 'node:fs'
import { parse } from '@nightyang/depfox'
import { refs } from '@nightyang/depfox/consumers/refs'
import { impact } from '@nightyang/depfox/consumers/impact'
import { components } from '@nightyang/depfox/consumers/components'
import { graph } from '@nightyang/depfox/consumers/graph'
import { renderImpactText } from '@nightyang/depfox/renderers'

const reader = parse(readFileSync('orders.json', 'utf8'))
const change = [{ file: 'src/ui/Button.tsx', name: 'Button' }]
console.log(refs(reader, change).direct)
console.log(components(reader, '/order').direct)
console.log(renderImpactText(impact(reader, change)))
console.log(graph(reader, change[0]).focus)
```

需要生成带交互图的 HTML 时，用 `impactForReport` 代替上面的 `impact`。它复用同一次遍历，把展开所需的有效转换和引用编号交给渲染器。普通 `impact` 和 `replay` 结果可以展示已有代表路径和诊断。仅凭代表路径无法还原完整分支。

```js
import { writeFileSync } from 'node:fs'
import { impactForReport } from '@nightyang/depfox/consumers/impact'
import { renderImpactHtml } from '@nightyang/depfox/renderers'

const hit = impactForReport(reader, { selectors: change })
writeFileSync('impact.html', renderImpactHtml(hit, graph(reader)), { flag: 'wx' })
```

重放 Git 变更时使用 `impactForReport(reader, { changes })`。渲染时的图和查询必须来自同一份快照。

`@nightyang/depfox/runtime` 的 `runQuery(argv, cwd)` 接受去掉可执行文件名的 CLI 参数。帮助和列表返回字符串，其余调用返回含 `graph`、`result`、`metrics` 等字段的任务，文件写入由调用方决定。见[严格 TypeScript 示例](../samples/installed-sdk/runtime.mts)和[业务 Consumer 接入](11-config-and-consumers.md)。

### 在另一台机器上重放 Git 变更

在有 Git 的生产端生成一对文件。下例使用当前目录，假设存在 `main` 分支。`executeSource` 通过第二个参数选择内置插件，此处显式开启功能和路由。

```js
import { writeFileSync } from 'node:fs'
import { planSource, executeSource } from '@nightyang/depfox/build'

const plan = planSource({ root: '.', git: { base: 'main' } })
const { graph, changes } = executeSource(plan, { features: true, routes: true })
writeFileSync('branch.json', JSON.stringify(graph.snapshot), { flag: 'wx' })
writeFileSync('changes.json', JSON.stringify(changes), { flag: 'wx' })
```

在查询端只需要候选 SDK 和这两个文件。快照、提交或工作区内容身份不一致时会拒绝重放。

```js
import { readFileSync } from 'node:fs'
import { parse } from '@nightyang/depfox'
import { replay } from '@nightyang/depfox/consumers/impact'

const reader = parse(readFileSync('branch.json', 'utf8'))
const changes = JSON.parse(readFileSync('changes.json', 'utf8'))
console.log(replay(reader, changes).pages)
```

## 从 alpha.3 迁移

| 旧流程 | M1.5 候选 |
| --- | --- |
| `build --out graph.json` | `snapshot -o graph.json`。可加 `--ref HEAD` 固定提交。 |
| `impact`、`refs`、`components` | 在命令前加 `consume`。需要依赖图时用 `consume graph`。 |
| `diff` 后再 `impact --changes` | 直接 `consume impact --base main`。跨机重放走上面的 SDK 流程。 |
| v4 快照和变更文件 | 从原始版本重新生成整对 v5 数据，不能仅修改版本号。 |
| 旧脚本按根目录拼接路径 | 核对在线执行目录和离线图内路径。机器读取结果时显式加 `--format json`。 |

[设计文档](README.md) · [里程碑](16-milestones.md) · [开发状态](STATUS.md)
