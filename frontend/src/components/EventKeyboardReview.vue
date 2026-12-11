<template>
  <section
    class="kb-review"
    data-testid="event-keyboard-review"
    id="event-keyboard-review"
    aria-labelledby="kb-review-title"
  >
    <header class="kb-review-head">
      <div class="kb-review-heading">
        <h3 id="kb-review-title">键盘查回反馈 · 首次输入复核</h3>
        <p class="kb-review-desc">
          对下方筛选栏里的同一个「查询」按钮做两次<strong>真实键盘操作</strong>（聚焦后按 Enter，或在检索框内按 Enter）。
          浏览器取得的两轮交互记录按各自编号保留证据，反馈只关联回自己的那一笔，再交给「首次输入复核」按所选输入判定。
        </p>
      </div>
      <div class="kb-review-toolbar">
        <button
          id="keyboard-feedback-entry"
          data-testid="keyboard-feedback-entry"
          class="btn primary"
          type="button"
          @click="startRound"
        >
          按一次真实键盘操作查回反馈
        </button>
        <button class="btn" data-testid="focus-query" type="button" @click="focusQueryButton">
          聚焦查询按钮
        </button>
        <button class="btn" data-testid="export-review-evidence" type="button" @click="exportEvidence">
          导出交互关联证据
        </button>
        <button class="btn ghost" data-testid="reset-review" type="button" @click="resetAll">
          清空复核证据
        </button>
      </div>
    </header>

    <div class="kb-arm-bar" data-testid="capture-status" :data-armed="activeSession !== null">
      <span class="kb-dot" :class="captureReady ? 'on' : 'off'" aria-hidden="true"></span>
      <span>
        真实键盘采集{{ captureReady ? '已就绪' : '未就绪' }} · 当前查询轮次：
        <code data-testid="active-session-id">{{ activeSession?.id ?? '尚未开启' }}</code>
        · 已采集 <strong data-testid="captured-count">{{ activeSession?.records.length ?? 0 }}</strong> 笔
      </span>
      <span class="kb-arm-hint">提示：点击上方入口会开启新一轮并把焦点放到「查询」按钮；随后的两次按键在等待反馈时重叠，两轮结果各自结算。</span>
    </div>

    <div class="kb-apply-row">
      <button
        data-testid="apply-review"
        id="apply-review"
        class="btn"
        type="button"
        :disabled="!activeSession || activeSession.records.length === 0 || Boolean(application)"
        @click="applyForReview"
      >
        申请检查这一轮查询的可见反馈
      </button>
      <span
        v-if="application"
        class="kb-app-status"
        data-testid="review-application-status"
        :data-status="application.status"
      >
        复核申请 {{ application.id }}：{{ application.status }}
        <template v-if="application.selectedInteractionId">（验收输入 {{ application.selectedInteractionId }}）</template>
        <template v-else>（尚未指定哪次交互作为验收）</template>
      </span>
      <span v-else class="kb-app-hint">值班人可先申请检查本轮可见反馈，再指定用于验收的那一次交互。</span>
    </div>

    <p v-if="message" class="kb-message" :data-kind="message.kind" data-testid="review-message" role="status">
      {{ message.text }}
    </p>

    <div class="kb-rounds" data-testid="interaction-rounds">
      <article
        v-for="record in activeSession?.records ?? []"
        :key="record.id"
        class="kb-record"
        :class="{ selected: application?.selectedInteractionId === record.id }"
        data-testid="interaction-record"
        :data-round="record.round"
        :data-interaction-id="record.id"
        :data-status="record.status"
        :data-selected="application?.selectedInteractionId === record.id ? 'true' : 'false'"
        @click="onCardClick($event, record)"
      >
        <div class="kb-record-head">
          <span class="kb-round-tag" :data-testid="`round-tag-${record.round}`">第{{ roundLabel(record.round) }}笔</span>
          <strong class="kb-rec-id" data-testid="interaction-id">{{ record.id }}</strong>
          <span class="kb-key">按键 <code>{{ displayKey(record.key) }}</code></span>
          <span class="kb-target" :title="record.targetLabel">目标：{{ record.targetLabel }}</span>
          <span class="kb-time">{{ formatClock(record.capturedAtIso) }}</span>
          <span v-if="record.trusted" class="kb-trusted">浏览器真实输入</span>
        </div>

        <div
          class="kb-feedback"
          :data-testid="`feedback-box-${record.round}`"
          :data-feedback-status="record.status"
        >
          <template v-if="record.status === 'pending'">
            <span class="kb-badge pending" :data-testid="`feedback-pending-${record.round}`">等待该笔反馈回传…</span>
          </template>
          <template v-else-if="record.status === 'missing'">
            <span class="kb-badge missing" :data-testid="`missing-evidence-${record.round}`">
              缺证：第{{ roundLabel(record.round) }}笔没有可用反馈证据
            </span>
            <p class="kb-reason">{{ activeSession?.feedbacks[record.id]?.reason ?? '反馈通道未回传有效读数' }}</p>
          </template>
          <template v-else>
            <span class="kb-badge evidence" :data-testid="`feedback-evidence-${record.round}`">有反馈证据（本笔有效读数）</span>
            <p class="kb-reading">{{ activeSession?.feedbacks[record.id]?.reading?.summary }}</p>
            <p class="kb-source-line">
              反馈回执 <code>{{ activeSession?.feedbacks[record.id]?.id ?? record.feedbackId }}</code>
              ｜ 来源标注：<code
                :data-testid="`feedback-source-${record.round}`"
                :data-source="record.id"
              >{{ record.id }}</code>
              （与本笔交互编号一一关联，不与另一轮混用）
            </p>
          </template>
        </div>

        <label class="kb-select-label" :for="`select-${record.id}`">
          <input
            :id="`select-${record.id}`"
            type="radio"
            name="kb-review-input"
            class="kb-radio"
            :checked="application?.selectedInteractionId === record.id"
            :data-testid="`select-interaction-${record.round}`"
            :data-interaction-id="record.id"
            @change="chooseInput(record.id)"
          />
          <span>选第{{ roundLabel(record.round) }}笔（{{ record.id }}）作为首次输入复核的验收输入</span>
        </label>
      </article>

      <div v-if="!activeSession || activeSession.records.length === 0" class="kb-empty" data-testid="rounds-empty">
        本轮还没有交互记录。点击「按一次真实键盘操作查回反馈」开启入口，然后在查询按钮上按两次真实键盘。
      </div>
    </div>

    <section
      class="kb-review-box"
      data-testid="first-input-review"
      :data-selected-id="verdict.selectedRecord?.id ?? ''"
      aria-live="polite"
    >
      <h4>首次输入复核</h4>
      <p class="kb-review-rule">
        按值班人<strong>所选的那一笔输入</strong>判断是否有反馈证据；选择一旦固定，迟到的另一轮结果只更新它自己，不会替换原先选中的按键。
      </p>

      <div v-if="!verdict.hasSelection" class="kb-review-empty" data-testid="review-no-selection">
        尚未指定验收交互：请在上方两轮证据中单选一笔。值班人的申请可以先建立，选择后再判定。
      </div>

      <template v-else>
        <p class="kb-review-target" data-testid="review-target">
          复核对象：第{{ roundLabel(verdict.selectedRecord?.round ?? 0) }}笔
          <code>{{ verdict.selectedRecord?.id }}</code>
          （按键 {{ displayKey(verdict.selectedRecord?.key ?? '') }} ｜ {{ formatClock(verdict.selectedRecord?.capturedAtIso) }}）
        </p>

        <div v-if="verdict.hasEvidence" class="kb-verdict" data-testid="review-verdict-evidence">
          <span class="pass-tag" data-testid="review-has-evidence">所选输入有有效反馈证据</span>
          <p class="kb-reading">{{ verdict.selectedEvidence?.reading?.summary }}</p>
          <p class="kb-source-line">
            读数来源：<code data-testid="review-source" :data-source="verdict.selectedRecord?.id ?? ''">
              {{ verdict.selectedRecord?.id }}
            </code>
          </p>
          <button
            v-if="!verdict.opinion"
            data-testid="issue-pass-opinion"
            class="btn primary"
            type="button"
            @click="issuePass"
          >
            采用本笔自己的有效读数，出具标了来源的通过意见
          </button>
        </div>

        <div v-else-if="verdict.missing" class="kb-verdict" data-testid="review-verdict-missing">
          <span class="fail-tag" data-testid="review-missing-evidence">缺证：所选输入无有效反馈证据</span>
          <p class="kb-reason">
            这一笔仍可见缺证状态；始终不能拿另一笔（第二笔）的反馈填到本笔的回执。
          </p>
          <button
            v-if="application && application.status !== '缺证留待复核' && !verdict.opinion"
            data-testid="record-missing-evidence"
            class="btn"
            type="button"
            @click="recordMissing"
          >
            记录首笔缺证，让原申请留待复核
          </button>
          <p v-else class="kb-pending-note" data-testid="review-pending-continue">
            已记录该笔缺证，原复核申请 {{ application?.id }} 留待复核，等待后续处理。
          </p>
        </div>

        <div v-else class="kb-verdict" data-testid="review-verdict-pending">
          <span class="warn-tag" data-testid="review-pending">该笔反馈仍在等待回传…</span>
          <p class="kb-reason">反馈按交互编号各自回传，稍候将按本笔自己的证据判定。</p>
        </div>

        <article
          v-if="verdict.opinion"
          class="kb-opinion"
          data-testid="pass-opinion"
          :data-source="verdict.opinion.sourceInteractionId"
        >
          <header>
            <span class="pass-tag">通过意见 · {{ verdict.opinion.verdict }}</span>
            <strong>{{ verdict.opinion.id }}</strong>
          </header>
          <p>{{ verdict.opinion.summary }}</p>
          <p class="kb-source-line">
            意见来源（标源）：<code data-testid="opinion-source" :data-source="verdict.opinion.sourceInteractionId">
              {{ verdict.opinion.sourceInteractionId }}
            </code>
            ｜ 出具人：{{ verdict.opinion.issuedBy }} ｜ 出具时刻：{{ formatClock(verdict.opinion.issuedAtIso) }}
          </p>
        </article>
      </template>
    </section>

    <details class="kb-history" data-testid="review-history">
      <summary>历轮查询与复核记录（两笔来源全部保留，可对照）</summary>
      <div v-for="session in reviewState.sessions" :key="session.id" class="kb-history-session" :data-session-id="session.id">
        <h5>轮次 {{ session.id }} ｜ {{ session.targetLabel }} ｜ {{ formatClock(session.createdAtIso) }}</h5>
        <ul>
          <li v-for="record in session.records" :key="record.id" :data-history-interaction="record.id">
            第{{ roundLabel(record.round) }}笔 <code>{{ record.id }}</code> · 按键 {{ displayKey(record.key) }} ·
            状态 <strong :data-history-status="record.status">{{ statusText(record.status) }}</strong> ·
            反馈来源
            <code>{{ session.feedbacks[record.id]?.source ?? '无（缺证）' }}</code>
            <template v-if="applicationOf(session)?.id">
              ｜ 申请 {{ applicationOf(session)?.id }}（{{ applicationOf(session)?.status }}）
              <template v-if="applicationOf(session)?.selectedInteractionId">
                ｜ 选定 {{ applicationOf(session)?.selectedInteractionId }}
              </template>
              <template v-if="applicationOf(session)?.opinion">
                ｜ 通过意见 {{ applicationOf(session)?.opinion?.id }} 来源
                <code>{{ applicationOf(session)?.opinion?.sourceInteractionId }}</code>
              </template>
            </template>
          </li>
        </ul>
      </div>
      <p v-if="reviewState.sessions.length === 0" class="kb-empty">暂无历史轮次。</p>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { listEntries, moduleMeta } from '@/api/local-service'
