# 多渠道订单系统的容量与精度实测

2026-12-26，Windows x64，Node 22.22.3，DepFox alpha.2。[样本与预期](../samples/react-enterprise/README.md) · [六档实测数据](experiments/enterprise-results.win32.json) · [里程碑](16-milestones.md)

本文保留 alpha.2 的历史测量和失败现场。alpha.3 已重新验收日常档的扩大提示，见[当前结果及剩余误报](32-m1-v4-acceptance.md)。以下压力档数据仍属于原版本。

**千万项只完成了解析、链接和边归并。** 当前候选在生成快照标识时失败，无法交付千万项离线图。在本组样本中，完成写入、重读和声明级核对的最大档为 **2,082,145 项**。两个 Hook 成员变更在所有可查询档位均出现误报，声明级验收不等同于成员精度通过。

## 测量口径

按 DepFox 实际的 Symbol 条数加 `(from, to)` 归并后的 Edge 条数。Reference、Rule、导入数量、源码行数都不加入合计。[计数器](../tests/enterprise/distribution.mjs)逐条检查端点对唯一、规则非空、证据指向正确的来源和使用者，并从页面挂载逆向遍历。逆向可达只说明存在静态链路，不表示运行时一定触发，也未逐条求解规则条件。

[测量脚本](../tests/enterprise/measure.mjs)调用发行产物的 `buildWith`，透传 JavaScript 适配器，在引擎归并后、Core 最终校验和计算标识前只读统计。随后继续实际构图和写盘。表中失败档的数据来自这个中间阶段，没有可供离线验证的快照。成功档另开进程，在限制源码读取的条件下执行查询。

| 档位 | 渠道 × 每流程字段 | 源文件 | Symbol | 归并 Edge | 合计 | 写出和离线声明核对 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| pilot | 1 × 12 | 1,052 | 52,296 | 223,345 | 275,641 | 通过 |
| high | 1 × 84 | 1,052 | 347,208 | 1,532,017 | 1,879,225 | 通过 |
| wide | 4 × 22 | 4,148 | 372,832 | 1,620,225 | 1,993,057 | 通过 |
| wide23 | 4 × 23 | 4,148 | 389,216 | 1,692,929 | 2,082,145 | 通过 |
| wide24 | 4 × 24 | 4,148 | 405,600 | 1,765,633 | 2,171,233 | 生成标识失败 |
| capacity | 4 × 120 | 4,148 | 1,978,464 | 8,745,217 | 10,723,681 | 生成标识失败 |

建议用 `wide23` 作为当前大图的端到端复验档，保留 `wide24` 与 `capacity` 作为未达标的边界及目标档。不同路径、标识符和证据长度都会改变容量。这是同一组输入上的相邻实测点，不能作为产品的通用上限或时延承诺。

## 这张图包含什么

三个应用有 15 个手写页面挂载。八个业务域分四对，每个域有直属、合作、批发和海外四个渠道。四渠道样本有 4,096 个审核模块、8,352 处流程间调用。32 个分派文件每个有 1,797 行非空非注释代码、128 条 import 和 129 条 export。TypeScript 审计检查实际调用和导入来源，确认 4,000 个流程菱形、32 个跨包环，以及 `capacity` 的 491,520 组字段菱形。环按配对业务和连续 16 个版本划分，菱形允许重叠，二者都不作为图规模加数。

| 分布 | wide23 | capacity |
| --- | ---: | ---: |
| 函数声明 | 385,088 | 1,974,336 |
| 变量声明 | 4,128 | 4,128 |
| 同文件 Edge | 663,572 | 3,444,756 |
| 同包跨文件 Edge | 12,235 | 12,235 |
| 跨工作区 Edge | 1,017,122 | 5,288,226 |
| 入度 P50 / P95 / 最大 | 4 / 6 / 128 | 4 / 6 / 128 |
| 出度 P50 / P95 / 最大 | 1 / 3 / 98,304 | 1 / 3 / 495,616 |
| 挂载逆向可达的 Symbol + Edge | 389,213 + 1,692,914 | 1,978,461 + 8,745,202 |

分布按依赖向使用者传播的方向统计，工作区表把每条边归入使用者所在包。`capacity` 另有 8,876,323 条 Reference、8,876,298 条 Rule。各档按包的数量及度数直方图见[测量记录](experiments/enterprise-results.win32.json)。

只有 18 个共享计算函数具有超过 256 的出度，跨包扇出高度集中。渠道和合同结构是可控的重复变体，实际页面数量没有随字段宽度增长。这能检验热点、深链、循环、同页多路径和大快照开销。真实老项目的框架异构性、业务分支多样性和实际误报率还需要独立业务标注。

## 能查到什么

