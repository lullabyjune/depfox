# 订单定价与多应用影响

[组合测试](../../tests/m15/combined.test.mjs)把 [orders](orders/) 复制到独立临时目录，建立有分叉的 Git 历史，从根目录和 `apps/web/src` 分别运行 CLI。业务目录不安装依赖。构建后在仓库根执行 `node --test tests/m15/combined.test.mjs`。设置 `DEPFOX_CLI` 指向已安装包的 `dist/depfox.js` 可对该版本的 CLI 和 SDK 执行相同测试。

## 人工核对依据

从 [费率声明](orders/packages/pricing/src/rates.ts) 逐一追到 [结算](orders/packages/pricing/src/settle.ts)、[网页动作](orders/apps/web/src/order.tsx)和[柜台动作](orders/apps/desk/src/order.tsx)。同名功能要保留两处声明。页面按[网页路由](orders/apps/web/src/routes.tsx)和[柜台路由](orders/apps/desk/src/routes.tsx)的挂载位置分别判断。

| 起点 | 业务关系 | 应命中 | 必须排除 |
| --- | --- | --- | --- |
| 小计 `subtotal`，第 1 行 | 两条出口都转发同一声明。别名 `price` 分别进入 `net` 和 `gross`，汇合到 `settle`。重试与结算相互调用 | 网页与柜台各一处 `order.submit` 和 `/order`，柜台的 `order.retry` 和 `/recovery` | 柜台另一处同 URL 的历史订单、运费试算、冻结和取消 |
| 运费 `freight`，第 3 行 | 网页的 `delivery` 既直接用于运费页，又经 `useOrder`、两次解构与高阶组件进入订单页 | `order.quote`、网页的 `/order` 和 `/shipping` | 所有柜台挂载、同页的提交与取消 |
| 保证金 `reserve`，第 5 行 | 只有柜台的 `freeze` 使用 `hold` | `order.hold` 和 `/reserve` | 两端的提交、运费试算、重试和取消 |
| 未跟踪的 `pickup.ts` | 第 1 行新增取件标注，第 2 行声明 `enqueue` | 第 1 行保留元数据变化，第 2 行独立命中 `pickup.enqueue` | 页面命中及把标签行当作运行时起点 |

## 三次比较

上游只改审计税率。功能分支先改小计和审计税率，下一次提交恢复审计税率并改运费。工作区再暂存小计回退，修改保证金但不暂存，新增未跟踪的取件文件。

| 查询参数 | 净变化 |
| --- | --- |
| `--base master` | 小计、运费 |
| 无参数 | 小计回退、保证金、取件 |
| `--base master --worktree` | 运费、保证金、取件 |

上游独有和分支内已还原的审计变化均不应传播到取消订单、审计页或历史订单。只选网页和定价包时应排除柜台的挂载。再排除定价包时，变更超出快照范围，网页的导入也无法跟进，必须报告 `incomplete` 并保留两侧诊断。
