// 生产页面 desk.html 的轻量真实键盘采集器。
//
// 性能约定（连续 100 次相同键盘操作的验收要求）：
// - 每次 keydown 只做一次自增、一个小对象和一次定长数组追加，O(1)；
// - 不在按键路径上做 JSON 序列化、localStorage 写入、DOM 查询/布局读取；
// - 记录保存在内存定长环形缓冲里，不触发 Vue/React 之类的响应式更新；
// - 不调用 preventDefault / stopPropagation，不影响页面原有按钮行为。
(function installKeyboardCollector() {
  if (typeof window === 'undefined') return
  if (window.__keyboardCollector && window.__keyboardCollector.__installed) return

  var MAX_RECORDS = 1000
  var records = []
  var seq = 0

  function describeTarget(target) {
    if (!target || target.nodeType !== 1) return 'document'
    var tag = target.tagName ? target.tagName.toLowerCase() : 'element'
    var id = target.id ? '#' + target.id : ''
    var testid = ''
    try {
      testid = target.getAttribute && target.getAttribute('data-testid')
    } catch (err) {
      testid = ''
    }
    return tag + id + (testid ? '[data-testid="' + testid + '"]' : '')
  }

  function onKeyDown(event) {
    seq += 1
    // 只保留取证所需的最小字段；performance.now() 读数本身开销极小。
    records.push({
      seq: seq,
      t: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) * 1000) / 1000,
      key: event.key,
      code: event.code,
      trusted: Object.prototype.hasOwnProperty.call(event, 'isTrusted') ? event.isTrusted : true,
      target: describeTarget(event.target),
    })
    if (records.length > MAX_RECORDS) {
      records.splice(0, records.length - MAX_RECORDS)
    }
    collector.count = seq
  }

  window.addEventListener('keydown', onKeyDown, true)

  var collector = {
    __installed: true,
    version: '1.0.0',
    count: 0,
    records: records,
    reset: function reset() {
      records.length = 0
      seq = 0
      collector.count = 0
    },
    keys: function keys() {
      return records.map(function (record) {
        return record.key
      })
    },
    summary: function summary() {
      var byKey = {}
      for (var i = 0; i < records.length; i += 1) {
        var key = records[i].key
        byKey[key] = (byKey[key] || 0) + 1
      }
      return { count: collector.count, byKey: byKey, firstTarget: records[0] ? records[0].target : null }
    },
  }

  window.__keyboardCollector = collector
  try {
    document.documentElement.setAttribute('data-keyboard-collector', 'ready')
  } catch (err) {
    /* 文档元素尚未就绪时忽略 */
  }
})()
