# 齐鲁够级 — 系统架构与工程实现文档

本文档阐述 **齐鲁够级 (Qilu Gouji)** 的全栈 Monorepo 架构设计、正交参数化规则建模、非顺序响应路由状态机、服务端防作弊视野脱敏协议、AI 决策子系统与开发评测命令。

---

## 1. 总体架构与技术栈

网页版和 macOS 单机版共用 TypeScript 规则引擎与四档 AI。联机时由服务端裁决并向各座位发送可见信息。单机时由设备执行整局计算，在本机保存进度。

```mermaid
flowchart TB
  subgraph Web["apps/web (React 19 + Vite + Tailwind CSS 4 + Zustand)"]
    Lobby["LobbyPage · 建房预设与原子规则定制"]
    Table["HexTableHUD · 6人环形联邦/对头牌桌"]
    Hand["GroupedColumnHand · 28~54张纵向叠列理牌台"]
    Replay["ReplayDialog / ReplayBoard · 逐手牌谱复盘器"]
    Audio["soundEngine / speech · 三态动态配乐与报牌台词"]
  end

  subgraph Mac["apps/rust-mac · macOS 单机版"]
    Solo["本地对局 · AI 调度 · 复盘重打"]
    Host["Rust · winit 窗口、输入和存档"]
    Bridge["Swift · JavaScriptCore、图片、字体和声音"]
    Save[("solo.json · 本机存档")]
    Host <--> Bridge
    Bridge <--> Solo
    Host --> Save
  end

  subgraph Server["apps/server (Fastify 5 + ws + node:sqlite)"]
    RoomMgr["RoomManager · 大厅房间生命周期 / 换座 / AI补位"]
    GameRoom["GameRoom · 权威计时器 / 暂停与托管重连 / 回放录制"]
    DB[("SQLite · 用户会话、单人存档与完整牌谱存储")]
  end

  subgraph Packages["共享同构核心包"]
    Shared["packages/shared (Zod 协议 Schema · RuleConfig · 五大预设 · Replay 类型)"]
    Board["packages/table · 布局、交互、出牌轨迹、报读"]
    Renderer["packages/table-render · Rust wgpu 绘制"]
    Engine["packages/engine (确定性够级状态机 · 视野脱敏网关 · 四档联邦 AI)"]
  end

  Web <-->|"WebSocket (/ws) & REST (/api/replays)"| Server
  Web --> Board
  Solo --> Board
  Board --> Engine
  Host --> Renderer
  Web --> Shared
  Web --> Engine
  Solo --> Engine
  Solo --> Shared
  GameRoom --> Engine
  GameRoom --> DB
  Engine --> Shared
```

| 层级 | 技术选型 | 设计职责 |
| :--- | :--- | :--- |
| **共享协议层 (`@gouji/shared`)** | TypeScript + `Zod` | 卡牌与花色权重编码、`RuleConfigSchema` 正交规则校验、5 套地方预设、`deckSpec` 牌库整除计算、C2S/S2C WebSocket 消息与回放数据结构 |
| **核心引擎层 (`@gouji/engine`)** | 纯 TypeScript 确定性 FSM + `Vitest` | 零外部 I/O；`applyAction(state, seat, action) => { state, events }`、`projectStateForSeat` 座位视野脱敏、`chooseBotAction` 四档零作弊 AI |
| **权威服务端 (`@gouji/server`)** | `Fastify 5` + `ws` + `node:sqlite` | 游客令牌会话、6 座房间编排、按座位单播脱敏视图、思考计时与断线托管、多局赛制、单人存档与观战倍速、`ReplayRecorder` 牌谱落盘与 `/api/replays` 查询 |
| **Web 客户端 (`@gouji/web`)** | `React 19` + `Tailwind CSS 4` + `Zustand` + `Framer Motion` | 牌友大厅、建房规则定制、六边形联邦态势牌桌、纵向按点数叠牌架、独立规则页（`/rules.html`）、大牌面预览页（`/large.html`）、牌谱复盘台与 Web Audio 动态音频系统 |
| **macOS 单机版 (`@gouji/rust-mac`)** | Rust、winit、wgpu、Metal、Swift、JavaScriptCore | 本地六人牌局、鼠标与键盘操作、自动存档、逐手复盘和重打 |

[单机版](../apps/rust-mac/README.md)在构建时把对局逻辑和菜单打包为 `game.js`，从网页素材导出本地纹理与声音。运行时，winit 收集窗口事件和输入，Rust 调用 Swift 桥接层，在 JavaScriptCore 中执行对局逻辑。Rust 读取返回的绘制指令，交给[绘制库](../packages/table-render/src/lib.rs)按图层顺序提交到 Metal。存档由 Rust 先写临时文件再替换，Swift 负责图片解码、文字栅格化和音频播放。

网页和单机版从 [@gouji/table](../packages/table/src/) 读取牌桌布局、选牌逻辑、跟牌提示和出牌轨迹。网页用 PixiJS 绘制，两端使用同一条曲线计算扑克牌的飞行与落桌回弹。根目录的 `pnpm qa:table` 会在 Mac 上重新构建两端，将网页选牌坐标传给 Metal 程序，并核对四副、六副两种牌例出牌后的每张手牌。

