import { Slide, TierList, defaultProfile, defaultTierList, newTierItem, tierItemsInOrder } from '../types/slide'

/** A character profile card slide, ready to fill in */
export function buildProfileSlide(fps: number): Slide {
  return {
    id: crypto.randomUUID(),
    preset: 'black',
    durationFrames: Math.round(fps * 4),
    text: 'Lin Feng',
    layout: 'profile',
    profile: defaultProfile(),
    animation: 'rise',
    animationFrames: Math.round(fps * 0.6),
    transition: 'fade',
    transitionFrames: Math.round(fps * 0.25),
    vignette: true,
    sfx: 'whoosh'
  }
}

/** A tier list slide with a few example names to drag around */
export function buildTierSlide(fps: number): Slide {
  const tiers = defaultTierList()
  const put = (row: number, ...labels: string[]) => tiers.rows[row].items.push(...labels.map((label) => newTierItem({ label })))
  put(0, 'Lin Feng')
  put(1, 'Su Mei', 'Elder Gu')
  put(2, 'Wang Hao')
  put(4, 'Young Master Zhao')
  return {
    id: crypto.randomUUID(),
    preset: 'black',
    durationFrames: Math.round(fps * 6),
    text: 'Strongest characters',
    font: 'gothic',
    layout: 'tierlist',
    tiers,
    transition: 'fade',
    transitionFrames: Math.round(fps * 0.25)
  }
}

/** Frames needed to reveal every item one by one, plus a beat to look at the finished list */
export function tierRevealLength(t: TierList, fps: number): number {
  const n = tierItemsInOrder(t).length
  return t.reveal ? n * t.reveal + Math.round(fps * 1.5) : 0
}

/** Moves item `id` (from any row or the unranked pool) to `target` at `index` (end when undefined). */
export function moveTierItem(t: TierList, id: string, target: string | 'unranked', index?: number): TierList {
  let moving = undefined as ReturnType<typeof newTierItem> | undefined
  const take = (items: ReturnType<typeof newTierItem>[]) =>
    items.filter((it) => {
      if (it.id !== id) return true
      moving = it
      return false
    })
  const rows = t.rows.map((r) => ({ ...r, items: take(r.items) }))
  const unranked = take(t.unranked ?? [])
  if (!moving) return t
  const insert = (items: typeof unranked) => {
    const at = index === undefined ? items.length : Math.max(0, Math.min(items.length, index))
    return [...items.slice(0, at), moving!, ...items.slice(at)]
  }
  if (target === 'unranked') return { ...t, rows, unranked: insert(unranked) }
  return { ...t, rows: rows.map((r) => (r.id === target ? { ...r, items: insert(r.items) } : r)), unranked }
}

/** Removes an item wherever it is */
export function removeTierItem(t: TierList, id: string): TierList {
  return {
    ...t,
    rows: t.rows.map((r) => ({ ...r, items: r.items.filter((i) => i.id !== id) })),
    unranked: (t.unranked ?? []).filter((i) => i.id !== id)
  }
}

/** Next free tier letter after the last row ("S A B C D" → "E") */
export function nextTierLabel(t: TierList): string {
  const order = ['S', 'A', 'B', 'C', 'D', 'E', 'F', 'G']
  const used = new Set(t.rows.map((r) => r.label))
  return order.find((l) => !used.has(l)) ?? `${t.rows.length + 1}`
}
