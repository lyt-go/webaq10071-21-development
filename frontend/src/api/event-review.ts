import { listRows } from '@/data/local-store'
import {
  commitReviewState,
  getReviewState,
  resetReviewStorage,
  subscribeReview,
} from '@/data/event-review-store'
import {
  activeSession,
  appendInteraction,
  applyFeedback,
  applyForReview,
  buildEvidenceCsv,
  buildEvidenceJson,
  buildMissingFeedback,
  buildValidFeedback,
  issuePassOpinion,
  markSelectedMissing as reduceMarkSelectedMissing,
  planFeedback,
  selectInteraction,
  startSession,
  type FeedbackReading,
  type InteractionRecord,
  type KeyCaptureDto,
  type ReviewApplication,
  type ReviewState,
} from '@/domain/event-review'

export { subscribeReview, getReviewState }

function locateRecord(
  state: ReviewState,
  interactionId: string,
): { sessionId: string; record: InteractionRecord } | null {
  for (const session of state.sessions) {
    const record = session.records.find((item) => item.id === interactionId)
    if (record) return { sessionId: session.id, record }
  }
  return null
}

/** 反馈读数读取器：默认取事件清单全量；事件页可注册带筛选条件的读取器。 */
let readingReader: (record: InteractionRecord) => FeedbackReading = defaultReadingReader

function defaultReadingReader(): FeedbackReading {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const rows = listRows('event')
  const ids = rows
    .slice(0, 3)
    .map((row) => String(row['登记编号'] ?? ''))
    .filter(Boolean)
  const finished = typeof performance !== 'undefined' ? performance.now() : Date.now()
  return {
    matchedCount: rows.length,
    firstRegistrationIds: ids,
    summary: `事件清单当前可见 ${rows.length} 条记录${ids.length ? `，样例登记编号 ${ids.join('、')}` : ''}，查回读数有效`,
    latencyMs: Math.max(0, Math.round(finished - started)),
    source: '',
  }
}

export function setFeedbackReadingReader(reader: (record: InteractionRecord) => FeedbackReading): void {
  readingReader = reader
}

/** 开启新一轮（一次「这一轮查询」）键盘取证，旧轮次完整保留。 */
export function startKeyboardRound(targetLabel = '事件处理 · 查询按钮'): ReviewState {
  const next = startSession(getReviewState(), targetLabel)
  return commitReviewState(next)
}

/**
 * 登记一次真实键盘操作并启动按笔关联的反馈查回。
 * 两笔调用各自独立调度，等待反馈时重叠；结果只写回各自的 interactionId。
 */
export function captureQueryKeyboard(dto: KeyCaptureDto): InteractionRecord {
  let state = getReviewState()
  let session = activeSession(state)
  if (!session) {
    state = startSession(state, '事件处理 · 查询按钮（键盘自动开轮）')
    commitReviewState(state)
    session = activeSession(getReviewState())
  }
  if (!session) throw new Error('键盘取证轮次初始化失败')
  const { state: appended, record } = appendInteraction(getReviewState(), session.id, dto)
  commitReviewState(appended)
  scheduleFeedbackSettlement(record.id)
  return record
}

function scheduleFeedbackSettlement(interactionId: string): void {
  const located = locateRecord(getReviewState(), interactionId)
  if (!located) return
  const plan = planFeedback(located.record)
  // 每笔请求独立计时：第1笔先回缺证，第2笔的有效读数迟到，形成重叠与乱序结算。
  window.setTimeout(() => settleFeedback(interactionId), plan.delayMs)
}

function settleFeedback(interactionId: string): void {
  const current = getReviewState()
  const located = locateRecord(current, interactionId)
  if (!located) return // 轮次已被清空，迟到结果不写入任何地方
  const record = located.record
  const plan = planFeedback(record)
  const seq = current.feedbackSeq + 1
  const evidence =
    plan.outcome === 'missing'
      ? buildMissingFeedback(seq, record, plan.reason ?? '该笔输入没有可用反馈证据')
      : buildValidFeedback(seq, record, { ...readingReader(record), source: record.id })
  const withSeq: ReviewState = { ...current, feedbackSeq: seq }
  const next = applyFeedback(withSeq, evidence)
  if (next !== current) {
    commitReviewState(next)
  }
}

