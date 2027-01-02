<h1 align="center"><img src="docs/fox.svg" width="32" alt=""> DepFox</h1>

<p align="center">
  <strong>Code Dependency Intelligence Engine</strong><br>
  <em>Analyze once. Explore anywhere.</em>
</p>

<p align="center">
  <a href="#quick-start">快速开始</a> ·
  <a href="#explore">依赖图</a> ·
  <a href="docs/usage.md">CLI / SDK</a> ·
  <a href="#architecture">架构</a> ·
  <a href="#roadmap">路线图</a>
</p>

**改了一行折扣计算，哪些页面需要回归？**

DepFox 从一行代码追踪到受影响的功能和页面，标出每一步的引用位置。开发者、CI 和 AI Agent 可以离线查询同一份依赖快照。当前支持 JavaScript、TypeScript、JSX 和 TSX，内置 React 静态路由分析。

![从折扣改动的四个候选页面追踪到促销页，核对商家端使用的导入别名 previewPrice。](docs/impact.gif)

## Quick Start

### 复现 Fox Market 的影响报告

[Fox Market](samples/showcase/commerce/) 有商城、运营后台和商家端三个应用。假设改了[折扣计算的第 2 行](samples/showcase/commerce/packages/pricing/rates.ts#L2)，商家端需要回归吗？

需要 Node.js 22.14+ 和 pnpm 11.25.0。已经克隆了仓库？在根目录运行最后两行即可。无需安装商城的依赖或启动应用。

```sh
git clone --depth 1 https://github.com/lullabyjune/depfox.git
cd depfox
pnpm install --frozen-lockfile
pnpm demo
```

用浏览器打开终端末尾列出的 **`impact.html`**。每次运行都会在新的临时目录生成报告。

1. **看范围**。首屏列出 `/cart`、`/checkout`、`/orders` 和 `/promotion`。运费页 `/shipping` 没有使用折扣函数。
2. **追到商家端**。点 `/promotion` 前的加号，再点 `DiscountPreview` 聚焦这条路径。
3. **核对调用**。悬停在 `discountedTotal → DiscountPreview` 的连线上，点「查看详情」。商家端在[第 2 行](samples/showcase/commerce/apps/merchant/app.tsx#L2)把折扣函数导入为 `previewPrice`，在[第 5 行](samples/showcase/commerce/apps/merchant/app.tsx#L5)调用它。这就是促销页需要回归的原因。

### 分析自己的项目

在有未提交源码改动的 Git 项目根目录运行。默认比较 `HEAD` 与当前工作区，结果写入当前目录。已有同名文件时，请换一个输出文件名。

```sh
npm install --save-dev @nightyang/depfox@latest
npx depfox consume impact --format html -o impact.html
```

在浏览器打开 `impact.html`，按功能和页面筛选。点击节点或连线聚焦路径，悬停后点「查看详情」核对导入、转发和使用位置。

**工作区没有改动？** 可以直接查某一行。将下面的文件路径和行号换成项目里的实际位置。

```sh
npx depfox consume impact --file src/price.ts --line 12 --format html -o price.html
```

- 改动已提交到分支时，运行 `npx depfox consume impact --base main` 查看从共同祖先到当前提交的影响。
- 结果为空或有缺口时，运行 `npx depfox doctor` 检查项目范围和诊断，再核对[路由与功能配置](docs/usage.md#用功能名描述业务入口)。

[交互影响图](docs/usage.md#在影响图中追踪一条改动) · [其他查询方式](docs/usage.md#从项目或子包发起查询)

## Why DepFox

同一份源码，改动位置不同，回归范围也会变。

| 这次改了什么 | 建议核对的页面 | 为什么 |
| --- | --- | --- |
| [折扣计算](samples/showcase/commerce/packages/pricing/rates.ts#L2) | 购物车、结算、订单、促销 | 四个页面通过各自的组件使用折后金额 |
| [同文件的运费计算](samples/showcase/commerce/packages/pricing/rates.ts#L6) | 仅运费页 | `ShippingPage` 调用的是 `shippingFee` |
| [支付按钮的实现](samples/showcase/commerce/packages/payments/PaymentButton.tsx) | 结算、退款 | 两页使用同一个组件，导入方式不同 |
| [支付包的公共导出](samples/showcase/commerce/packages/payments/index.ts) | 仅结算页 | 结算页经 `PayNow` 导入，[退款页](samples/showcase/commerce/apps/admin/app.tsx#L3)直接导入实现 |

**如果支付包入口丢了呢？** 报告仍能找到退款页，也会标出未解析的导入位置，状态为 `incomplete`。此时不能排除结算页。[查看这个反例](tests/integration/showcase.test.ts)

[复现六次离线查询](samples/showcase/commerce/) · [对比四种改动的传播路径](docs/commerce.svg)

## Explore

**结算页用了哪些组件？它们在哪里被引用？**

在 `pnpm demo` 生成的 `graph.html` 里选「符号」，搜索 `OrderTotal`。左边是它依赖的折扣函数，右边是使用它的结算页。点「展开一层」查看路由，再切到 `CheckoutPage`，展开支付按钮的引用证据。

![在完整依赖图中搜索 OrderTotal，展开第二层路由，切换到 CheckoutPage，查看 PaymentButton 的 JSX 引用和导入别名。](docs/graph.gif)

[第 13 行](samples/showcase/commerce/apps/storefront/app.tsx#L13)写的是 `<Submit />`。结算页把 `PayNow` 导入为 `Submit`，支付包又把 `PaymentButton` 导出为 `PayNow`。依赖图展示静态关系，展开更多层不会改变原来的影响结果。

## Core Features

| 想知道什么 | 怎么查 | 可以核对什么 |
| --- | --- | --- |
| 这次改动要测哪里？ | `consume impact` | 文件、行号、声明、公共导出或 Git 变化到功能和页面的代表路径 |
| 谁还在使用这个组件？ | `consume refs` | 直接引用、转发和仅导入未使用的位置 |
| 这个页面直接渲染了什么？ | `consume components` | JSX 中的局部名、实际组件声明和使用行 |
| 调用链还可以往哪里走？ | `consume graph` | 包、文件、声明、上下游关系与引用证据 |
| 能否交给其他人继续查？ | `snapshot` 和 `--snapshot` | 离线查询同一份 JSON，无需业务源码或 Git |

<details>
<summary>进阶示例 · 生成一次快照，用 CLI 和 Node.js SDK 离线查询</summary>

在空目录执行 `npm install --save-dev @nightyang/depfox@latest`。创建 `depfox.config.json`，启用功能标注和 React 静态路由分析。

```json
{ "features": true, "routes": true }
```

将下面的代码保存为 `shop.tsx`。DepFox 只读取源码，无需安装 React 或启动应用。

```tsx
export const discount = (price: number) => price * 0.9
/** @feat cart.discount 计算购物车折扣 */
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

下面先生成快照，再离线查询影响、直接引用和页面组件，最后把结果保存为 HTML、JSON 和文本。

```sh
npx depfox snapshot --root . -o shop.json
npx depfox consume impact --snapshot shop.json --file shop.tsx --symbol discount
npx depfox consume refs --snapshot shop.json --file shop.tsx --symbol discount
npx depfox consume components --snapshot shop.json --page /cart
npx depfox consume graph --snapshot shop.json --file shop.tsx --symbol discount --depth 2 --format html -o explore.html
npx depfox consume impact --snapshot shop.json --file shop.tsx --symbol discount --format html -o impact.html --graph-out graph.html --json-out result.json --text-out result.txt
```

打开 `impact.html`，沿 `/cart` 展开，可核对 `discount → Total → Cart`。只有 `/cart` 和功能 `cart.discount` 命中。同文件的 `/audit` 没有使用折扣。打开 `graph.html` 核对同一次查询的完整图，或用 `explore.html` 从折扣函数逐层展开。

把下面的代码保存为 `check.mjs`，执行 `node check.mjs`。只要有 DepFox 和 `shop.json`，即使移走源码也能查询。

```js
import { readFileSync } from 'node:fs'
import { parse } from '@nightyang/depfox'
import { impact } from '@nightyang/depfox/consumers/impact'

const graph = parse(readFileSync('shop.json', 'utf8'))
const hit = impact(graph, [{ file: 'shop.tsx', name: 'discount' }])
console.log(hit.features, hit.pages)
```

</details>

### 按业务功能追踪

同一页面里，提交订单和查看历史可能由不同团队维护。在 `depfox.config.json` 开启 `"features": true`，给业务入口标上稳定的功能键和中文名称。

```ts
const calculatePrice = (amount: number) => amount * 0.9

/** @feat order.submit 提交订单 */
export function submitOrder(amount: number) {
  return calculatePrice(amount)
}
```

修改 `calculatePrice` 后，报告会列出「提交订单」及其调用路径，并继续追踪使用它的页面。[配置与完整示例](docs/usage.md#用功能名描述业务入口)

## Architecture

**一次构图，多次查询。** 构图时完成名称解析与跨文件链接，保存声明、引用、传播规则和业务入口。离线查询通过 Core 读取这些证据，无需重新解析源码或运行构图插件。

![语言适配器和插件由 Engine 调度，生成依赖快照。Core 提供只读访问，内置与自定义 Consumer 共用同一份证据。](docs/architecture.svg)

### 怎样扩展

- **想统计表格组件覆盖了哪些页面**，可用 [Node.js SDK 和自定义 Consumer](samples/installed-sdk/query.mts) 读取已有引用，按团队的组件清单追踪到页面。
- **项目使用自研路由或权限声明**，可用[构图插件](samples/installed-sdk/evidence.mts)补充业务证据，再由查询解释这些关系。
- **要接入另一种语言**，需要适配该语言的声明、作用域、绑定和链接规则。当前仍以 JS/TS 为主。[语言适配与插件生命周期](docs/10-lifecycle-and-language.md)

内置分析不会执行待分析的业务代码。自定义 Consumer 会执行你指定的模块，请只加载可信代码。快照和报告可能包含内部路径、符号和业务信息，请控制分享范围。

## Validation & Limitations

静态分析给出的是候选范围。运行时条件可能使一条路径没有被执行，动态导入、复杂包入口、非静态路由和缺少历史证据的删除或改名也可能留下缺口。先看分析范围与诊断，再决定能否排除页面。[怎样解读返回状态](docs/usage.md#输出和证据)

| 验证场景 | 实际观察 |
| --- | --- |
| 真实项目 | RealWorld 注册页变更命中 `/register`，保留三条缺失导入。路由变成动态路径后，没有把它误认成首页 |
| 模块与传播 | 1,876 组 ESM 用例覆盖导入导出及转发，另有[循环与汇合验证](docs/23-impact-propagation.md)。58 个指定故障均被对应检查检出 |
| [企业业务样例](docs/31-operations.md) | 1,074 个文件、19,581 个声明、78,037 条归并边。退款与退货运费一起修改时，保留 17 条解释，命中 12 页 |

部分金额变更仍会把只读取其他字段的页面列为候选。**声明与归并边合计千万级**是容量目标，尚未通过验收。[完整验收记录](docs/35-m15-acceptance.md) · [压力测试口径](docs/30-enterprise.md)

## Roadmap

| 阶段 | 用户能解决的问题 | 进度 |
| --- | --- | --- |
| M1 | 从变更定位页面，离线查询引用和组件 | [alpha.3](docs/32-m1-v4-acceptance.md) |
| M1.5 | 比较分支，按业务功能查看影响，在交互报告中核对证据 | [alpha.4](docs/35-m15-acceptance.md) |
| M2 | 追踪懒加载、嵌套路由和复杂包入口，结合历史快照分析删除与改名 | 规划中 |
| M3 | 按字段缩小影响范围，区分 Web 与 H5 的不同实现 | 规划中 |

长期还会探索多语言分析、[依赖升级影响](docs/12-usage-and-upgrades.md)和基于执行记录的测试选择。[产品定位](docs/17-positioning-and-name.md) · [里程碑与验收条件](docs/16-milestones.md) · [当前进度](docs/STATUS.md)

## Documentation & Contributing

[CLI 与 SDK](docs/usage.md) · [设计索引](docs/README.md) · [覆盖用例](docs/04-validation.md) · [开发约定](AGENTS.md) · [工程与发布](docs/18-engineering-and-release.md)

遇到误报或漏报时，请提供最小源码、查询命令和预期结果，指出应命中的入口、应排除的入口或缺失的证据。提交代码前运行 `pnpm check`。

[MIT License](LICENSE) · npm 包内的 `dist/THIRD_PARTY_NOTICES.txt` 保留分发依赖的版权与许可声明。
