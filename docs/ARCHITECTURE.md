# 齐鲁够级 — 系统架构与工程实现文档

本文档阐述 **齐鲁够级 (Qilu Gouji)** 的全栈 Monorepo 架构设计、正交参数化规则建模、非顺序响应路由状态机、服务端防作弊视野脱敏协议、AI 决策子系统与开发评测命令。

---

## 1. 总体架构与技术栈

系统采用 **全栈同构 TypeScript Monorepo**，使**服务端权威裁判、四档联邦 AI、前端合法选牌预判与自动化仿真测试 100% 共享同一套零 I/O 依赖的纯函数规则引擎**：

```mermaid
flowchart TB
  subgraph Web["apps/web (React 19 + Vite + Tailwind CSS 4 + Zustand)"]
    Lobby["LobbyPage · 建房预设与原子规则定制"]
    Table["HexTableHUD · 6人环形联邦/对头牌桌"]
    Hand["GroupedColumnHand · 28~54张纵向叠列理牌台"]
    Replay["ReplayDialog / ReplayBoard · 逐手牌谱复盘器"]
    Audio["soundEngine / speech · 三态动态配乐与报牌台词"]
  end

  subgraph Server["apps/server (Fastify 5 + ws + better-sqlite3)"]
    RoomMgr["RoomManager · 大厅房间生命周期 / 换座 / AI补位"]
    GameRoom["GameRoom · 权威计时器 / 暂停与托管重连 / 回放录制"]
    DB[("SQLite · 用户会话与完整牌谱存储")]
  end

  subgraph Packages["共享同构核心包"]
    Shared["packages/shared (Zod 协议 Schema · RuleConfig · 五大预设 · Replay 类型)"]
    Engine["packages/engine (确定性够级状态机 · 视野脱敏网关 · 四档联邦 AI)"]
  end

  Web <-->|"WebSocket (/ws) & REST (/api/replays)"| Server
  Web --> Shared
  Web --> Engine
  GameRoom --> Engine
  GameRoom --> DB
  Engine --> Shared
```

| 层级 | 技术选型 | 设计职责 |
| :--- | :--- | :--- |
| **共享协议层 (`@gouji/shared`)** | TypeScript + `Zod` | 卡牌与花色权重编码、`RuleConfigSchema` 正交规则校验、5 套地方预设、`deckSpec` 牌库整除计算、C2S/S2C WebSocket 消息与回放数据结构 |
| **核心引擎层 (`@gouji/engine`)** | 纯 TypeScript 确定性 FSM + `Vitest` | 零外部 I/O；`applyAction(state, seat, action) => { state, events }`、`projectStateForSeat` 座位视野脱敏、`chooseBotAction` 四档零作弊 AI |
| **权威服务端 (`@gouji/server`)** | `Fastify 5` + `ws` + `better-sqlite3` | 游客令牌会话、6 座房间编排、按座位单播脱敏视图、思考计时与断线托管、单人局暂停控制、`ReplayRecorder` 牌谱落盘与 `/api/replays` 查询 |
| **Web 客户端 (`@gouji/web`)** | `React 19` + `Tailwind CSS 4` + `Zustand` + `Framer Motion` | 牌友大厅、建房规则定制、六边形联邦态势牌桌、纵向按点数叠牌架、独立规则页（`/rules.html`）、大牌面预览页（`/large.html`）、牌谱复盘台与 Web Audio 动态音频系统 |

---

## 2. 仓库目录结构