import {
  chooseReviewInput,
  captureQueryKeyboard,
  downloadReviewEvidenceCsv,
  getReviewState,
  issueSelectedPass,
  markSelectedMissing,
  resetEventReview,
  setFeedbackReadingReader,
  startKeyboardRound,
  submitReviewApplication,
  subscribeReview,
} from '@/api/event-review'
import {
  formatClock,
  reviewVerdict,
  roundLabel,
  type InteractionRecord,
  type ReviewApplication,
  type ReviewSession,
  type ReviewState,
} from '@/domain/event-review'

const props = defineProps<{ moduleKey?: string }>()
const moduleKey = computed(() => props.moduleKey ?? 'event')
const moduleName = computed(() => {
  try {
    return moduleMeta(moduleKey.value).name
  } catch {
    return '事件处理'
  }
})

const reviewState = ref<ReviewState>(getReviewState())
const message = ref<{ kind: 'error' | 'ok'; text: string } | null>(null)
let unsubscribe: (() => void) | null = null
let messageTimer: ReturnType<typeof setTimeout> | null = null

const captureReady = ref(false)

const activeSession = computed<ReviewSession | null>(() => {
  const id = reviewState.value.activeSessionId
  return reviewState.value.sessions.find((session) => session.id === id) ?? null
})

