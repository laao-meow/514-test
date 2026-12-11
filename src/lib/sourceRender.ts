import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { db, saveBlob, uid, type Region, type SourceDoc } from '../db'

GlobalWorkerOptions.workerSrc = workerUrl

/** A loaded source document that can render any of its pages to a canvas. */
export interface LoadedSource {
  pageCount: number
  /** Page size in CSS pixels at scale 1. */
  pageSize(page: number): Promise<{ width: number; height: number }>
  render(page: number, scale: number): Promise<HTMLCanvasElement>
}

const cache = new Map<string, Promise<LoadedSource>>()

export function loadSource(src: SourceDoc): Promise<LoadedSource> {
  let loading = cache.get(src.id)
  if (!loading) {
    loading = open(src)
    cache.set(src.id, loading)
    // Don't keep a failed load, so the next call tries again.
    loading.catch(() => cache.delete(src.id))
  }
  return loading
}

export function forgetSource(id: string) {
  cache.delete(id)
}

async function open(src: SourceDoc): Promise<LoadedSource> {
  const stored = await db.blobs.get(src.blobId)
  if (!stored) throw new Error('Source file is missing')
  if (src.kind === 'pdf') return openPdf(await stored.blob.arrayBuffer())
  return openImage(stored.blob)
}

async function openPdf(data: ArrayBuffer): Promise<LoadedSource> {
  const pdf: PDFDocumentProxy = await getDocument({ data }).promise
  return {
    pageCount: pdf.numPages,
    async pageSize(page) {
      const viewport = (await pdf.getPage(page + 1)).getViewport({ scale: 1 })
      return { width: viewport.width, height: viewport.height }
    },
    async render(page, scale) {
      const pdfPage = await pdf.getPage(page + 1)
      const viewport = pdfPage.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await pdfPage.render({ canvas, viewport, background: '#ffffff' }).promise
      return canvas
    },
  }
}

async function openImage(blob: Blob): Promise<LoadedSource> {
  const bmp = await createImageBitmap(blob)
  return {
    pageCount: 1,
    async pageSize() {
      return { width: bmp.width, height: bmp.height }
    },
    async render(_page, scale) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(bmp.width * scale)
      canvas.height = Math.round(bmp.height * scale)
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
      return canvas
    },
  }
}

/** Store an uploaded file as a source document. */
export async function importFile(file: File): Promise<SourceDoc> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  if (!isPdf && !file.type.startsWith('image/')) throw new Error(`${file.name} is not a PDF or image`)
  const blobId = await saveBlob(file)
  const src: SourceDoc = {
    id: uid(),
    name: file.name.replace(/\.[^.]+$/, ''),
    kind: isPdf ? 'pdf' : 'image',
    blobId,
    pageCount: 1,
    createdAt: Date.now(),
  }
  try {
    const loaded = await loadSource(src)
    src.pageCount = loaded.pageCount
  } catch (e) {
    await db.blobs.delete(blobId)
    forgetSource(src.id)
    throw new Error(`Could not open ${file.name}: ${(e as Error).message}`)
  }
  await db.sources.add(src)
  return src
}

/** PDF pages are rendered at this scale for crops (≈ 180 dpi), images at full size. */
const PDF_CROP_SCALE = 2.5
const MAX_CROP_SIDE = 2400

/** Cut each region out of its source and store it as an image; returns the new blob ids. */
export async function cropRegions(regions: Region[]): Promise<string[]> {
  const ids: string[] = []
  const pageCanvases = new Map<string, HTMLCanvasElement>()
  for (const region of regions) {
    const src = await db.sources.get(region.sourceId)
    if (!src) throw new Error('Source document was deleted')
    // Render each page once, even when several regions come from it.
    const key = `${region.sourceId}:${region.page}`
    let page = pageCanvases.get(key)
    if (!page) {
      page = await (await loadSource(src)).render(region.page, src.kind === 'pdf' ? PDF_CROP_SCALE : 1)
      pageCanvases.set(key, page)
    }
    // Region is stored as 0–1 fractions; turn it into pixels, then shrink big crops.
    const left = Math.round(region.x * page.width)
    const top = Math.round(region.y * page.height)
    const width = Math.max(1, Math.round(region.w * page.width))
    const height = Math.max(1, Math.round(region.h * page.height))
    const shrink = Math.min(1, MAX_CROP_SIDE / Math.max(width, height))
    const out = document.createElement('canvas')
    out.width = Math.round(width * shrink)
    out.height = Math.round(height * shrink)
    out.getContext('2d')!.drawImage(page, left, top, width, height, 0, 0, out.width, out.height)
    const blob = await canvasToBlob(out)
    ids.push(await saveBlob(blob, out.width, out.height))
  }
  return ids
}

async function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const webp = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', 0.9))
  if (webp && webp.type === 'image/webp') return webp
  const png = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
  if (!png) throw new Error('Could not encode image')
  return png
}
