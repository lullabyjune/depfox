<h1 align="center">DepFox</h1>

<p align="center">
  <strong>Code Dependency Intelligence Engine</strong><br>
  <em>Analyze once. Explore anywhere.</em>
</p>

<p align="center">
  <a href="#quick-start">快速开始</a> ·
  <a href="samples/showcase/commerce/">运行案例</a> ·
  <a href="docs/usage.md">CLI 与 SDK</a> ·
  <a href="#roadmap">里程碑</a> ·
  <a href="docs/README.md">设计文档</a>
</p>

**改一行折扣计算，购物车、结算、订单、促销都要查。运费逻辑就写在旁边，为什么运费页没被选中？**

DepFox 是面向多语言扩展的源码依赖分析引擎，首版从 JS、TS 和 React 起步。它把声明、引用和依赖关系存成一份可离线查询的 JSON 快照。开发者、CI 和 AI Agent 可以从一行代码追到业务入口，也可以从入口反查具体使用位置。

![Fox Market 演示。折扣影响三个应用的四个页面，运费只影响运费页。支付按钮的实现和公共导出也有不同的影响范围。](docs/commerce.svg)

[逐步查看这六次查询](samples/showcase/commerce/) · [核对真实项目的分支变更](docs/28-m1-v3-acceptance.md)

## Quick Start

