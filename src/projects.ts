import { getCollection } from 'astro:content'

export async function getProjects() {
  const entries = await getCollection('projects')
  entries.sort((a, b) => a.data.order - b.data.order || a.id.localeCompare(b.id))

  return entries.map(entry => {
    const { title, ...metadata } = entry.data
    return { ...metadata, id: entry.id, title: Array.isArray(title) ? title.join('') : title, entry }
  })
}

export type Project = Awaited<ReturnType<typeof getProjects>>[number]
