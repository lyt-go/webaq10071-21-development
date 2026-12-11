// 事件处理 · 真实键盘查询 → 交互记录 → 反馈证据 → 首次输入复核
//
// 核心不变量（由纯函数保证，界面与存储都只能走这里的规则）：
// 1. 每一笔真实键盘操作都是一条独立的 InteractionRecord，拥有全局唯一编号；
// 2. 反馈证据只按 interactionId 关联回自己的那一笔，禁止把另一轮的反馈填进本笔回执；
// 3. 首次输入复核只按值班人显式选中的 selectedInteractionId 判断，迟到的结果
//    只能更新它自己的记录，永远不会替换已选输入；
// 4. 所选输入没有有效反馈时，复核结论就是「缺证」，申请可以留待复核，但不能出具通过意见。

export const REVIEW_STORAGE_KEY = 'load-timeline:event-review:v1'

export type InteractionStatus = 'pending' | 'evidence' | 'missing'

export type ApplicationStatus =
  | '待选择验收交互'
  | '待复核'
  | '缺证留待复核'
  | '已出具通过意见'

export interface KeyCaptureDto {
  key: string
  code: string
  trusted: boolean
  targetLabel: string
}

export interface InteractionRecord {
  /** 交互记录编号，如 IR-0001；同时是反馈来源的关联键 */
  id: string
  sessionId: string
  /** 同一轮查询内的第几笔键盘操作，从 1 开始 */
  round: number
  key: string
  code: string
  trusted: boolean
  targetLabel: string
  /** Date.now() 毫秒，便于排序与延迟判断 */
  occurredAtMs: number
  capturedAtIso: string
  status: InteractionStatus
  /** 关联的反馈回执编号（FeedbackEvidence.id），缺证时为 null */
  feedbackId: string | null
  /** 复核时人工补记的缺证标记（不伪造反馈） */
  missingMarked: boolean
}

export interface FeedbackReading {
  /** 查回时事件清单的命中条数（可见反馈读数） */
  matchedCount: number
  /** 命中的登记编号样例 */
  firstRegistrationIds: string[]
  summary: string
  latencyMs: number
  /** 读数来源，必须等于所属交互记录 id */
  source: string
}

export interface FeedbackEvidence {
  /** 反馈回执编号，如 FB-0001 */
  id: string
  /** 强关联键：只属于这一笔交互 */
  interactionId: string
  /** 标了来源的来源标注，等于 interactionId */
  source: string
  status: 'valid' | 'missing'
  receivedAtIso: string
  /** status=valid 时的有效读数 */
  reading: FeedbackReading | null
  /** status=missing 时的缺证原因 */
  reason: string | null
}

export interface ReviewHistoryEntry {
  atIso: string
  action: string
  detail?: string
}

export interface ReviewOpinion {
  id: string
  verdict: '通过'
  /** 意见所依据的输入来源（交互记录 id），绝不允许指向别的轮次 */
  sourceInteractionId: string
  sourceLabel: string
  summary: string
  issuedBy: string
  issuedAtIso: string
}

export interface ReviewApplication {
  id: string
  sessionId: string
  status: ApplicationStatus
  /** 值班人显式选定的验收输入；申请刚创建时为 null（尚未指定哪次交互） */
  selectedInteractionId: string | null
  createdAtIso: string
  updatedAtIso: string
  /** 对所选缺证输入补记缺证的交互 id */
  missingRecordedFor: string | null
  opinion: ReviewOpinion | null
  history: ReviewHistoryEntry[]
}

export interface ReviewSession {
  id: string
  createdAtIso: string
  targetLabel: string
  records: InteractionRecord[]
  /** 以 interactionId 为键的反馈回执，两笔来源各自独立保留 */
  feedbacks: Record<string, FeedbackEvidence>
  applicationId: string | null
}

export interface ReviewState {
  version: 1
  interactionSeq: number
  sessionSeq: number
  applicationSeq: number
  feedbackSeq: number
  opinionSeq: number
  activeSessionId: string | null
  sessions: ReviewSession[]
  applications: Record<string, ReviewApplication>
}

