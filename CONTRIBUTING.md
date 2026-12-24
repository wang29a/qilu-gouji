# 贡献指南 (Contributing Guide)

欢迎为 **齐鲁够级 (Qilu Gouji)** 贡献山东各地特色规则预设、AI 策略优化、界面交互改进或 Bug 修复！

## 本地开发流程

1. 确保本地已安装 `Node.js >= 22` 与 `pnpm >= 10`。
2. 安装依赖并运行开发服：
   ```bash
   pnpm install
   pnpm dev
   ```
3. 提交代码前，请确保以下三项检查全部通过：
   ```bash
   pnpm typecheck
   pnpm test
   pnpm build
   ```

## 如何新增一套地方规则预设

所有规则差异必须通过 `@gouji/shared` 中的正交配置项驱动，**请勿在引擎状态机中按预设 ID 硬编码特殊分支**：

1. 若现有 `RuleConfig`（位于 `packages/shared/src/rules.ts`）已涵盖所需开关，直接在 `packages/shared/src/presets/index.ts` 中新增预设常量并加入 `RULE_PRESETS`。
2. 若需引入新的原子机制开关：
   - 在 `packages/shared/src/rules.ts` 的 `RuleConfigSchema` 中定义字段及默认值（确保向后兼容已保存房间配置）；
   - 在 `packages/engine/src/` 对应模块实现纯函数逻辑，并在 `packages/engine/tests/` 补充确定性单元测试；
   - 运行多预设通局仿真测试验证无死锁、手牌数恒定。

## AI 策略调优规范

修改 `packages/engine/src/bot/` 下的策略后：
1. **严守零作弊红线**：AI 仅允许访问本人手牌（`state.seats[seat].hand`）与全体玩家可见的公开牌桌记录（如 `playedRanks`、`recentTricks`、各座位公开余牌数与开点/烧牌状态），严禁读取其他座位的暗牌或洗牌种子。
2. **换边基准检验**：使用 `packages/engine/scripts/balance.ts` 在至少 300~600 副固定种子换边对局下验证胜率、被闷率与跨联邦净贡变化，避免凭单局个例引入退化。