const application = computed<ReviewApplication | null>(() => {
  const id = activeSession.value?.applicationId ?? null
  return id ? reviewState.value.applications[id] ?? null : null
})

const verdict = computed(() => {
  const sessionId = reviewState.value.activeSessionId
  if (!sessionId) {
    return reviewVerdict(reviewState.value, '')
  }
  return reviewVerdict(reviewState.value, sessionId)
})

function showMessage(kind: 'error' | 'ok', text: string): void {
  message.value = { kind, text }
  if (messageTimer) clearTimeout(messageTimer)
  messageTimer = setTimeout(() => {
    message.value = null
  }, 6000)
}

function displayKey(key: string): string {
  if (key === ' ') return 'Space'
  if (key === 'Spacebar') return 'Space'
  return key
}

function statusText(status: string): string {
  if (status === 'evidence') return '有反馈证据'
  if (status === 'missing') return '缺证'
  return '等待反馈'
}

function applicationOf(session: ReviewSession): ReviewApplication | null {
  return session.applicationId ? reviewState.value.applications[session.applicationId] ?? null : null
}

function focusQueryButton(): void {
  const button = document.querySelector<HTMLButtonElement>('[data-testid="query"]')
  if (button) {
    button.focus()
    captureReady.value = true
  }
}

function startRound(): void {
  try {
    startKeyboardRound(`${moduleName.value} · 查询按钮（真实键盘两轮）`)
    showMessage('ok', '已开启本轮键盘取证：请在「查询」按钮上按两次真实键盘（如 Enter），两轮反馈将重叠等待、各自关联。')
    // 入口点击后同步把焦点交给查询按钮，保证随后的真实按键落在同一个查询按钮上。
    focusQueryButton()
  } catch (error) {
    showMessage('error', error instanceof Error ? error.message : '开启键盘查回失败')
  }
}

