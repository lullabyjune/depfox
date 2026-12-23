# Fox Market · 一份快照，六个问题

[返回 DepFox](../../../README.md) · [动画](../../../docs/commerce.svg) · [回归断言](../../../tests/integration/showcase.test.ts)

商城、运营后台和商家端共享计价与支付代码。这是一个供静态分析的源码样例，包含七个路由，无需安装它的依赖或启动站点。

在 **DepFox 仓库根目录** 运行 `pnpm install --frozen-lockfile` 和 `pnpm demo`。演示会打印每条路径及临时快照的位置。每次查询都在新的 Node 进程中执行，只允许读取 CLI、对应的查询模块和快照。以下命令可用于逐项检查原始 JSON。

## 准备快照

已经运行过 `pnpm demo` 可以直接使用它打印的路径，替换后文的 `market.json`。也可以单独构建一次，输出到尚不存在的文件。

```sh
pnpm build
node packages/cli/dist/depfox.js build --root samples/showcase/commerce --out market.json
```

```text
apps/
  storefront/    /cart  /checkout  /shipping
  admin/         /orders  /refund  /audit
  merchant/      /promotion
packages/
  pricing/       discountedTotal 和 shippingFee 在同一文件
  payments/      PaymentButton 以 PayNow 的名字公开导出
```

## 01–02 · 改折扣，运费页要测吗？

```sh
node packages/cli/dist/depfox.js impact --snapshot market.json --file packages/pricing/rates.ts --line 2
node packages/cli/dist/depfox.js impact --snapshot market.json --file packages/pricing/rates.ts --line 6
```

两次查询分别以 [rates.ts](packages/pricing/rates.ts) 的两个实现行为起点，模拟两种改动。案例没有修改工作区，也没有创建 Git 提交。

| 起点 | 命中路由 | 怎么核对 |
| --- | --- | --- |
| 折扣，第 2 行 | `/cart`、`/checkout`、`/orders`、`/promotion` | [订单页](apps/admin/app.tsx#L5-L12)经 `PriceDetail` 读取折后金额。[促销页](apps/merchant/app.tsx#L2-L8)用别名 `previewPrice` 调用同一个函数 |
| 运费，第 6 行 | `/shipping` | [ShippingPage](apps/storefront/app.tsx#L18) 只调用 `shippingFee`。同文件的结算页和购物车都没有使用它 |

查看 `paths` 的 `path` 和 `mount` 字段，可以沿每一步使用位置找到路由挂载行。两次都不应命中 [`/audit`](apps/admin/app.tsx#L8)。动画中灰色的路由仅在另一组查询中命中。

## 03–04 · 改按钮和改出口，回归范围差在哪？

```sh
node packages/cli/dist/depfox.js impact --snapshot market.json --file packages/payments/PaymentButton.tsx --symbol PaymentButton
node packages/cli/dist/depfox.js impact --snapshot market.json --file packages/payments/index.ts --export PayNow
```

```text
PaymentButton ──┬── PayNow → Submit → CheckoutPage → /checkout
                └───────────────────→ RefundPage   → /refund
```

改实现会走两条路径。只改 [PayNow](packages/payments/index.ts) 时，只有结算页通过这个出口取得组件。[退款页](apps/admin/app.tsx#L3)直接从实现文件导入。

**如果入口丢了呢？** [测试](../../../tests/integration/showcase.test.ts)在临时副本里把支付包入口指向缺失文件。此时查询实现仍能看到 `/refund`，但 `status` 变为 `incomplete`，两条 `unresolved-request` 指向商城和商家端的导入行。这时不能把未命中的页面视为已排除。

## 05–06 · 从组件到页面，再从页面查回来

```sh
node packages/cli/dist/depfox.js refs --snapshot market.json --file packages/payments/PaymentButton.tsx --symbol PaymentButton
node packages/cli/dist/depfox.js components --snapshot market.json --page /checkout
```

- `refs.direct` 有两处 JSX 使用，分别是 [PaymentButton](apps/admin/app.tsx#L7) 和 [Submit](apps/storefront/app.tsx#L13)。[商家端](apps/merchant/app.tsx#L3)的导入出现在 `bindings` 中，`used` 为 `false`。转发单独列在 `forwards`。
- `components.direct` 列出结算页直接渲染的 `OrderTotal` 和 `PaymentButton`。后者在源码里的局部名是 `Submit`。比较两次查询结果里的引用 ID，可以确认它们指向同一处 JSX。

## 维护演示

`pnpm demo` 展示 CLI 结果摘要。`pnpm demo:render` 用同样的查询结果及演示源码片段重建首页 SVG。改动案例时先核对业务预期，再生成动画并运行 `pnpm check`。集成测试会检查离线查询、入口缺失的诊断和 SVG 是否与结果一致。
