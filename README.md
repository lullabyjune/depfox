# DepFox

**Frontend Dependency Analysis**

*Analyze once. Discover how your code connects.*

DepFox 是一款面向前端团队的静态依赖分析工具。它的目标是从源码生成一份可离线查询的 JSON 快照，让开发者和 Agent 沿着符号、组件与页面之间的关系回答业务问题。

**当前处于设计阶段，尚无可安装的 CLI。** M1 以内部可用为目标，计划在真实 React 项目中验证分支变更的影响范围和跨包组件的使用位置。下面用一个简化的订单页说明预期结果。

| 问题 | 预期结果 |
| --- | --- |
| 改了 `Button` 的一行实现，哪些页面需要回归？ | 找到 `/order`，展示 `Button → InternalButton → OrderPage` 的影响链路。 |
| 准备下线 `Button`，要改哪些代码？ | 定位到 `InternalButton` 中直接使用它的文件和行号，识别导入别名。 |
| 只拿到快照，能查出 `/order` 直接使用了哪些组件吗？ | 查到 `InternalButton`，再沿引用关系找到它使用的 `Button`。 |

[设计文档](docs/README.md) · [首版目标与里程碑](docs/16-milestones.md) · [离线快照示例](docs/14-offline-snapshot.md)
