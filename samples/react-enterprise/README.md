# 多渠道订单与结算样本

这是给静态分析用的 React 工作区。开发者修改订单金额、优惠逻辑或者结算审核规则时，需要知道哪些页面要回归，还要能从结果找到具体调用点。测试不安装业务依赖、不执行项目代码。容量和精度分别看[实测报告](../../docs/30-enterprise.md)。

## 从业务问题读样本

- 从 [订单页面](system/apps/customer/orders.tsx) 经 [导出入口](system/packages/order/index.ts)、[详情 Hook](system/packages/order/detail.ts) 到 [报价](system/packages/order/pricing.ts)。订单详情先解构 `price` 并改名，再取 `total`。页面被 `memo`、审计和权限 HOC 包装。概要在同一行渲染两次 `Money`，预览通过 render prop 使用它。展示组件还经过重命名转发、`forwardRef` 和 `memo`。
- 改总额舍入时，详情、概要、预览要回归。固定合同用后写的 `total` 覆盖了展开值，币种页只用剩余字段，优惠页只读 `discount`。改优惠计算则只确定影响优惠页。两种改动都可能影响动态取值的自定义页。审计页使用同名局部函数，始终排除。判断的是纯函数返回值变化对页面数据的影响，不推断有副作用的任意编辑。
- [商户端](system/apps/merchant/routes.tsx)和[后台](system/apps/admin/routes.tsx)使用与客户前台不同的业务入口。销售与返利、运费与保险、关税与结算、授信与退货按对处理争议。直属渠道的规则可能被配对业务反向调用，其他渠道只借用直属规则。改合作渠道的运费不能沿相反方向传进保险页。
- 每个渠道有 128 个合同版本。旧年份、锁定状态和有争议的单据选择不同回退路径。每项金额经历基数、权限、放行、记账四步。放行同时使用基数、权限和相邻字段，记账再次使用权限。两个调用点可归为一条边，仍要给出两处证据。

[预期](expected.json)按页面、直接使用者、业务对和独立修改人工列出。[生成器](../../scripts/enterprise/workflows.mjs)只写业务源码。[独立审计](../../tests/enterprise/source.mjs)用 TypeScript 读取实际文件，核对入口转发、调用、回退、菱形和跨包循环。它将每个步骤实际调用的声明名多重集交给[离线断言](../../tests/enterprise/queries.mjs)，没有用 DepFox 的输出推导真值。这个读取器只处理本样本限定的命名导入和局部函数，不是通用 JS 绑定解析器。

## 售后、审批与账期

合并工作区时，沿用[功能与路由配置](operations/depfox.config.json)。9 个 `@feat` 标注写在业务声明上。例如[核算赔付](operations/packages/reviewdesk/budget.ts)会影响商户复核和财务对账，取件派单没有经过这项功能。用这组差异可以核对[同一次查询中的功能与页面筛选](../../docs/36-impact-visualization.md#单画布与递归展开)。

[业务扩展](operations/)与基础工作区一起分析。客户退款、取件、商户复核与财务结算通过实际工作区入口互相调用，新旧系统共享报价和金额组件。可从[多层解构的 Hook](operations/packages/reviewdesk/hooks.ts)和[复核表单](operations/apps/merchant/operations.tsx)追到[审批状态](operations/packages/reviewdesk/state.tsx)。[历史账期](operations/apps/admin/period-close.tsx)直接引用八个特定规则版本。

查看[手工标注](operations.expected.json)和[业务验收说明](../../docs/31-operations.md)。`pnpm test:operations` 跑基础组合与 18 个变形和三组 Git 修改。`pnpm test:operations:mutations` 独立重放产品变异与等规模错接对照。两者均在临时副本操作，准备阶段只读固定样本。

## 本机回归

```sh
pnpm build
pnpm test:enterprise
pnpm test:enterprise:diagnostics
pnpm test:enterprise:precision
node --import tsx scripts/enterprise/control.mjs
```

- 第一条测试读取 [workflow-v1](workflow-v1/index.json) 内 1,048 个固定文件，校验摘要后与 `system` 组合。它检查 15 个页面、1,024 个审核入口、2,048 个字段内起点、共享函数和两次相互独立的 Git 变更。用真实 CLI 构图及 diff，再由只获准读取产物及查询程序的进程重放。工作区和安装包结果分别写入 `.depfox/verification/{workspace,installed}/enterprise.json`。
- `test:enterprise` 还运行售后和账期回归。它和 `pnpm check` 均要求通过 `test:enterprise:diagnostics`。动态键应保留候选结果，并在对应起点和整体结果上提示扩大范围。`test:enterprise:precision` 另要求不多报无关页。[alpha.3 验收](../../docs/32-m1-v4-acceptance.md)分别记录两项结果。检查 `missingWarnings`、`precision`、`offline.edits` 和 `changes`，不能只看声明检查的退出码。
- `control.mjs` 先验证原样本，再只在临时副本中把扣留额换成争议额。要求页面、Symbol、Edge 和 Reference 数量保持一致，且原模型必须在 `releaseInvoice0` 指出具体错接的两个声明。只有精确检出才算实验成功。

仅在维护固定输入时用 `node --import tsx scripts/enterprise/materialize.mjs freeze .depfox/candidate-workflows` 写入新目录。升级前比较源码、预期、适用范围和审计结果。容量实验单独展开其他档位。旧的 `tariffs-v1` 不参与回归或规模计数。
