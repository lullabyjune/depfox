# Fox Market · 一份快照，六个问题

[返回 DepFox](../../../README.md) · [影响报告](../../../docs/impact.gif) · [依赖图](../../../docs/graph.gif) · [传播路径](../../../docs/commerce.svg) · [回归断言](../../../tests/integration/showcase.test.ts)

商城、运营后台和商家端共享计价与支付代码。这是一个供静态分析的源码样例，包含七个路由，无需安装它的依赖或启动站点。

在 **DepFox 仓库根目录** 运行 `pnpm install --frozen-lockfile` 和 `pnpm demo`。终端末尾会打印两份离线报告的完整路径。打开 `impact.html`，展开 `/promotion` 前的加号，查看 `discountedTotal → DiscountPreview` 的引用详情。打开 `graph.html`，搜索 `OrderTotal`，可以查看结算页如何使用它。

## 准备快照

`pnpm demo` 每次都使用新的临时目录。运行过演示后，可用终端中「快照保存在」后面的 `graph.json` 路径替换下文的 `market.json`。也可以单独构建一次，输出到尚不存在的文件。

```sh
pnpm build
node packages/cli/dist/depfox.js snapshot --root samples/showcase/commerce -o market.json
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
node packages/cli/dist/depfox.js consume impact --snapshot market.json --file packages/pricing/rates.ts --line 2 --format html -o impact.html --graph-out graph.html --json-out discount.json
node packages/cli/dist/depfox.js consume impact --snapshot market.json --file packages/pricing/rates.ts --line 6 --format json
```

两次查询分别以 [rates.ts](packages/pricing/rates.ts) 的两个实现行为起点，模拟两种改动。案例没有修改工作区，也没有创建 Git 提交。

| 起点 | 命中路由 | 怎么核对 |
| --- | --- | --- |
| 折扣，第 2 行 | `/cart`、`/checkout`、`/orders`、`/promotion` | [订单页](apps/admin/app.tsx#L5-L12)经 `PriceDetail` 读取折后金额。[促销页](apps/merchant/app.tsx#L2-L8)用别名 `previewPrice` 调用同一个函数 |
| 运费，第 6 行 | `/shipping` | [ShippingPage](apps/storefront/app.tsx#L18) 只调用 `shippingFee`。同文件的结算页和购物车都没有使用它 |

打开 `impact.html` 核对促销页的导入别名，在 `graph.html` 搜索 `OrderTotal`。折扣查询的 JSON 保存在 `discount.json`，运费查询的 JSON 直接打印到终端。查看 `paths` 的 `path` 和 `mount` 字段，可以沿每一步使用位置找到路由挂载行。两次都不应命中 [`/audit`](apps/admin/app.tsx#L8)。

## 03–04 · 改按钮和改出口，回归范围差在哪？

```sh
node packages/cli/dist/depfox.js consume impact --snapshot market.json --file packages/payments/PaymentButton.tsx --symbol PaymentButton --format json
node packages/cli/dist/depfox.js consume impact --snapshot market.json --file packages/payments/index.ts --export PayNow --format json
```

```text
PaymentButton ──┬── PayNow → Submit → CheckoutPage → /checkout
                └───────────────────→ RefundPage   → /refund
```

改实现会走两条路径。只改 [PayNow](packages/payments/index.ts) 时，只有结算页通过这个出口取得组件。[退款页](apps/admin/app.tsx#L3)直接从实现文件导入。

**如果入口丢了呢？** [测试](../../../tests/integration/showcase.test.ts)在临时副本里把支付包入口指向缺失文件。此时查询实现仍能看到 `/refund`，但 `status` 变为 `incomplete`，两条 `unresolved-request` 指向商城和商家端的导入行。这时不能把未命中的页面视为已排除。

## 05–06 · 从组件到页面，再从页面查回来

```sh
node packages/cli/dist/depfox.js consume refs --snapshot market.json --file packages/payments/PaymentButton.tsx --symbol PaymentButton --format json
node packages/cli/dist/depfox.js consume components --snapshot market.json --page /checkout --format json
```

- `refs.direct` 有两处 JSX 使用，分别是 [PaymentButton](apps/admin/app.tsx#L7) 和 [Submit](apps/storefront/app.tsx#L13)。[商家端](apps/merchant/app.tsx#L3)的导入出现在 `bindings` 中，`used` 为 `false`。转发单独列在 `forwards`。
- `components.direct` 列出结算页直接渲染的 `OrderTotal` 和 `PaymentButton`。后者在源码里的局部名是 `Submit`。比较两次查询结果里的引用 ID，可以确认它们指向同一处 JSX。

## 维护演示

`pnpm demo` 展示六次查询的结果摘要，并从同一份快照生成两份 HTML。六次查询各用一个独立进程，只允许读取 CLI、对应的查询模块和快照。`pnpm demo:render` 用同样的查询结果及演示源码片段重建传播路径 SVG。集成测试会检查离线查询、入口缺失的诊断和 SVG 是否与结果一致。

安装 Chromium 和 FFmpeg 后，在仓库根运行 `pnpm demo:record` 重录首页的两段 GIF。找不到浏览器时可用 `DEPFOX_BROWSER` 指定可执行文件。录制脚本在断网浏览器中打开 CLI 生成的两份 HTML，实际搜索、点击和展开节点，核对导入与引用位置。字幕、指针和橙色标记只用于讲解。

改动案例时先核对业务预期，再运行 `pnpm check`。发布前检查两段动图中最后一次点击的证据是否清晰可见。字体和布局会随环境变化，留意局部放大后的裁切。
