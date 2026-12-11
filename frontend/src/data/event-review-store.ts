import {
  createInitialReviewState,
  REVIEW_STORAGE_KEY,
  type ReviewState,
} from '@/domain/event-review'

// 键盘交互复核证据的本地持久化。与业务清单的 load-timeline:entries 分开存放，
// 刷新或重开浏览器后两轮来源、申请与意见都还在。
const STORAGE_KEY = REVIEW_STORAGE_KEY

type Listener = (state: ReviewState) => void

let cache: ReviewState | null = null
const listeners = new Set<Listener>()

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStorage(): ReviewState {
  const fallback = createInitialReviewState()
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as ReviewState
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.sessions)) {
      return fallback
    }
    // 补齐可能缺失的字段，保证旧快照也能跑新规则
    return { ...createInitialReviewState(), ...parsed, applications: parsed.applications ?? {} }
  } catch {
    return fallback
  }
}

export function getReviewState(): ReviewState {
  if (cache === null) {
    cache = readStorage()
  }
  return cache
}

/** 提交一个新的不可变状态：落盘并通知所有订阅者。 */
export function commitReviewState(next: ReviewState): ReviewState {
  cache = next
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // 存储不可用时内存态仍可完成本轮复核
    }
  }
  for (const listener of listeners) {
    try {
      listener(next)
    } catch {
      /* 订阅者异常不影响落盘 */
    }
  }
  return next
}

export function subscribeReview(listener: Listener): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      cache = null
      listener(getReviewState())
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
  }
  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage)
    }
  }
}

export function resetReviewStorage(): ReviewState {
  const initial = createInitialReviewState()
  cache = initial
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(STORAGE_KEY)
  }
  for (const listener of listeners) {
    listener(initial)
  }
  return initial
}

export function reviewStorageKey(): string {
  return STORAGE_KEY
}

/** 仅供调试/自动化核对：取出深拷贝，避免外部直接改缓存。 */
export function snapshotReviewState(): ReviewState {
  return clone(getReviewState())
}