单机牌谱记录本局起始状态和引擎接受的操作。复盘时，`review.ts` 按原顺序重放操作，每隔 16 步缓存一次局面。玩家选择「从此重打」后，练习过程不写入原存档，退出时仍能按原战报继续下一局。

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
│   ├── table/                       # Web 与独立单机版共用的 TS 牌桌逻辑
│   ├── table-render/                # Rust 绘制库与 WGSL 着色器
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
    ├── rust-mac/                    # winit 窗口、Metal 设备与 macOS 服务
    │   ├── package.sh               # 导出资源、编译并签名封装应用
    │   ├── src/                     # Rust 窗口与宿主、TypeScript 对局和复盘
    │   ├── Mac.swift                # JavaScriptCore、图片、字体和声音服务
    │   ├── bench/                   # 性能采样、AppKit 对照和安装包验收
    │   └── tests/                   # 单机逻辑与两端一致性测试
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

# 构建网页静态资源和单机版 game.js，校验服务端编译
pnpm build
```

`pnpm typecheck` 和 `pnpm test` 覆盖单机版 TypeScript 代码。`pnpm build` 打包网页与单机游戏逻辑。GitHub Actions 的 macOS 任务另行编译 Rust 客户端、Swift 桥接库和测试用 AppKit 对照程序。完整打包与离屏验证需要在支持 Metal 的 Mac 上按[单机版说明](../apps/rust-mac/README.md#如何构建)运行。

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


整局规则、跨局贡单和自定义选项的复验方法见[够级整局规则复验](./rule-audit.md)。

## 多局比赛与单人存档

`packages/shared/src/series.ts` 定义赛制与比赛记分。服务端只在权威引擎产生本局结算后累计一次，下一局仍由引擎处理贡单。比赛结束后再次开赛清空上一场比分和贡单。参见[赛制与后续更新](./roadmap.md)。

单人桌按访客 ID 和房间 ID 将当前局状态与尚未公开的复盘写入 SQLite 的 `solo_saves`。大厅只返回该访客的摘要。存档退出会撤掉计时器并回收房间，保留原局 ID、操作序号、暂停状态和剩余决策时间。恢复时重新生成该座位的脱敏视图。多人局不能通过其他人退出在当局获得单人权限。

直接结算仅供已经确定名次的单人玩家使用。服务端逐手调用相同的 AI 与出牌校验，保留事件记录和复盘，省略中途等待与画面广播。结算之前的最后一个存档保留到本局打完。

### 复盘练习与个人战绩

新牌谱保留完整规则、进还贡后的起手牌、免憋标记、抗贡触发座位、真人数和赛制。浏览器调用 `restoreDecision`，用起手牌初始化状态，逐步执行分歧前的原始动作，再调用 `projectStateForSeat` 展示练习视角。其他座位调用同一套引擎和原桌难度的 AI。练习过程中没有正式房间操作，练习结果仅在本地保存摘要。已完局的牌谱仍包含六家手牌，盲打只约束展示，不能用于需要防作弊的竞赛。

`GET /api/replays?records=1` 沿用牌谱的访客令牌鉴权。SQLite 在 `replay_players.record` 中为每位参与者缓存个人结算摘要，旧记录和没有个人贡牌明细的缓存首次查询时从原牌谱补算，已缓存的未结算牌谱保持为空。生涯按访客身份和原始座位汇总，包括托管代打的结果。统计查询不受最近 50 条复盘列表的限制，也不返回起手牌或逐步事件。

### 牌桌邀请与换座

公开桌用 `r_`，私人桌用 `p_` 加 16 位随机房号。房号即邀请凭据。服务端从大厅和公开对局查询中剔除私人桌。登录后用 `lobby:preview` 打开候场座次图。每个连接最多查看一桌，服务端同步玩法、空座、房主座号和 AI 座号，隐藏成员昵称、头像和账号。传入空值关闭预览，入座、开局或散桌后也停止同步。入座时服务端重新检查状态和目标位置，座位被抢先占用时由本人重选。

候场时只有房主可以用 `room:release_bot` 腾出指定的 AI 座位。服务端核对座号和 AI 身份，保留其他席位的准备状态。真人换座需要当事人确认，`room:answer_swap` 校验申请 ID、应答者和 30 秒有效期。申请人只能撤回，只有被邀请者可以同意。双方处理申请前不能换到第三个座位，离座或掉线会取消申请。候场快照提供服务器时间、换座截止时间和掉线留座截止时间，客户端用半个往返延迟校正倒计时，座位变化以服务端通知为准。

### 每日残局与牌友表现

`daily.ts` 保存独立公开牌例的种子、决策位置和目标。浏览器用熟手 AI 回放至该位置，沿用练习分支和座位投影，按开点、接风、领牌权与走科事件判题。题库可在客户端重建，不用于有奖或排位竞赛。调整引擎或熟手策略后要重新验证全题库的起点和解法，测试入口为 `apps/web/tests/daily.test.ts`。人物偏好只存在于前端，依据 AI 昵称匹配已有录音、发言间隔和图案。
