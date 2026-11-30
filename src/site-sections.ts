export const sections = [
  { id: 'projects', label: '项目' },
  { id: 'writing', label: '文章' },
  { id: 'experience', label: '经历' },
  { id: 'about', label: '关于我' },
] as const

export type SiteSection = (typeof sections)[number]['id']