// 点击卡片主体也可以选定该笔；点到单选/标签/按钮时交给对应控件自身处理，避免重复触发。
function onCardClick(event: MouseEvent, record: InteractionRecord): void {
  const target = event.target as Element | null
  if (target?.closest?.('label.kb-select-label, input, button, a, textarea, select')) return
  chooseInput(record.id)
}

function applyForReview(): void {
  try {
    const app = submitReviewApplication()
    showMessage('ok', `复核申请 ${app.id} 已建立，请指定本次验收采用哪一次交互（可先选第一笔）。`)
  } catch (error) {
    showMessage('error', error instanceof Error ? error.message : '申请检查失败')
  }
}

function chooseInput(interactionId: string): void {
  const app = application.value
  if (!app) {
    showMessage('error', '请先申请检查本轮可见反馈，再选择验收输入。')
    return
  }
  try {
    chooseReviewInput(app.id, interactionId)
    const record = activeSession.value?.records.find((item) => item.id === interactionId)
    showMessage('ok', `已固定选择第${record ? roundLabel(record.round) : ''}笔 ${interactionId} 作为复核对象；迟到的另一轮结果不会替换它。`)
  } catch (error) {
    showMessage('error', error instanceof Error ? error.message : '选择验收输入失败')
  }
}

function recordMissing(): void {
  const app = application.value
  if (!app) return
  try {
    markSelectedMissing(app.id)
    showMessage('ok', `已记录所选输入缺证，申请 ${app.id} 保持留待复核，未借用另一笔反馈。`)
  } catch (error) {
    showMessage('error', error instanceof Error ? error.message : '记录缺证失败')
  }
}

function issuePass(): void {
  const app = application.value
  if (!app) return
  try {
    issueSelectedPass(app.id)
    showMessage('ok', '已按所选输入自己的有效读数出具通过意见，意见带来源标注。')
  } catch (error) {
    showMessage('error', error instanceof Error ? error.message : '出具通过意见失败')
  }
}

function exportEvidence(): void {
  try {
    const result = downloadReviewEvidenceCsv()
    showMessage('ok', `已导出交互关联证据 ${result.filename}，两笔来源与各自回执均在文件中。`)
  } catch (error) {
    showMessage('error', error instanceof Error ? error.message : '导出交互关联证据失败')
  }
}

function resetAll(): void {
  resetEventReview()
  message.value = null
  showMessage('ok', '已清空键盘复核证据，可重新对查询按钮做两次真实键盘操作。')
}

