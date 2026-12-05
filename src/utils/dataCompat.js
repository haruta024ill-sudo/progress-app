/**
 * 旧バージョンの保存データ・バックアップJSONとの互換性維持、
 * およびテンプレート原文の復元・マージを行うユーティリティ
 */

const VALID_THEMES = new Set(['mint', 'sky', 'lavender', 'pink', 'orange'])

function tryParseJson(value) {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

/**
 * タスク配列・オブジェクトを現行の Record<number, Array<{ id, name, done }>> 形式に正規化します
 */
export function normalizeTasks(rawTasks) {
  const parsed = tryParseJson(rawTasks)
  if (!parsed || typeof parsed !== 'object') return {}

  const result = {}
  const entries = Array.isArray(parsed)
    ? parsed.map((val, idx) => [String(idx), val])
    : Object.entries(parsed)

  entries.forEach(([key, list]) => {
    const numKey = Number(key)
    if (Number.isNaN(numKey) || numKey < 0) return

    if (!Array.isArray(list)) {
      result[numKey] = []
      return
    }

    result[numKey] = list
      .map((item, idx) => {
        if (typeof item === 'string') {
          const trimmed = item.trim()
          if (!trimmed) return null
          return {
            id: `task-compat-${numKey}-${idx}`,
            name: trimmed,
            done: false,
          }
        }
        if (item && typeof item === 'object') {
          const name = String(item.name ?? item.title ?? item.text ?? '').trim()
          if (!name) return null
          return {
            id: item.id || `task-compat-${numKey}-${idx}`,
            name,
            done: Boolean(item.done ?? item.completed),
          }
        }
        return null
      })
      .filter(Boolean)
  })

  return result
}

/**
 * 振り返りデータを現行の Record<number, string> 形式に正規化します
 */
export function normalizeReflections(rawReflections) {
  const parsed = tryParseJson(rawReflections)
  if (!parsed || typeof parsed !== 'object') return {}

  const result = {}
  const entries = Array.isArray(parsed)
    ? parsed.map((val, idx) => [String(idx), val])
    : Object.entries(parsed)

  entries.forEach(([key, val]) => {
    const numKey = Number(key)
    if (Number.isNaN(numKey) || numKey < 0) return
    result[numKey] = val == null ? '' : String(val)
  })

  return result
}

/**
 * 目標オブジェクトを現行形式に正規化します（旧バージョンデータも受け入れ可能）
 */
export function normalizeGoal(rawGoal) {
  const parsed = tryParseJson(rawGoal)
  if (!parsed || typeof parsed !== 'object') return null

  const hasTemplateStructure =
    parsed.type === 'template' ||
    Array.isArray(parsed.stages) ||
    Boolean(parsed.skillGoal || parsed.outputGoal || parsed.serverGoal)

  const type = hasTemplateStructure ? 'template' : 'manual'

  const rawStages = Array.isArray(parsed.stages) ? parsed.stages : []
  const countFromInput = Number(parsed.deliverableCount)
  const deliverableCount =
    Number.isFinite(countFromInput) && countFromInput >= 1 && countFromInput <= 20
      ? countFromInput
      : type === 'template'
        ? Math.max(rawStages.length, 3)
        : Math.max(Array.isArray(parsed.deliverableNames) ? parsed.deliverableNames.length : 3, 1)

  const rawNames = Array.isArray(parsed.deliverableNames) ? parsed.deliverableNames : []
  const deliverableNames = Array.from({ length: deliverableCount }, (_, i) => {
    const existing = rawNames[i]
    if (typeof existing === 'string' && existing.trim() !== '') {
      return existing
    }
    return type === 'template' ? `【${i + 1}ヶ月目】` : ''
  })

  const normalizedGoal = {
    title: String(parsed.title || parsed.outputGoal || parsed.skillGoal || '無題の目標'),
    type,
    deliverableCount,
    deliverableNames,
    deadline: String(parsed.deadline || ''),
    description: String(parsed.description || parsed.outputGoal || ''),
  }

  if (typeof parsed.rawTemplateText === 'string' && parsed.rawTemplateText.trim() !== '') {
    normalizedGoal.rawTemplateText = parsed.rawTemplateText
  }

  if (type === 'template') {
    normalizedGoal.skillGoal = String(parsed.skillGoal || '')
    normalizedGoal.outputGoal = String(parsed.outputGoal || parsed.title || '')
    normalizedGoal.serverGoal = String(parsed.serverGoal || '')
    normalizedGoal.stages = Array.from({ length: deliverableCount }, (_, idx) => {
      const s = rawStages[idx] || {}
      return {
        monthIndex: typeof s.monthIndex === 'number' ? s.monthIndex : idx,
        periodText: String(s.periodText ?? s.deadlineText ?? ''),
        targetState: String(s.targetState ?? ''),
        targetNumber: String(s.targetNumber ?? ''),
        todoText: String(s.todoText ?? ''),
      }
    })
  }

  return normalizedGoal
}

/**
 * 既存の目標・タスク・振り返りからテンプレート文章を復元（再構成）します。
 * rawTemplateText が保存されている場合は、登録時の元文章をそのまま返します。
 */
export function reconstructTemplateText(goal, tasks = {}, reflections = {}) {
  if (!goal) return ''
  if (typeof goal.rawTemplateText === 'string' && goal.rawTemplateText.trim() !== '') {
    return goal.rawTemplateText
  }

  const skillLine = goal.skillGoal || goal.description || ''
  const outputLine = goal.outputGoal || goal.title || ''
  const serverLine = goal.serverGoal || '月1回のVC参加と作品投稿'
  const stageCount = Math.max(goal.deliverableCount || 3, 3)

  const stagesText = Array.from({ length: stageCount }, (_, idx) => {
    const stage = goal.stages?.[idx] || {}
    const rawPeriod = (stage.periodText || '').trim()
    const periodSuffix = rawPeriod
      ? rawPeriod.startsWith('〜')
        ? rawPeriod
        : `〜 ${rawPeriod}`
      : '〜 　月　日'

    const stageTasks = Array.isArray(tasks[idx]) ? tasks[idx] : []
    const todoLines =
      stageTasks.length > 0
        ? stageTasks.map((t) => `・${t.name}`).join('\n')
        : stage.todoText
          ? stage.todoText
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line) => (line.startsWith('・') ? line : `・${line}`))
              .join('\n')
          : ''

    const reflectionText = (reflections[idx] || '').trim()

    return [
      `【${idx + 1}ヶ月目】${periodSuffix}`,
      `・この時点でなりたい状態：${stage.targetState || ''}`,
      `・数字の目安：${stage.targetNumber || ''}`,
      todoLines ? `・やること：\n${todoLines}` : '・やること：',
      `・振り返り（月1回のVCで記入）：${reflectionText}`,
    ].join('\n')
  }).join('\n\n')

  return `① 伸ばしたいスキル・分野or達成したいこと：
${skillLine}

② 3ヶ月後のアウトプット目標（数字で）：
${outputLine}

③ 制作サーバーでの実績目標：
${serverLine}

━━━━ 1ヶ月ごとの段階 ━━━━

${stagesText}`
}

