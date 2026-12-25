import { getCollection, type CollectionEntry } from 'astro:content'

export const WRITING_CATEGORIES = [
  { id: 'backend', label: '后端开发', summary: 'Spring Boot、微服务、Redis、MySQL' },
  { id: 'frontend', label: '前端开发', summary: 'Three.js、Astro、可视化、交互设计' },
  { id: 'ai', label: 'AI 实践', summary: '大模型接入、结构化输出、智能助手' },
  { id: 'notes', label: '开发随笔', summary: '项目复盘、技术思考、个人成长' },
] as const

export type WritingCategoryId = (typeof WRITING_CATEGORIES)[number]['id']

export const WRITING_CATEGORY_MAP = Object.fromEntries(
  WRITING_CATEGORIES.map(category => [category.id, category]),
) as Record<WritingCategoryId, (typeof WRITING_CATEGORIES)[number]>

export function estimateReadingMinutes(body = ''): number {
  const codeBlocks = body.match(/```[\s\S]*?```/g) ?? []
  const textWithoutCode = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|-]/g, ' ')

  const cjkChars = (textWithoutCode.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) ?? []).length
  const latinWords = (textWithoutCode.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[A-Za-z0-9_]+/g) ?? []).length
  const codeLines = codeBlocks.reduce((sum, block) => sum + Math.max(0, block.split('\n').length - 2), 0)

  const minutes = cjkChars / 320 + latinWords / 200 + codeLines / 45
  return Math.max(1, Math.round(minutes))
}

export interface WritingSummary {
  id: string
  title: string
  description: string
  date: string
  updated: string
  category: WritingCategoryId
  categoryLabel: string
  tags: string[]
  readingMinutes: number
}

export interface WritingArticle extends WritingSummary {
  entry: CollectionEntry<'writing'>
  prev?: WritingSummary
  next?: WritingSummary
  related: WritingSummary[]
}

function toSummary(entry: CollectionEntry<'writing'>): WritingSummary {
  const category = entry.data.category
  return {
    id: entry.id,
    title: entry.data.title,
    description: entry.data.description,
    date: entry.data.date,
    updated: entry.data.updated ?? entry.data.date,
    category,
    categoryLabel: WRITING_CATEGORY_MAP[category].label,
    tags: entry.data.tags,
    readingMinutes: estimateReadingMinutes(entry.body),
  }
}

export async function getWritingArticles(): Promise<WritingArticle[]> {
  const entries = (await getCollection('writing')).sort(
    (a, b) => b.data.date.localeCompare(a.data.date) || a.id.localeCompare(b.id),
  )
  const summaries = entries.map(toSummary)

  return entries.map((entry, index) => {
    const current = summaries[index]
    // entries are newest-first: newer is next, older is prev
    const next = index > 0 ? summaries[index - 1] : undefined
    const prev = index < summaries.length - 1 ? summaries[index + 1] : undefined

    const currentTags = new Set(current.tags)
    const related = summaries
      .filter(candidate => candidate.id !== current.id)
      .map(candidate => {
        const sameCategory = candidate.category === current.category ? 3 : 0
        const sharedTags = candidate.tags.filter(tag => currentTags.has(tag)).length * 2
        return { candidate, score: sameCategory + sharedTags }
      })
      .sort((a, b) => b.score - a.score || b.candidate.date.localeCompare(a.candidate.date))
      .slice(0, 3)
      .map(({ candidate }) => candidate)

    return {
      ...current,
      entry,
      prev,
      next,
      related,
    }
  })
}