export function createInitialReviewState(): ReviewState {
  return {
    version: 1,
    interactionSeq: 0,
    sessionSeq: 0,
    applicationSeq: 0,
    feedbackSeq: 0,
    opinionSeq: 0,
    activeSessionId: null,
    sessions: [],
    applications: {},
  }
}

export function padSeq(seq: number, width = 4): string {
  return String(seq).padStart(width, '0')
}

export function nowIso(): string {
  return new Date().toISOString()
}

/** 把 ISO 或毫秒时间戳格式化成页面上可读的本地时刻 */
export function formatClock(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const date = typeof value === 'number' ? new Date(value) : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function roundLabel(round: number): string {
  const digits = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
  return round >= 1 && round <= 10 ? digits[round - 1] : String(round)
}

export function findSession(state: ReviewState, sessionId: string | null): ReviewSession | null {
  if (!sessionId) return null
  return state.sessions.find((session) => session.id === sessionId) ?? null
}

export function activeSession(state: ReviewState): ReviewSession | null {
  return findSession(state, state.activeSessionId)
}

export function findApplication(state: ReviewState, id: string | null): ReviewApplication | null {
  if (!id) return null
  return state.applications[id] ?? null
}

export function findRecord(
  session: ReviewSession | null,
  interactionId: string | null,
): InteractionRecord | null {
  if (!session || !interactionId) return null
  return session.records.find((record) => record.id === interactionId) ?? null
}

function cloneState(state: ReviewState): ReviewState {
  return JSON.parse(JSON.stringify(state)) as ReviewState
}

/** 开启一轮新的键盘查询取证；旧轮次完整保留在 sessions 中（两笔来源都保留）。 */
export function startSession(
  state: ReviewState,
  targetLabel = '事件处理 · 查询按钮',
  now: Date = new Date(),
): ReviewState {
  const next = cloneState(state)
  next.sessionSeq += 1
  const session: ReviewSession = {
    id: `KQ-${padSeq(next.sessionSeq)}`,
    createdAtIso: now.toISOString(),
    targetLabel,
    records: [],
    feedbacks: {},
    applicationId: null,
  }
  next.sessions.push(session)
  next.activeSessionId = session.id
  return next
}

/** 登记一笔真实键盘操作，立即生成独立交互记录（初始为等待反馈）。 */
export function appendInteraction(
  state: ReviewState,
  sessionId: string,
  dto: KeyCaptureDto,
  now: Date = new Date(),
): { state: ReviewState; record: InteractionRecord } {
  const next = cloneState(state)
  const session = next.sessions.find((item) => item.id === sessionId)
  if (!session) throw new Error(`找不到键盘查询轮次 ${sessionId}`)
  next.interactionSeq += 1
  const round = session.records.length + 1
  const record: InteractionRecord = {
    id: `IR-${padSeq(next.interactionSeq)}`,
    sessionId,
    round,
    key: dto.key,
    code: dto.code,
    trusted: dto.trusted,
    targetLabel: dto.targetLabel,
    occurredAtMs: now.getTime(),
    capturedAtIso: now.toISOString(),
    status: 'pending',
    feedbackId: null,
    missingMarked: false,
  }
  session.records.push(record)
  return { state: next, record }
}

/**
 * 把查回的反馈证据写回它自己的交互记录。
 * 只按 evidence.interactionId 定位；找不到对应记录时原样返回（迟到的旧轮结果
 * 不会污染当前轮，更不会触碰任何选择状态）。
 */
export function applyFeedback(state: ReviewState, evidence: FeedbackEvidence): ReviewState {
  const next = cloneState(state)
  let touched = false
  for (const session of next.sessions) {
    const record = session.records.find((item) => item.id === evidence.interactionId)
    if (!record) continue
    if (evidence.source !== evidence.interactionId) {
      // 来源标注必须与关联键一致，拒绝任何错配的反馈
      throw new Error('反馈来源与交互记录关联键不一致，已拒绝写入')
    }
    session.feedbacks[evidence.interactionId] = evidence
    record.feedbackId = evidence.id
    record.status = evidence.status === 'valid' ? 'evidence' : 'missing'
    touched = true
    break
  }
  if (!touched) return state
  return next
}

/** 值班人申请检查这一轮查询的可见反馈；申请刚建立时不指定任何交互。 */
export function applyForReview(
  state: ReviewState,
  sessionId: string,
  now: Date = new Date(),
): { state: ReviewState; application: ReviewApplication } {
  const session = findSession(state, sessionId)
  if (!session) throw new Error(`找不到查询轮次 ${sessionId}`)
  if (session.applicationId) {
    const existing = findApplication(state, session.applicationId)
    if (existing) return { state, application: existing }
  }
  const next = cloneState(state)
  const targetSession = next.sessions.find((item) => item.id === sessionId)!
  next.applicationSeq += 1
  const application: ReviewApplication = {
    id: `AP-${padSeq(next.applicationSeq)}`,
    sessionId,
    status: '待选择验收交互',
    selectedInteractionId: null,
    createdAtIso: now.toISOString(),
    updatedAtIso: now.toISOString(),
    missingRecordedFor: null,
    opinion: null,
    history: [{ atIso: now.toISOString(), action: '值班人申请检查本轮查询的可见反馈', detail: '尚未指定哪次交互作为验收' }],
  }
  next.applications[application.id] = application
  targetSession.applicationId = application.id
  return { state: next, application }
}

/**
 * 显式选择某一笔输入作为首次输入复核对象。
 * 这是唯一能改变 selectedInteractionId 的入口；任何反馈到达都不会调用它。
 */
export function selectInteraction(
  state: ReviewState,
  applicationId: string,
  interactionId: string,
  now: Date = new Date(),
): ReviewState {
  const next = cloneState(state)
  const application = next.applications[applicationId]
  if (!application) throw new Error(`找不到复核申请 ${applicationId}`)
  const session = next.sessions.find((item) => item.id === application.sessionId)
  const record = session?.records.find((item) => item.id === interactionId)
  if (!session || !record) throw new Error('所选交互不属于本轮查询，不能作为验收输入')
  if (application.opinion) {
    throw new Error('该申请已出具通过意见，验收输入不可再更换')
  }
  application.selectedInteractionId = interactionId
  if (application.status === '待选择验收交互') application.status = '待复核'
  application.updatedAtIso = now.toISOString()
  application.history.push({
    atIso: now.toISOString(),
    action: `选定第${roundLabel(record.round)}笔输入 ${interactionId} 作为首次输入复核对象`,
    detail: '选择已固定，迟到的另一轮结果不会替换该选择',
  })
  return next
}

/** 对所选的无有效反馈输入补记缺证；原申请保持留待复核，不出具通过意见。 */
export function markSelectedMissing(
  state: ReviewState,
  applicationId: string,
  now: Date = new Date(),
): ReviewState {
  const next = cloneState(state)
  const application = next.applications[applicationId]
  if (!application) throw new Error(`找不到复核申请 ${applicationId}`)
  if (!application.selectedInteractionId) throw new Error('尚未指定验收交互，无法记录缺证')
  const session = next.sessions.find((item) => item.id === application.sessionId)
  const record = session?.records.find((item) => item.id === application.selectedInteractionId)
  if (!session || !record) throw new Error('所选交互记录不存在')
  const evidence = session.feedbacks[record.id]
  if (evidence?.status === 'valid') {
    throw new Error('所选输入已有有效反馈证据，应出具通过意见而不是记录缺证')
  }
  record.missingMarked = true
  record.status = 'missing'
  application.missingRecordedFor = record.id
  application.status = '缺证留待复核'
  application.updatedAtIso = now.toISOString()
  application.history.push({
    atIso: now.toISOString(),
    action: `记录第${roundLabel(record.round)}笔 ${record.id} 缺证`,
    detail: '该笔没有可用反馈证据；原复核申请留待复核，未用另一轮反馈填充',
  })
  return next
}

/** 按所选输入自己的有效读数出具标了来源的通过意见。 */
export function issuePassOpinion(
  state: ReviewState,
  applicationId: string,
  issuedBy = '值班人',
  now: Date = new Date(),
): ReviewState {
  const next = cloneState(state)
  const application = next.applications[applicationId]
  if (!application) throw new Error(`找不到复核申请 ${applicationId}`)
  if (!application.selectedInteractionId) throw new Error('尚未指定验收交互，不能出具通过意见')
  const session = next.sessions.find((item) => item.id === application.sessionId)
  const record = session?.records.find((item) => item.id === application.selectedInteractionId)
  if (!session || !record) throw new Error('所选交互记录不存在')
  const evidence = session.feedbacks[record.id]
  if (!evidence || evidence.status !== 'valid' || !evidence.reading) {
    throw new Error(`所选输入 ${record.id} 无有效反馈证据，不能出具通过意见`)
  }
  next.opinionSeq += 1
  const opinion: ReviewOpinion = {
    id: `OP-${padSeq(next.opinionSeq)}`,
    verdict: '通过',
    sourceInteractionId: record.id,
    sourceLabel: record.id,
    summary: `按第${roundLabel(record.round)}笔真实键盘操作 ${record.id} 自身的有效读数复核：${evidence.reading.summary}`,
    issuedBy,
    issuedAtIso: now.toISOString(),
  }
  application.opinion = opinion
  application.status = '已出具通过意见'
  application.updatedAtIso = now.toISOString()
  application.history.push({
    atIso: now.toISOString(),
    action: `出具通过意见 ${opinion.id}`,
    detail: `来源严格标注为 ${record.id}（第${roundLabel(record.round)}笔），未引用另一轮证据`,
  })
  return next
}

export interface ReviewVerdict {
  selectedRecord: InteractionRecord | null
  selectedEvidence: FeedbackEvidence | null
  application: ReviewApplication | null
  hasSelection: boolean
  hasEvidence: boolean
  missing: boolean
  pending: boolean
  opinion: ReviewOpinion | null
}

/** 首次输入复核的唯一判定入口：永远只看所选的那一笔。 */
export function reviewVerdict(state: ReviewState, sessionId: string): ReviewVerdict {
  const session = findSession(state, sessionId)
  const application = findApplication(state, session?.applicationId ?? null)
  const selectedRecord = findRecord(session, application?.selectedInteractionId ?? null)
  const selectedEvidence = selectedRecord ? session?.feedbacks[selectedRecord.id] ?? null : null
  const hasSelection = Boolean(selectedRecord)
  const hasEvidence = selectedEvidence?.status === 'valid' && Boolean(selectedEvidence.reading)
  const missing = Boolean(selectedRecord && (selectedRecord.status === 'missing' || selectedEvidence?.status === 'missing' || selectedRecord.missingMarked))
  const pending = hasSelection && !hasEvidence && !missing
  return {
    selectedRecord,
    selectedEvidence,
    application,
    hasSelection,
    hasEvidence,
    missing,
    pending,
    opinion: application?.opinion ?? null,
  }
}

// ========== 反馈查回的时序规划（模拟本地反馈通道，两轮重叠并发） ==========

export type FeedbackOutcome = 'valid' | 'missing'

export interface FeedbackPlan {
  outcome: FeedbackOutcome
  /** 毫秒；让两笔请求在等待反馈时真正重叠，并让第二笔结果迟到 */
  delayMs: number
  reason?: string
}

/**
 * 同一查询按钮的两轮键盘输入重叠等待反馈时的通道规则（与本轮验收剧本一致）：
 * - 第 1 笔：反馈通道没有回传可用读数 → 缺证；
 * - 第 2 笔：回传属于它自己的有效读数；
 * - 之后的重复操作：正常回传有效读数。
 * 每笔请求独立计时、独立结算，不存在共享的「最新反馈」槽位。
 */
export function planFeedback(record: InteractionRecord): FeedbackPlan {
  if (record.round === 1) {
    return {
      outcome: 'missing',
      delayMs: 160,
      reason: '两轮输入在等待反馈时重叠，第1笔的反馈回执未回传可用读数（无有效反馈证据）',
    }
  }
  if (record.round === 2) {
    return {
      outcome: 'valid',
      delayMs: 460,
    }
  }
  return { outcome: 'valid', delayMs: 90 }
}

export function buildValidFeedback(
  seq: number,
  record: InteractionRecord,
  reading: FeedbackReading,
  receivedAt: Date = new Date(),
): FeedbackEvidence {
  return {
    id: `FB-${padSeq(seq)}`,
    interactionId: record.id,
    source: record.id,
    status: 'valid',
    receivedAtIso: receivedAt.toISOString(),
    reading: { ...reading, source: record.id },
    reason: null,
  }
}

export function buildMissingFeedback(
  seq: number,
  record: InteractionRecord,
  reason: string,
  receivedAt: Date = new Date(),
): FeedbackEvidence {
  return {
    id: `FB-${padSeq(seq)}`,
    interactionId: record.id,
    source: record.id,
    status: 'missing',
    receivedAtIso: receivedAt.toISOString(),
    reading: null,
    reason,
  }
}

// ========== 关联证据导出（补原事件清单导出缺少的交互关联） ==========

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  const guarded = /^[=+@-]/.test(text) ? `'${text}` : text
  return `"${guarded.replace(/"/g, '""')}"`
}