**M1.5 已发布 [0.1.0-alpha.4](https://www.npmjs.com/package/@nightyang/depfox/v/0.1.0-alpha.4)**，需要 Node.js 22.14+。在要分析的项目里显式安装 `alpha` 版本。从 alpha.3 升级时，按[迁移说明](docs/usage.md#从-alpha3-迁移)重新生成 v5 快照及变更数据。

```sh
npm install --save-dev @nightyang/depfox@alpha
npx depfox doctor
```

在 DepFox 仓库根目录用 pnpm 11.25.0 运行完整演示。

```sh
pnpm install --frozen-lockfile
pnpm demo
```

第一次安装只为 DepFox 准备依赖。演示构建 CLI，分析 [Fox Market](samples/showcase/commerce/) 一次，再启动六个独立进程查询同一份快照。你会看到这样的路径，末尾是路由挂载位置。

```text
折扣  /orders    discountedTotal → PriceDetail → OrdersPage  (apps/admin/app.tsx:12)
运费  /shipping  shippingFee → ShippingPage                  (apps/storefront/app.tsx:24)
```

这两条路径来自**不同的改动**。[第 2 行](samples/showcase/commerce/packages/pricing/rates.ts#L2)计算折后金额，[第 6 行](samples/showcase/commerce/packages/pricing/rates.ts#L6)计算运费。分析沿各自的使用关系传播，即使两个函数写在同一个文件里，也能分开查。

也可以直接在仓库根目录查询这行折扣计算。用新文件名保存影响报告和可搜索的完整依赖图，打开任一 HTML 即可离线查看。

```sh
node packages/cli/dist/depfox.js consume impact --root samples/showcase/commerce --file samples/showcase/commerce/packages/pricing/rates.ts --line 2 --format html -o discount.html --graph-out dependencies.html
```

在业务仓库里，`npx depfox consume impact` 检查工作区相对 HEAD 的净变化，`npx depfox consume impact --base main` 检查分支已提交的变更。项目启用 `features` 后，用 `/** @feat order.submit 提交订单 */` 在声明上标记业务入口，就能同时追踪受影响的功能与页面。[查看配置和示例](docs/usage.md#用功能名描述业务入口)

## 一个按钮，三种问题

[结算页](samples/showcase/commerce/apps/storefront/app.tsx#L13)写的是 `<Submit />`，[退款页](samples/showcase/commerce/apps/admin/app.tsx#L7)写的是 `<PaymentButton />`。它们用的是同一个组件。

| 你准备做什么 | DepFox 查到了什么 |
| --- | --- |
| 改 [PaymentButton 的实现](samples/showcase/commerce/packages/payments/PaymentButton.tsx) | `impact` 找到 `/checkout` 和 `/refund` |
| 改 [PayNow 公共导出](samples/showcase/commerce/packages/payments/index.ts) | `impact` 只找到 `/checkout`。退款页直接导入实现，绕过了这个出口 |
| 下线这个组件 | `refs` 找到两处 JSX 使用、一次转发，以及[商家端仅导入未用](samples/showcase/commerce/apps/merchant/app.tsx#L3)的位置。`components` 从 `/checkout` 反查，确认 `Submit` 指向 `PaymentButton` |

如果支付包的入口丢失，DepFox 仍能找到 `/refund`，并返回 `incomplete` 和未解析的导入位置。这时还不能排除结算页。[查看这组回归测试](tests/integration/showcase.test.ts)

## 一次分析，离线追问

```mermaid
flowchart LR
    S[源码] --> A[语言适配器]
    A --> B[构图与链接]
    P[框架和业务插件] --> B
    B --> G[(graph.json)]
    G --> I[变更影响]
    G --> R[直接引用]
    G --> C[页面组件]
    G --> E[依赖图探索]
    G --> U[自定义查询]
```

- **构图时**，CLI 自带分析依赖，无需在业务项目里安装依赖，也不执行业务代码。语言适配器处理语法与绑定，插件补充路由等业务事实。
- **查询时**，可以直接分析项目，也可以用 `consume … --snapshot` 离线查询。SDK 的 `replay` 接收同次分析的快照和变更数据，重放时无需源码、Git 或构图插件。
- **扩展时**，已有引用足够做组件使用统计，就直接写 [Consumer](samples/installed-sdk/query.mts)。需要新的业务关系时，再用[插件](samples/installed-sdk/evidence.mts)提供证据。

### 当前支持范围

| 范围 | 公开 alpha 已覆盖 | 当前边界 |
| --- | --- | --- |
| 源码与模块 | JS、TS、JSX、TSX，ESM 绑定、别名、多层转发、workspace 包根入口 | 复杂条件入口、子路径和动态加载仍有限制 |
| 业务入口 | React 静态路由、声明级 `@feat` 功能、组件直接渲染与间接影响 | 动态路径可能无法确认。静态可达不代表运行时一定触发 |
| 变更与查询 | 文件、行号、符号、公共导出、Git 提交与工作区，CLI、Node API 与 TypeScript 声明 | 删除或改名缺少历史证据时会报告缺口。alpha 快照升级可能需要重建 |

[命令与返回状态](docs/usage.md) · [覆盖用例](docs/04-validation.md) · [M1 发布记录](docs/32-m1-v4-acceptance.md)

## Roadmap

| 里程碑 | 用户能解决的问题 | 状态 |
| --- | --- | --- |
| **M1 · 依赖快照与离线查询** | 从真实分支改动找到回归页面，核对直接引用，把同一份证据交给协作者 | alpha.3，[验收进度](docs/STATUS.md) |
| **M1.5 · 从变更到功能影响** | 在子包直接比较分支，查看功能和页面、下钻真实证据，用同一套工具分析 DepFox 自身 | [方案](docs/33-m15-runtime.md) · [验收标准](docs/34-m15-validation.md) |
| **M2 · 更多工程场景** | 追踪懒加载、嵌套路由和复杂包入口，结合旧快照分析删除与改名，让 Agent 按需展开结果 | 规划中，按试用反馈排序 |
| **M3 · 更细的影响范围** | 修改金额字段时排除只读状态的页面，区分 Web 与 H5 对同一组件的不同实现 | 规划中，优先解决真实误报与漏报 |

[里程碑与验收条件](docs/16-milestones.md) · [最新进度](docs/STATUS.md)

### 长期方向

- **更多语言**。接入新的语言适配器，复用引用、影响和离线查询。跨语言调用需要额外的连接证据。
- **业务扩展**。让团队描述自己的路由、状态管理、权限或埋点，按业务口径查询。
- **版本与依赖升级**。探索跨版本关系对比和[第三方包升级影响预估](docs/12-usage-and-upgrades.md)。
- **测试与 Agent**。将静态候选范围与实际执行记录对照，帮助 Agent 选择回归用例、追问路径和识别未覆盖部分。

这些方向不绑定发布版本或日期。详见[产品定位](docs/17-positioning-and-name.md)和[语言适配设计](docs/10-lifecycle-and-language.md)。

## 参与开发

想补充一种项目写法，可以从一个最小案例开始，列出应该命中的入口、应该排除的入口，以及证据不足时应看到的提示。用 `pnpm check` 运行类型、代码规范、构建和回归检查。

[开发约定](AGENTS.md) · [工程与发布](docs/18-engineering-and-release.md) · [设计索引](docs/README.md)

DepFox 使用 [MIT 许可证](LICENSE)。npm 包内的 `dist/THIRD_PARTY_NOTICES.txt` 保留所分发依赖的版权与许可声明。