function describeTarget(target: EventTarget | null, queryButton: Element | null): string {
  const el = target as Element | null
  if (!el || el.nodeType !== 1) return '查询按钮'
  if (queryButton && (el === queryButton || queryButton.contains(el))) return '查询按钮'
  const testid = el.getAttribute('data-testid')
  const id = el.id ? `#${el.id}` : ''
  const tag = el.tagName ? el.tagName.toLowerCase() : 'element'
  const fieldLabel = el.closest('label')?.querySelector('span')?.textContent?.trim() ?? ''
  return `${tag}${id}${testid ? `[data-testid="${testid}"]` : ''}${fieldLabel ? `（${fieldLabel}）` : ''}`
}

// 真实键盘采集：只认落在事件页「查询」按钮上的激活键，或筛选框内的 Enter 提交。
function handleDocumentKeyDown(event: KeyboardEvent): void {
  const queryButton = document.querySelector<HTMLButtonElement>('[data-testid="query"]')
  const target = event.target as Element | null
  const onQueryButton = Boolean(queryButton && (target === queryButton || (queryButton as HTMLElement).contains(target)))
  const inFilterForm = Boolean(target?.closest?.('form.filter-bar'))
  const isActivationKey = event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar'
  if (!isActivationKey) return
  if (!onQueryButton && !(inFilterForm && event.key === 'Enter')) return
  captureReady.value = true
  try {
    captureQueryKeyboard({
      key: event.key === 'Spacebar' ? ' ' : event.key,
      code: event.code,
      trusted: event.isTrusted,
      targetLabel: describeTarget(event.target, queryButton),
    })
  } catch (error) {
    showMessage('error', error instanceof Error ? error.message : '键盘交互采集失败')
  }
}

// 反馈读数读取器跟随当前筛选条件（与查询表单同一套 includes 规则）。
function registerFilteredReader(): void {
  setFeedbackReadingReader(() => {
    const filters: Record<string, string> = {}
    document.querySelectorAll<HTMLInputElement>('form.filter-bar input[data-testid^="filter-"]').forEach((input) => {
      const field = (input.dataset.testid ?? '').replace(/^filter-/, '')
      if (field && input.value.trim()) filters[field] = input.value.trim()
    })
    const payload = listEntries(moduleKey.value, filters)
    const ids = payload.items.slice(0, 3).map((row) => String(row['登记编号'] ?? ''))
    return {
      matchedCount: payload.total,
      firstRegistrationIds: ids,
      summary: `按「${moduleName.value}」当前查询条件查回可见 ${payload.total} 条记录${ids.length ? `，样例登记编号 ${ids.join('、')}` : ''}`,
      latencyMs: 0,
      source: '',
    }
  })
}

onMounted(() => {
  unsubscribe = subscribeReview((state) => {
    reviewState.value = state
  })
  document.addEventListener('keydown', handleDocumentKeyDown, true)
  captureReady.value = Boolean(document.querySelector('[data-testid="query"]'))
  registerFilteredReader()
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleDocumentKeyDown, true)
  unsubscribe?.()
  if (messageTimer) clearTimeout(messageTimer)
})
</script>