export interface EvidenceExportRow {
  sessionId: string
  round: number
  interactionId: string
  key: string
  target: string
  capturedAt: string
  interactionStatus: InteractionStatus
  feedbackId: string
  feedbackStatus: string
  feedbackSource: string
  readingSummary: string
  missingReason: string
  applicationId: string
  applicationStatus: string
  selectedInteractionId: string
  opinionId: string
  opinionVerdict: string
  opinionSource: string
}

export function buildEvidenceRows(state: ReviewState): EvidenceExportRow[] {
  const rows: EvidenceExportRow[] = []
  for (const session of state.sessions) {
    const application = findApplication(state, session.applicationId)
    for (const record of session.records) {
      const feedback = session.feedbacks[record.id] ?? null
      rows.push({
        sessionId: session.id,
        round: record.round,
        interactionId: record.id,
        key: record.key,
        target: record.targetLabel,
        capturedAt: record.capturedAtIso,
        interactionStatus: record.status,
        feedbackId: feedback?.id ?? record.feedbackId ?? '',
        feedbackStatus: feedback?.status ?? (record.status === 'pending' ? 'pending' : record.status),
        feedbackSource: feedback?.source ?? '',
        readingSummary: feedback?.reading?.summary ?? '',
        missingReason: feedback?.reason ?? '',
        applicationId: application?.id ?? '',
        applicationStatus: application?.status ?? '',
        selectedInteractionId: application?.selectedInteractionId ?? '',
        opinionId: application?.opinion?.id ?? '',
        opinionVerdict: application?.opinion?.verdict ?? '',
        opinionSource: application?.opinion?.sourceInteractionId ?? '',
      })
    }
  }
  return rows
}

export function buildEvidenceCsv(state: ReviewState): string {
  const header: (keyof EvidenceExportRow)[] = [
    'sessionId', 'round', 'interactionId', 'key', 'target', 'capturedAt',
    'interactionStatus', 'feedbackId', 'feedbackStatus', 'feedbackSource',
    'readingSummary', 'missingReason', 'applicationId', 'applicationStatus',
    'selectedInteractionId', 'opinionId', 'opinionVerdict', 'opinionSource',
  ]
  const lines = [header.map((column) => csvCell(column)).join(',')]
  for (const row of buildEvidenceRows(state)) {
    lines.push(header.map((column) => csvCell(row[column])).join(','))
  }
  return `﻿${lines.join('\n')}`
}

export function buildEvidenceJson(state: ReviewState): string {
  return JSON.stringify(
    {
      exportKind: 'event-keyboard-interaction-evidence',
      exportedAt: nowIso(),
      invariant: '每条反馈仅关联其自身 interactionId；不得跨笔填充',
      state,
      rows: buildEvidenceRows(state),
    },
    null,
    2,
  )
}
