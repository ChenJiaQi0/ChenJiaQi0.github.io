import { defineCollection, z } from 'astro:content'
import { glob } from 'astro/loaders'

const writing = defineCollection({
  loader: glob({ base: './src/content/writing', pattern: '**/*.md' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.string().date(),
    updated: z.string().date().optional(),
    category: z.enum(['backend', 'frontend', 'ai', 'notes']).default('notes'),
    tags: z.array(z.string()).default([]),
  }),
})

const projects = defineCollection({
  loader: glob({ base: './src/content/projects', pattern: '*.md' }),
  schema: ({ image }) => z.object({
    title: z.union([z.string(), z.tuple([z.string(), z.string()])]),
    order: z.number().int().positive().default(Number.MAX_SAFE_INTEGER),
    start: z.string().optional(),
    end: z.string().optional(),
    cover: image().optional(),
    description: z.string().optional(),
  }),
})

export const collections = { writing, projects }