```text
qilu-gouji/
├── pnpm-workspace.yaml
├── package.json                     # 根脚本 (dev / build / test / typecheck)
├── tsconfig.base.json
├── .github/workflows/ci.yml         # GitHub Actions 自动化验证流水线
├── docs/
│   ├── ARCHITECTURE.md              # 系统架构与工程实现文档（本文档）
│   ├── ai-strategy.md               # 四档 AI 策略演进与换边基准测试报告
│   └── minghu-background.md         # 国风场景原画设计说明
├── packages/
│   ├── shared/
│   │   └── src/
│   │       ├── card.ts              # 4副/6副卡牌编码、点数权重与排序
│   │       ├── rules.ts             # RuleConfig Zod Schema、mergeRuleConfig 与 deckSpec
│   │       ├── presets/index.ts     # 五大内置地方规则预设
│   │       ├── view.ts              # 单座位脱敏牌桌视图 PlayerTableView 与公开事件类型
│   │       ├── protocol.ts          # WebSocket C2S / S2C 消息 Schema
│   │       └── replay.ts            # 对局回放与复盘记录结构
│   └── engine/
│       ├── src/
│       │   ├── state.ts             # 完整权威状态 GameState 与座次联邦拓扑辅助函数
│       │   ├── deck.ts              # Mulberry32 种子洗牌、4/6副裁剪与单3/单4保底发牌
│       │   ├── pattern.ts           # 牌型解析、贴2赖子、挂王压制比较与憋三合法性校验
│       │   ├── gouji.ts             # 纯够级/开点发4/主动发4弃点、烧牌资格与抗贡判定
│       │   ├── router.ts            # 非顺序响应路由器（对头应战/让牌/烧牌队列/乱缠/接风）
│       │   ├── phases/
│       │   │   ├── tribute.ts       # 买三/联邦赠三、抗贡校验、点/烧/闷/落顺位进还贡
│       │   │   ├── playing.ts       # 出牌、压牌、烧牌/反烧/首手解烧、单3被闷判落
│       │   │   └── scoring.ts       # 终局触发判定、科次排定与下局贡单生成
│       │   ├── mask.ts              # projectStateForSeat 防作弊视野裁剪与可执行动作计算
│       │   ├── reducer.ts           # createMatchState 与唯一状态推进入口 applyAction
│       │   └── bot/                 # 四档零作弊联邦协作 AI 子系统
│       │       ├── skills.ts        # 新手/熟手/高手/大师四档技能矩阵开关
│       │       ├── memory.ts        # 基于公开出牌与余牌上界的场外牌力推断
│       │       ├── evaluator.ts     # 手牌结构与轮次估值
│       │       ├── partnership.ts   # 联邦送牌、接应与护三策略
│       │       ├── duel.ts          # 对头争点、拦点与烧牌窗口决策
│       │       ├── reply.ts         # 常规顺时针跟牌与控牌保留策略
│       │       ├── finish.ts        # 收尾两手控制与防被闷校验
│       │       ├── endgame.ts       # 残局暗牌采样前瞻推演与双人明牌残局搜索
│       │       └── heuristicBot.ts  # AI 决策总控入口 chooseBotAction
│       ├── scripts/                 # 规则审计、档位对比与换边平衡性评测脚本
│       └── tests/                   # 引擎核心规则、烧牌组合、进贡上限、残局与连局单测
└── apps/
    ├── server/
    │   ├── src/
    │   │   ├── index.ts             # Fastify HTTP (/health, /api/presets, /api/replays) + /ws
    │   │   ├── auth.ts              # 游客免密 Token 会话管理
    │   │   ├── db/schema.ts         # SQLite 数据表与查询封装
    │   │   └── room/
    │   │       ├── RoomManager.ts   # 多房间管理与断线重连映射
    │   │       ├── GameRoom.ts      # 单桌权威状态机驱动、AI 调度、超时托管与暂停
    │   │       └── ReplayRecorder.ts# 完整对局牌谱录制器
    │   └── tests/                   # 房间生命周期、计时器、资料与复盘接口测试
    └── web/
        ├── index.html               # 主应用入口
        ├── rules.html               # 独立可直达的够级规则手册入口
        ├── large.html               # 大牌面布局入口
        ├── src/
        │   ├── store/useGameStore.ts# Zustand WebSocket 状态同步与选牌管理
        │   ├── network/             # WebSocket 自动重连与心跳客户端
        │   ├── audio/               # 动态滤波音乐引擎与普通话报牌/牌友台词调度器
        │   └── components/          # Lobby / Table / Hand / ActionBar / Rules / Replay / Settlement
        └── tests/                   # 快捷跟牌、报牌语音、音效状态机、标签与复盘单测
```

