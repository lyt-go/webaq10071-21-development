# 加载时序图

登记页面加载时序剖面，记录首次加载至交互就绪的完整资源序列。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 加载序列 | `timeline` | 加载序列 | 页面路径、起始时刻、就绪时刻 |
| DNS解析 | `dns` | DNS解析 | 解析域名、解析耗时、返回地址 |
| TCP连接 | `tcp` | TCP连接 | 目标地址、握手耗时、复用标记 |
| TLS握手 | `ssl` | TLS握手 | 证书域名、协议版本、握手耗时 |
| 首字节时间 | `ttfb` | 首字节时间 | 请求URL、TTFB毫秒、服务响应 |
| 首次绘制 | `fcp` | 首次绘制 | 绘制元素、绘制时刻、屏幕占比 |
| 最大绘制 | `lcp` | 最大绘制 | 元素标签、呈现时刻、加载来源 |
| 首次输入 | `fid` | 首次输入 | 事件类型、输入延迟、处理耗时 |
| 交互就绪 | `tti` | 交互就绪 | 就绪时刻、长任务数、阻塞因素 |
| 慢资源 | `slow` | 慢资源 | 资源路径、加载耗时、阻塞影响 |
| 加载优先级 | `priority` | 加载优先级 | 资源路径、请求优先级、获取次序 |
| 阻塞清单 | `block` | 阻塞清单 | 阻塞资源、阻塞类型、阻塞时长 |
| 渲染阶段 | `render` | 渲染阶段 | 阶段名称、开始时刻、结束时刻 |
| 内存回收 | `gc` | 内存回收 | 回收类型、回收时刻、释放体积 |
| 事件处理 | `event` | 事件处理 | 事件类型、捕获时间、处理耗时 |
| 聚合分析 | `summary` | 聚合分析 | 页面路径、采样次数、中位耗时 |
| 阈值监控 | `threshold` | 阈值监控 | 指标名称、预设阈值、达标判定 |
| 导出报告 | `export` | 导出报告 | 报告格式、覆盖日期、生成时刻 |

## 键盘查询交互证据与首次输入复核（事件处理增强）

事件处理页（`/event`）在原清单与筛选之外，新增了「键盘查回反馈 · 首次输入复核」面板
（`src/components/EventKeyboardReview.vue`，领域规则在 `src/domain/event-review.ts`，
持久化在独立键 `load-timeline:event-review:v1`，服务入口 `src/api/event-review.ts`）：

- 入口按钮「按一次真实键盘操作查回反馈」（`data-testid="keyboard-feedback-entry"`）开启一轮取证，
  并把焦点交给筛选栏原有的「查询」按钮（`data-testid="query"`）；也可以不点击入口，直接对查询按钮
  做真实键盘操作，面板会自动开轮采集。
- 每一笔真实键盘操作生成独立交互记录（`IR-xxxx`），同一轮的两笔输入在等待反馈时重叠，反馈按
  `interactionId` 各自异步结算：第一笔无可用反馈（缺证），第二笔回传属于它自己的有效读数。
- 「申请检查这一轮查询的可见反馈」（`data-testid="apply-review"`）建立复核申请（`AP-xxxx`），
  申请初建时不指定验收交互；值班人用单选（`data-testid="select-interaction-1/2"`）或点击卡片
  固定所选输入。首次输入复核（`data-testid="first-input-review"`）只按所选输入判定：
  - 所选为缺证那笔：可见「缺证」状态，可「记录首笔缺证，让原申请留待复核」，不产生通过意见；
  - 所选为有证据那笔：可「出具标了来源的通过意见」（`data-testid="issue-pass-opinion"`），
    意见 `OP-xxxx` 的来源严格等于所选交互编号（`data-testid="pass-opinion"` 的 `data-source`）。
- 选择一旦固定，迟到的另一轮结果只更新它自己的记录，不会替换已选输入；任何反馈都只写回自己的
  `interactionId`，两笔来源与全部历史轮次都保留在 localStorage 与「导出交互关联证据」CSV 中
  （`data-testid="export-review-evidence"`）。原「导出事件处理清单」（`event.csv`）保持原结构，
  不混入交互关联。同一复核面板也挂在「首次输入」（`/fid`）页面，便于把两轮证据交给首次输入复核。
- 生产页面 `desk.html` 额外加载零依赖轻量采集器 `frontend/keyboard-collector.js`
  （`window.__keyboardCollector`）：按键路径只做 O(1) 内存记录，不序列化、不写存储、不读布局，
  连续 100 次相同键盘操作不新增超过 50ms 的主线程长任务。

浏览器内自动化可使用稳定桥接 `window.__eventInteractionReview`
（`getState/startRound/capture/apply/select/recordMissing/issuePass/reset/exportCsv`）。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `load-timeline:entries` 这一项，或调用 `resetModule(模块)`。