/** 值班人申请检查本轮可见反馈（幂等：同一轮重复申请返回原申请）。 */
export function submitReviewApplication(sessionId?: string): ReviewApplication {
  const state = getReviewState()
  const targetSessionId = sessionId ?? state.activeSessionId
  if (!targetSessionId) {
    throw new Error('还没有键盘查询轮次，请先按真实键盘操作查询按钮或点击查回入口')
  }
  const { state: next, application } = applyForReview(state, targetSessionId)
  commitReviewState(next)
  return application
}

/** 显式选定某一笔输入（唯一能固定复核对象的入口）。 */
export function chooseReviewInput(applicationId: string, interactionId: string): ReviewState {
  const next = selectInteraction(getReviewState(), applicationId, interactionId)
  return commitReviewState(next)
}

/** 对所选缺证输入补记缺证，申请留待复核。 */
export function markSelectedMissing(applicationId: string): ReviewState {
  const next = reduceMarkSelectedMissing(getReviewState(), applicationId)
  return commitReviewState(next)
}

/** 采用所选输入自己的有效读数，出具标来源的通过意见。 */
export function issueSelectedPass(applicationId: string): ReviewState {
  const next = issuePassOpinion(getReviewState(), applicationId)
  return commitReviewState(next)
}

export function resetEventReview(): ReviewState {
  return resetReviewStorage()
}

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

/** 导出带交互关联的证据 CSV（原事件清单 CSV 保持不含关联，互不覆盖）。 */
export function downloadReviewEvidenceCsv(): { filename: string; content: string } {
  const state = getReviewState()
  const content = buildEvidenceCsv(state)
  const filename = `event-keyboard-interaction-evidence-${new Date()
    .toISOString()
    .slice(0, 19)
    .replace(/[:T]/g, '-')}.csv`
  triggerDownload(filename, content, 'text/csv;charset=utf-8')
  return { filename, content }
}

export function downloadReviewEvidenceJson(): void {
  const content = buildEvidenceJson(getReviewState())
  triggerDownload(`event-keyboard-interaction-evidence-${Date.now()}.json`, content, 'application/json;charset=utf-8')
}

// 便于浏览器内自动化/核对的稳定桥接（不依赖 Vue 组件实例）。
export interface EventReviewBridge {
  getState: () => ReviewState
  startRound: () => ReviewState
  capture: (dto: KeyCaptureDto) => InteractionRecord
  apply: (sessionId?: string) => ReviewApplication
  select: (applicationId: string, interactionId: string) => ReviewState
  recordMissing: (applicationId: string) => ReviewState
  issuePass: (applicationId: string) => ReviewState
  reset: () => ReviewState
  exportCsv: () => { filename: string; content: string }
  exportJson: () => void
  subscribe: (listener: (state: ReviewState) => void) => () => void
}

const bridge: EventReviewBridge = {
  getState: () => getReviewState(),
  startRound: () => startKeyboardRound(),
  capture: (dto) => captureQueryKeyboard(dto),
  apply: (sessionId) => submitReviewApplication(sessionId),
  select: (applicationId, interactionId) => chooseReviewInput(applicationId, interactionId),
  recordMissing: (applicationId) => markSelectedMissing(applicationId),
  issuePass: (applicationId) => issueSelectedPass(applicationId),
  reset: () => resetEventReview(),
  exportCsv: () => downloadReviewEvidenceCsv(),
  exportJson: () => downloadReviewEvidenceJson(),
  subscribe: (listener) => subscribeReview(listener),
}

if (typeof window !== 'undefined') {
  const w = window as Window & {
    __eventInteractionReview?: EventReviewBridge
    __eventReview?: EventReviewBridge
  }
  w.__eventInteractionReview = bridge
  w.__eventReview = bridge
}