---

## 3. 核心领域建模

### 3.1 牌库裁剪与 6 整除数学不变量 (`deckSpec`)

6 人分两联邦交叉落座（座位 `0, 2, 4` 为甲联邦，`1, 3, 5` 为乙联邦，正对面 `(s + 3) % 6` 为对头）。牌库生成器通过 `deckSpec(rules)` 统一处理 **4 副（216 张）** 与 **6 副（324 张）** 及不同留 `3`、留 `4` 组合，确保总牌数严格被 6 整除：

- 每副牌除 `3`、`4` 外共 `46` 张，`deckCount` 副基础牌为 `46 × deckCount`。
- 按规则加入指定数量的 `3`（`6` 张单 3、全保留 `4 × deckCount` 张，或 `0` 张）与 `4`（`6` 张单 4、全保留 `4 × deckCount` 张，或 `0` 张）。
- 若相加后模 6 有余数（如 4 副单 3 单 4：`4 × 46 + 6 + 6 = 196` 余 `4`），自动抽掉余数张 `5`（传统短牌预设按惯例抽 `6`），得到精确可均分的 `192` 张（每人 `32` 张）；而 6 副单 3 单 4（`6 × 46 + 6 + 6 = 288` 张，每人 `48` 张）天然被 6 整除无需抽牌。
- 单 `4` 模式下发牌保证每人起手恰好持有 1 张 `4`；单 `3` 模式下 6 张 `3` 随机洗入牌库，发牌后进入自动 **联邦免费赠三（回一张最小普通牌） / 向敌方用 `2` 买三** 阶段。

### 3.2 牌型解析与压牌阶梯 (`pattern.ts`)

够级无顺子或三带一，任意合法出牌均由 **单一普通点数（可贴 `2` 赖子与大小王）**、**纯 `2`（可挂王）** 或 **纯王** 构成：
1. **张数严格相等**：任何跟牌/压牌总张数必须与上家完全一致。
2. **底牌点数单调递增**：含普通牌或 `2` 的跟牌，其生效底牌点数必须严格高于上家（贴 `2` 按所贴普通牌点数计；更高规格的王不能弥补底牌点数不足，例如 `5 5 大王` 不可压 `Q Q 小王`）。
3. **王级压制规则**：
   - 上家未挂王：可用更高点数的无王牌压，或用更高底牌挂王 / 纯王压。
   - 上家挂小王（无大王）：跟牌必须包含至少 `1` 张大王。
   - 上家挂大王：默认带大王即封顶不可压；开启 `doubleBeatsSingleBigJoker` 时，允许 `2` 张大王压 `1` 张大王。
4. **憋三与点牌 `4` 约束**：
   - 开启憋三且未免憋时，非最后一手严禁含 `3`，且每次出牌后手中必须仍留有至少 1 张 `3`。
   - 开启点牌 `4` 且尚具开点资格时：跟牌阶段锁定 `4` 不可出；纯够级牌赢下牌权后下一手 `mustPlayFour` 必须一次打出手中全部 `4` 完成开点；自由领牌且未挂王锁时，允许单独打出全部 `4` **主动弃点**。

### 3.3 非顺序出牌路由状态机 (`router.ts`)

`PLAYING` 阶段通过 `TurnSubState` 精确管理五种响应窗口：