- `wide23` 逐一验证 4,096 个审核声明的页面集合、12,448 处直接调用，以及各渠道间传播方向。再从每个流程的首项基数函数、末项记账函数出发，共 8,192 个内部起点，检查每条代表路径都经过本流程的操作表和审核函数。共享函数 `bounded` 展开 389,187 个状态，检查 770,280 条边，给出 14 个页面的解释，排除 `/audit`。
- 字段步骤和操作表的 1,695,744 处引用、1,668,096 条入边按独立源码模型逐项对照。对照实验只更换 `releaseInvoice0` 的扣减来源。19,528 个 Symbol、77,937 条 Edge、81,043 条 Reference 和 8 个结果页面均相同，测试仍检出 `withheld` 被换成 `disputed`。丢一条回退分支但保留导入的破坏也由源码审计检出。
- 直接使用未包装的 CLI 对 `wide23` 单独构图，两份 JSON 的 SHA256 相同。离线查 `packages/sales/direct/review000.js` 的 `review000` 命中预期 8 页。状态为 `incomplete`，销售和返利入口的动态渠道选择共返回 4 条 `member-widened`，涉及两处源码位置。

### 金额变更的反例

固定日常样本用两套独立临时 Git 仓库提交单行修改，核对 merge base、选择行、起点、路径、页面和无源码回放。四个容量成功档用相同声明做离线查询。下表只把确定无关的页面计为误报。

| 纯函数变更 | 必须命中 | 可能命中 | 实测多报 |
| --- | --- | --- | --- |
| `netAmount` 总额舍入 | /orders、/preview、/summary | /custom | /currency、/discount、/fixed |
| `campaignSaving` 优惠比例 | /discount | /custom | /currency、/fixed、/orders、/preview、/summary |

两次均返回同一组 7 页、`matched`、零诊断。同文件的遮蔽变量正确排除，确定页没有漏报。`/custom` 动态选键需要提示不确定性。按成员缩小范围属于后续增强，但在无法区分时提示扩大范围已是 M1 要求，**这两次没有给出提示**。`pnpm test:enterprise:diagnostics` 检查 M1 提示，`pnpm test:enterprise:precision` 同时检查成员精度。两条命令均以 1 退出。[告警判据和反例](31-operations.md#变形及差集)区分真正的传递路径与同文件无关的告警。这两次修改仅能说明这条链路上的具体缺口，不能代替项目总体精度统计。

## 第一次失败在哪里

`capacity` 使用 22,528 MiB 老生代上限，183.2 秒完成归并，此时进程峰值约 8.06 GiB。541.2 秒时在 [Core 的 identity](../packages/core/src/validate.ts) 内执行 `JSON.stringify` 抛出 `RangeError: Invalid string length`，峰值约 15.71 GiB。`wide24` 在同一位置失败。两者都未执行快照文件写入。

本机 Node 的单字符串上限为 536,870,888 个字符，`wide23` 的快照已有 532,107,991 个字符。身份计算需要先把规范化的完整对象变成一个字符串。单独扩大堆不能解除字符串限制。[CLI 写出](../packages/cli/src/producer.ts)及整文件读取也有类似约束。后续设计需要同时考虑标识计算、写出、离线重读与校验，本轮没有更改产品或快照格式。

原始 CLI 在 `wide23` 构图 62.43 秒，其中解析 29.36 秒、链接 1.82 秒，写出另用 2.14 秒。新进程打开快照用 34.20 秒，打开后单次审核查询用 46.3 毫秒。构图与写出进程峰值约 5.35 GiB，查询进程约 5.38 GiB。统计脚本的 `elapsedMs` 为启动后累计时间，`peakKiB` 为进程截至该点的峰值。批量回放的 `queryMs` 包含测试断言，部分运行与其他验证并发，不能和单次查询直接比较。

## 复现

在仓库根目录运行。源码和测量输出均选择不存在的新目录。普通 `pnpm check` 只读日常固定资产，不展开大图。

```sh
pnpm build
node --import tsx scripts/enterprise/materialize.mjs wide23 .depfox/try-wide23
node tests/enterprise/source.mjs .depfox/try-wide23 wide23
node --max-old-space-size=10240 tests/enterprise/measure.mjs .depfox/try-wide23 .depfox/try-wide23-result
node tests/enterprise/offline.mjs .depfox/try-wide23-result wide23
```

测量阶段写 `report.json`。成功后才有 `graph.json`，离线核对后有 `offline.json`。外层审计先读样本提取预期，真正查询的子进程只允许读取查询入口、断言程序和快照。更换档位时替换上面的档名和路径。`pilot` 使用 8,192 MiB，`capacity` 使用 22,528 MiB，其他档用 10,240 MiB。大档需要预留足够物理内存。若在 `finalize` 失败，保留失败报告，不计为成功或零命中。

```sh
node --max-old-space-size=10240 packages/cli/dist/depfox.js build --root .depfox/try-wide23 --out .depfox/try-wide23-result/cli.json
node --max-old-space-size=10240 packages/cli/dist/depfox.js impact --snapshot .depfox/try-wide23-result/cli.json --file packages/sales/direct/review000.js --declaration review000 --metrics
```

日常 Git、独立严格检查以及故障重放见[样本说明](../samples/react-enterprise/README.md)。测量记录仅作历史证据，不作为测试预期。