/**
 * バックアップファイル（旧バージョンJSONを含む）を読み込み、安全に新バージョン形式へ変換します
 */
export function normalizeBackupData(rawImported) {
  const imported = tryParseJson(rawImported)
  if (!imported || typeof imported !== 'object') {
    throw new Error('Invalid backup format')
  }

  // 旧バージョンや手動エクスポート等、複数のキー名候補に対応
  const rawGoal =
    imported.registeredGoal !== undefined
      ? imported.registeredGoal
      : imported.progressQuestGoal !== undefined
        ? imported.progressQuestGoal
        : imported.goal !== undefined
          ? imported.goal
          : undefined

  const rawTasks =
    imported.deliverableTasks !== undefined
      ? imported.deliverableTasks
      : imported.progressQuestTasks !== undefined
        ? imported.progressQuestTasks
        : imported.tasks !== undefined
          ? imported.tasks
          : undefined

  const rawReflections =
    imported.deliverableReflections !== undefined
      ? imported.deliverableReflections
      : imported.progressQuestReflections !== undefined
        ? imported.progressQuestReflections
        : imported.reflections !== undefined
          ? imported.reflections
          : undefined

  const rawUserName =
    imported.userName !== undefined
      ? imported.userName
      : imported.progressQuestUserName !== undefined
        ? imported.progressQuestUserName
        : undefined

  const rawTheme =
    imported.theme !== undefined
      ? imported.theme
      : imported.progressQuestTheme !== undefined
        ? imported.progressQuestTheme
        : undefined

  // どれか1つでもアプリ関連のキーが含まれているか検証
  const hasAnyAppKey =
    rawGoal !== undefined ||
    rawTasks !== undefined ||
    rawReflections !== undefined ||
    rawUserName !== undefined ||
    rawTheme !== undefined

  if (!hasAnyAppKey) {
    throw new Error('No ProgressApp data found')
  }

  const normalizedGoal = rawGoal !== undefined ? normalizeGoal(rawGoal) : undefined
  const normalizedTasks = rawTasks !== undefined ? normalizeTasks(rawTasks) : undefined
  const normalizedReflections =
    rawReflections !== undefined ? normalizeReflections(rawReflections) : undefined

  // もし古いバックアップの目標に原文が無ければ復元して使える状態にしておく
  if (normalizedGoal && normalizedGoal.type === 'template' && !normalizedGoal.rawTemplateText) {
    normalizedGoal.rawTemplateText = reconstructTemplateText(
      normalizedGoal,
      normalizedTasks || {},
      normalizedReflections || {}
    )
  }

  let normalizedTheme
  if (rawTheme !== undefined) {
    normalizedTheme = VALID_THEMES.has(rawTheme) ? rawTheme : 'mint'
  }

  const normalizedUserName =
    rawUserName !== undefined && rawUserName !== null ? String(rawUserName) : undefined

  return {
    userName: normalizedUserName,
    theme: normalizedTheme,
    registeredGoal: normalizedGoal,
    deliverableTasks: normalizedTasks,
    deliverableReflections: normalizedReflections,
  }
}

/**
 * テンプレート再解析時に、既存のタスク完了チェック状態（done）を引き継ぐマージ処理
 */
export function mergeTaskDoneStatus(newTasksMap, prevTasksMap = {}) {
  const merged = {}
  Object.entries(newTasksMap || {}).forEach(([stageKey, list]) => {
    const prevList = prevTasksMap[stageKey] || []
    // 同名タスクが以前完了していればその完了状態を維持する
    const doneByName = new Map()
    prevList.forEach((t) => {
      if (t?.name && t.done) {
        doneByName.set(t.name.trim(), true)
      }
    })

    merged[stageKey] = (list || []).map((task) => ({
      ...task,
      done: task.done || doneByName.has((task.name || '').trim()),
    }))
  })
  return merged
}