<style scoped>
.kb-review {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px;
  margin: 16px 0;
}
.kb-review-head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: flex-start;
  flex-wrap: wrap;
}
.kb-review-heading h3 {
  margin: 0 0 6px;
  font-size: 18px;
  color: #163e32;
}
.kb-review-desc {
  margin: 0;
  max-width: 760px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--muted);
}
.kb-review-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.kb-arm-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
  padding: 10px 12px;
  background: #f5f7f4;
  border: 1px dashed #9eafa4;
  border-radius: 8px;
  font-size: 13px;
  color: #344e40;
}
.kb-arm-hint {
  flex-basis: 100%;
  color: var(--muted);
  font-size: 12px;
}
.kb-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  display: inline-block;
}
.kb-dot.on {
  background: #22c55e;
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.18);
}
.kb-dot.off {
  background: #b0b8b4;
}
.kb-apply-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin: 14px 0 6px;
}
.kb-app-status {
  font-size: 13px;
  font-weight: 600;
  color: #163e32;
  background: #e6ede7;
  border-radius: 999px;
  padding: 6px 12px;
}
.kb-app-status[data-status='缺证留待复核'] {
  background: #feebc8;
  color: #9a4b00;
}
.kb-app-status[data-status='已出具通过意见'] {
  background: #c6f6d5;
  color: #1b5e21;
}
.kb-app-hint {
  font-size: 12px;
  color: var(--muted);
}
.kb-message {
  margin: 8px 0;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 13px;
}
.kb-message[data-kind='error'] {
  background: #fed7d7;
  color: #9b2c2c;
}
.kb-message[data-kind='ok'] {
  background: #e6f6ec;
  color: #1b5e21;
}
.kb-rounds {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 12px;
  margin-top: 12px;
}
.kb-record {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px;
  background: #fbfdfb;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.kb-record.selected {
  border-color: #ab6e29;
  box-shadow: 0 0 0 2px rgba(171, 110, 41, 0.22);
  background: #fffdf8;
}
.kb-record[data-status='missing'] {
  border-left: 4px solid #c0392b;
}
.kb-record[data-status='evidence'] {
  border-left: 4px solid #1f9d55;
}
.kb-record[data-status='pending'] {
  border-left: 4px solid #d6a23a;
}
.kb-record-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: #344e40;
}
.kb-round-tag {
  background: #173c32;
  color: #fff;
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
}
.kb-rec-id {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 13px;
}
.kb-target {
  color: var(--muted);
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kb-trusted {
  margin-left: auto;
  color: #1b5e21;
  background: #c6f6d5;
  border-radius: 999px;
  padding: 1px 8px;
  font-size: 11px;
}
.kb-feedback {
  border-radius: 8px;
  padding: 10px;
  background: #fff;
  border: 1px solid #e2e8e4;
  font-size: 13px;
}
.kb-badge {
  display: inline-block;
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 12px;
  font-weight: 700;
}
.kb-badge.pending {
  background: #fef3c7;
  color: #92600a;
}
.kb-badge.missing {
  background: #fed7d7;
  color: #9b2c2c;
}
.kb-badge.evidence {
  background: #c6f6d5;
  color: #1b5e21;
}
.kb-reading {
  margin: 8px 0 4px;
  line-height: 1.6;
}
.kb-reason {
  margin: 8px 0 0;
  color: #9b2c2c;
  line-height: 1.6;
}
.kb-source-line {
  margin: 6px 0 0;
  font-size: 12.5px;
  color: #344e40;
  line-height: 1.7;
}
.kb-source-line code,
.kb-review-target code,
.kb-history code,
.kb-arm-bar code {
  font-family: 'IBM Plex Mono', ui-monospace, monospace;
  background: #eef2f7;
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 12px;
}
.kb-select-label {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 13px;
  cursor: pointer;
  color: #192e27;
}
.kb-radio {
  margin-top: 2px;
  width: 16px;
  height: 16px;
  accent-color: #ab6e29;
  flex: none;
}
.kb-empty {
  grid-column: 1 / -1;
  text-align: center;
  color: var(--muted);
  font-size: 13px;
  padding: 18px;
  border: 1px dashed var(--border);
  border-radius: 8px;
  background: #fafcf9;
}
.kb-review-box {
  margin-top: 16px;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 16px;
  background: #f8faf7;
}
.kb-review-box h4 {
  margin: 0 0 6px;
  font-size: 16px;
  color: #163e32;
}
.kb-review-rule {
  margin: 0 0 10px;
  font-size: 12.5px;
  color: var(--muted);
  line-height: 1.7;
}
.kb-review-empty {
  font-size: 13px;
  color: var(--muted);
  padding: 8px 0;
}
.kb-review-target {
  font-size: 13.5px;
  margin: 0 0 10px;
}
.kb-verdict {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}
.kb-pending-note {
  margin: 4px 0 0;
  font-size: 13px;
  color: #9a4b00;
}
.kb-opinion {
  margin-top: 12px;
  border: 1px solid #9bd3ac;
  background: #f0fbf3;
  border-radius: 10px;
  padding: 12px 14px;
}
.kb-opinion header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 6px;
}
.kb-opinion p {
  margin: 4px 0;
  font-size: 13px;
  line-height: 1.7;
}
.kb-history {
  margin-top: 14px;
  border-top: 1px solid var(--border);
  padding-top: 10px;
  font-size: 13px;
}
.kb-history summary {
  cursor: pointer;
  font-weight: 600;
  color: #344e40;
}
.kb-history-session {
  margin-top: 10px;
  padding: 10px 12px;
  background: #f5f7f4;
  border-radius: 8px;
}
.kb-history-session h5 {
  margin: 0 0 6px;
  font-size: 13px;
  color: #163e32;
}
.kb-history-session ul {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  line-height: 1.7;
}
@media (max-width: 720px) {
  .kb-review-head {
    flex-direction: column;
  }
  .kb-review-toolbar .btn {
    flex: 1 1 auto;
  }
}
</style>