```mermaid
stateDiagram-v2
  [*] --> LEAD: 首发或上一轮牌权落定

  LEAD --> NORMAL_CLOCKWISE: 普通牌 / 已入乱缠 / 对头已走且自由顺延
  LEAD --> GOUJI_OPPONENT: 够级牌且对头在场 (默认对头优先)
  LEAD --> BURN_WINDOW: 够级牌且开启【烧牌优先】

  NORMAL_CLOCKWISE --> NORMAL_CLOCKWISE: 顺时针跟牌或过
  NORMAL_CLOCKWISE --> LEAD: 其余在场玩家全过 (走科则按接风规则移交)

  GOUJI_OPPONENT --> GOUJI_OPPONENT: 对头反压够级牌 (顶牛对决)
  GOUJI_OPPONENT --> BURN_WINDOW: 对头选择【让牌】或【过】
  GOUJI_OPPONENT --> LEAD: 烧牌已问过且对头选择【过】

  BURN_WINDOW --> GOUJI_OPPONENT: 让牌/烧牌优先队列全过 -> 回到对头应战
  BURN_WINDOW --> LEAD: 对头已过且无人烧牌 -> 原出牌者赢下牌权(纯够级触发发4开点)
  BURN_WINDOW --> LEAD: 旁家声明【烧牌】压制并挂载每手挂王锁
```

- **单 3 被闷即刻裁决**：在 `last_three` 闷牌规则下，当某玩家的上一手牌被**敌方联邦**压制、且该玩家手中仅剩最后 1 张 `3` 时，引擎立即判定其被闷，授予当前末位名次（如大落 `#6` 或二落 `#5`）并记录闷贡债权。
- **顺位进还贡清算 (`tribute.ts`)**：连局买三完成后先校验抗贡（如四王或双大王），再严格按 **`点贡 > 烧贡 > 闷贡 > 落贡`** 顺位提取输家手中的大王、小王与 `2`（牌不够交则免交剩余部分，不抽 `A` 及以下普通牌，不跨局累欠）；全桌进贡收齐后统一分发并执行等量还贡。

---

## 4. 防作弊视野脱敏与单人局扩展 (`mask.ts`)

服务端从不广播完整 `GameState`，而是对每个连接座位独立调用 `projectStateForSeat(state, viewerSeat, deadlineMs)` 生成 `PlayerTableView`：
- **手牌隔离**：仅包含 `viewerSeat` 本人的 `myHand: Card[]`；其余 5 个座位仅暴露公开的 `handCount`、开点/弃点标记、烧牌状态、科次与最近一手明牌。
- **单人局专属投影**：当本局发牌时全桌仅有 1 名真人玩家（`soloViewerSeat === viewerSeat`）时，允许该真人调用暂停/继续（冻结计时器剩余毫秒数），并在该真人本人走科出完手牌后向其附加只读 `spectatorHands`，实现单机走科后的明牌观战体验（多人联机局该字段恒为空）。

---

## 5. 开发、测试与评测命令

### 常用工作区命令

```bash
# 并行启动后端 (默认 http://0.0.0.0:3001) 与前端 Vite 开发服 (http://localhost:5173)
pnpm dev

# 全量 TypeScript 严格类型检查
pnpm typecheck

# 运行全仓 Vitest 单元测试与多预设百局连打仿真测试
pnpm test

# 构建前端静态产物与校验服务端编译
pnpm build
```

### 服务端环境变量 (`apps/server`)

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `PORT` | `3001` | Fastify HTTP 接口与 `/ws` WebSocket 监听端口 |
| `HOST` | `0.0.0.0` | 服务绑定地址 |

### AI 档位与策略基准评测脚本 (`packages/engine/scripts/`)

```bash
# 规则一致性审计
pnpm exec tsx packages/engine/scripts/auditRules.ts

# 四档 AI 相邻等级固定种子换边对战评测
pnpm exec tsx packages/engine/scripts/compareLevels.ts

# 自定义局数与种子基数的换边平衡性评测 (支持单项技能消融对比)
pnpm exec tsx packages/engine/scripts/balance.ts master expert 600

# 开点、烧牌、被闷与四贡行为统计报告
pnpm exec tsx packages/engine/scripts/strategyReport.ts expert 200
```
