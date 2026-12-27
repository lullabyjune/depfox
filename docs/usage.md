# CLI 和 Node API

[返回首页](../README.md) · [电商演示](../samples/showcase/commerce/) · [alpha.3 安装与迁移](32-m1-v4-acceptance.md)

下面用单应用 [react-orders](../samples/react-orders/) 分别查看直接使用与间接影响。示例输出路径须为新文件。若已运行 `pnpm demo`，可从第一条 `node` 命令开始。

| 问题 | 预期结果 |
| --- | --- |
| 改了 `Button` 的一行实现，哪些页面需要回归？ | 找到 `/order`，展示 `Button → InternalButton → OrderPage` 的影响链路。 |
| 准备下线 `Button`，要改哪些代码？ | 定位到 `InternalButton` 中直接使用它的文件和行号，识别导入别名。 |
| 只拿到快照，能查出 `/order` 直接使用了哪些组件吗？ | 查到 `InternalButton`，再沿引用关系找到它使用的 `Button`。 |

## 从订单页开始

使用 Node.js 22.14+ 和 pnpm 11.25.0，在 DepFox 根目录执行。依赖只安装在工具仓库。构图不运行待分析项目的代码、配置或安装脚本。

```sh
pnpm install --frozen-lockfile
pnpm build
node packages/cli/dist/depfox.js build --root samples/react-orders --out orders.json
node packages/cli/dist/depfox.js impact --snapshot orders.json --file src/ui/Button.tsx --line 2
node packages/cli/dist/depfox.js refs --snapshot orders.json --file src/ui/Button.tsx --symbol Button
node packages/cli/dist/depfox.js components --snapshot orders.json --page /order
node packages/cli/dist/depfox.js components --snapshot orders.json --file src/pages.tsx --symbol InternalButton
```

`impact` 返回 `pages` 和 `paths`，其中每个使用位置带有文件和行号。这里应只命中 `/order`。`refs` 分列直接引用、导入绑定、转发和间接使用者。两次 `components` 分别返回 InternalButton 和 Button。选择器使用相对分析根目录的路径，行号从 1 开始，支持闭区间 `--line 2-4`。

同名的本地声明和导出指向不同符号时，用 `--declaration NAME` 或 `--export NAME` 明确查询对象。变更公共出口只沿经过这个出口的使用关系传播。

## 在 Node 中离线使用

使用 `npm install --save-dev @nightyang/depfox@alpha` 安装后，在 ESM 项目中按需引入查询。示例使用前一步生成的订单快照。旧版图需要重新构建，分支重放的变更文件也要重新生成。

```js
import { readFileSync } from 'node:fs'
import { parse } from '@nightyang/depfox'
import { refs, findReferences } from '@nightyang/depfox/consumers/refs'
import { impact } from '@nightyang/depfox/consumers/impact'
import { components } from '@nightyang/depfox/consumers/components'

const graph = parse(readFileSync('orders.json', 'utf8'))
const change = [{ file: 'src/ui/Button.tsx', name: 'Button' }]
const uses = refs(graph, change)
console.log(findReferences(graph, uses.origins[0].ids[0], 'jsx'))
console.log(impact(graph, change).pages)
console.log(components(graph, '/order').direct)
```

[安装包样例](../samples/installed-sdk/)演示 TypeScript 接口和自定义 Consumer。程序化构图、插件与 Git 入口在 `@nightyang/depfox/build`。

## 怎样核对动态字段

在[订单自定义页](../samples/react-enterprise/system/apps/customer/orders.tsx#L41)中，第 43 行调用 `useDetail()` 并解构 `price`，第 44 行读取 `price[field]`。查直接引用时仍能看到第 43 行的 `call`。查金额变更的影响时，`/custom` 会保留在候选页面内，`member-widened` 指向第 44 行。此时 `incomplete` 表示需要核对实际字段。批量查询应分别检查 `origins[i].diagnostics`，不能把汇总里的一条提示当成所有起点都有的问题。

## 分支回归与离线重放

下文的 `depfox` 代表本地安装后的 `npx depfox` 命令。选择干净的 Git 仓库根目录，快照和变更文件放到仓库外。输出文件须为新路径。默认扫描整个根目录下的 JS/TS 源码，也可重复传入 `--scope` 同时包含应用与共享包。

```sh
depfox build --root ../app --scope apps --scope packages --out graph.json
depfox diff --root ../app --base main --snapshot graph.json --out changes.json
depfox impact --snapshot graph.json --changes changes.json --metrics
```

`diff` 比较共同祖先到 HEAD 的已提交变更。可用 `--head` 指定与快照一致的提交。没有可核对的 Git 版本时仍可使用符号、行号和页面查询。离线时只需查询工具、快照，以及重放分支时的变更文件。查询命令在标准输出返回 JSON，`--metrics` 将计时与峰值内存写到标准错误。

`components` 接受 `--page` 或声明选择器，两者互斥。`--changes` 只用于 `impact` 离线重放，不能同时传单项选择器。无法确定默认基线时需显式传 `--base`。例如只有 `main/topic` 分支时，DepFox 不会把它当作 `main`。

| 返回值 | 如何判断 |
| --- | --- |
| `matched`、`zero` | 分析范围内有命中或确认无命中 |
| `out-of-scope` | 文件未纳入快照，检查 `scope` |
| `incomplete` | 先看已命中的证据，再检查 `diagnostics`。其中包含全图缺口，不能据此断定某处缺口一定影响本次路径 |
| `unknown-page` | 没有可确认的挂载。已知组件仍可通过 `refs` 核对 |

[设计文档](README.md) · [首版目标与里程碑](16-milestones.md) · [开发状态](STATUS.md)
