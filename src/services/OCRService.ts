/** Lifecycle-safe wrapper around the Tesseract worker. */
import Tesseract from 'tesseract.js'
import type { RecognizeResult, Worker } from 'tesseract.js'
import type { OCRResult } from '../../shared/contracts.ts'

export type { OCRResult } from '../../shared/contracts.ts'

const LANGUAGE_MAP: Record<string, string> = {
    auto: 'eng', en: 'eng', eng: 'eng', vi: 'vie', vie: 'vie',
    ja: 'jpn', jpn: 'jpn', ko: 'kor', kor: 'kor', zh: 'chi_sim',
    chi: 'chi_sim', 'zh-tw': 'chi_tra', chi_tra: 'chi_tra',
    fr: 'fra', fra: 'fra', de: 'deu', deu: 'deu', es: 'spa',
    spa: 'spa', ru: 'rus', rus: 'rus', pt: 'por', por: 'por',
    it: 'ita', ita: 'ita', th: 'tha', tha: 'tha',
}

/**
 * Turns a language request into the Tesseract language string. A request may name several languages
 * joined by "+" ("vie+eng"); the first one is the primary language. Unknown names are dropped and
 * English is the fallback, so the worker never starts without a language.
 */
export function resolveOcrLanguage(language: string): string {
    const codes: string[] = []
    for (const part of language.split('+')) {
        const code = LANGUAGE_MAP[part.trim().toLowerCase()]
        if (code && !codes.includes(code)) codes.push(code)
    }
    return codes.length > 0 ? codes.join('+') : 'eng'
}

export const OCR_CANCELLED_MESSAGE = 'OCR was cancelled'
export const OCR_ASSET_LOAD_FAILED_MESSAGE =
    'OCR engine or language data could not be loaded. Connect to the internet and try again.'

export interface OCRProgress {
    status: string
    progress: number
}

export interface OCRWorker {
    recognize: Worker['recognize']
    terminate: Worker['terminate']
}

type ProgressCallback = (progress: OCRProgress) => void
interface WorkerProgress {
    status: string
    progress: number
}

type WorkerFactory = (language: string, onProgress: (progress: WorkerProgress) => void) => Promise<OCRWorker>

interface Initialization {
    generation: number
    language: string
    promise: Promise<OCRWorker>
}

type NativeOcr = NonNullable<Window['electron']['ocr']>

/** Wraps the operating system's OCR in the worker interface, so the lifecycle code stays the same. */
function createNativeWorker(ocr: NativeOcr, language: string): OCRWorker {
    return {
        recognize: (async (image: string) => ({ data: await ocr.recognize(image, language) })) as unknown as OCRWorker['recognize'],
        terminate: (async () => undefined) as unknown as OCRWorker['terminate'],
    }
}

const defaultWorkerFactory: WorkerFactory = async (language, onProgress) => {
    const nativeOcr = typeof window === 'undefined' ? undefined : window.electron?.ocr
    if (nativeOcr) return createNativeWorker(nativeOcr, language)
    return Tesseract.createWorker(language, 1, {
        logger: message => onProgress({ status: message.status, progress: message.progress }),
    })
}

export function mapWorkerProgress(progress: WorkerProgress): OCRProgress {
    const ratio = Math.max(0, Math.min(1, progress.progress))
    const status = progress.status || 'Processing OCR'
    let percentage: number
    if (/recognizing text/i.test(status)) percentage = 45 + ratio * 50
    else if (/loading language/i.test(status)) percentage = 10 + ratio * 25
    else if (/initializing/i.test(status)) percentage = 35 + ratio * 10
    else if (/loading tesseract core/i.test(status)) percentage = ratio * 10
    else percentage = ratio * 90
    return {
        status: status.charAt(0).toUpperCase() + status.slice(1),
        progress: Math.round(percentage),
    }
}

export class OCRService {
    private readonly createWorker: WorkerFactory
    private worker: OCRWorker | null = null
    private workerLanguage: string | null = null
    private initialization: Initialization | null = null
    private termination: Promise<void> | null = null
    private generation = 0
    private activeProgress: { owner: symbol; callback: ProgressCallback; lastValue: number } | null = null

    constructor(createWorker: WorkerFactory = defaultWorkerFactory) {
        this.createWorker = createWorker
    }

    async initializeWorker(language: string = 'auto'): Promise<void> {
        if (this.termination) await this.termination
        const langCode = resolveOcrLanguage(language)

        if (this.worker && this.workerLanguage === langCode) return
        if (this.initialization?.language === langCode && this.initialization.generation === this.generation) {
            await this.initialization.promise
            return
        }

        if (this.worker || this.initialization) {
            await this.terminate()
            return this.initializeWorker(language)
        }

        const generation = this.generation
        const promise = this.createWorker(langCode, progress => {
            this.publishWorkerProgress(generation, progress)
        }).then(async worker => {
            if (generation !== this.generation) {
                await this.safeTerminate(worker)
                throw new Error(OCR_CANCELLED_MESSAGE)
            }
            this.worker = worker
            this.workerLanguage = langCode
            return worker
        }).catch(error => {
            if (generation !== this.generation || this.isCancellation(error)) {
                throw new Error(OCR_CANCELLED_MESSAGE)
            }
            throw new Error(OCR_ASSET_LOAD_FAILED_MESSAGE)
        }).finally(() => {
            if (this.initialization?.generation === generation) this.initialization = null
        })

        this.initialization = { generation, language: langCode, promise }
        await promise
    }

    async recognize(
        imageData: string,
        onProgress?: ProgressCallback,
        language: string = 'auto'
    ): Promise<OCRResult> {
        const progressOwner = Symbol('ocr-progress')
        let recognitionGeneration: number | null = null
        if (onProgress) {
            this.activeProgress = { owner: progressOwner, callback: onProgress, lastValue: 0 }
            onProgress({ status: 'Preparing OCR...', progress: 0 })
        }

        try {
            await this.initializeWorker(language)
            const worker = this.worker
            recognitionGeneration = this.generation
            if (!worker) throw new Error(OCR_CANCELLED_MESSAGE)
            const result: RecognizeResult = await worker.recognize(imageData, {}, { text: true })
            if (recognitionGeneration !== this.generation || worker !== this.worker) {
                throw new Error(OCR_CANCELLED_MESSAGE)
            }

            onProgress?.({ status: 'Extracting text...', progress: 98 })
            const text = result.data.text.trim()
            const confidence = result.data.confidence
            onProgress?.({ status: 'Complete', progress: 100 })
            return { text, confidence }
        } catch (error) {
            if ((recognitionGeneration !== null && recognitionGeneration !== this.generation)
                || this.isCancellation(error)) {
                throw new Error(OCR_CANCELLED_MESSAGE)
            }
            if (error instanceof Error && error.message === OCR_ASSET_LOAD_FAILED_MESSAGE) throw error
            throw new Error('OCR failed')
        } finally {
            if (this.activeProgress?.owner === progressOwner) this.activeProgress = null
        }
    }

    terminate(): Promise<void> {
        if (this.termination) return this.termination

        this.generation++
        const worker = this.worker
        const initialization = this.initialization
        this.worker = null
        this.workerLanguage = null
        this.activeProgress = null

        const operation = (async () => {
            if (worker) await this.safeTerminate(worker)
            if (initialization) {
                try {
                    await initialization.promise
                } catch {
                    // The cancelled initialization terminates its worker before rejecting.
                }
            }
        })()

        const tracked = operation.finally(() => {
            if (this.termination === tracked) this.termination = null
        })
        this.termination = tracked
        return tracked
    }

    isReady(): boolean {
        return this.worker !== null && this.initialization === null && this.termination === null
    }

    private async safeTerminate(worker: OCRWorker): Promise<void> {
        try {
            await worker.terminate()
        } catch {
            // Job identity still blocks stale results if native termination fails.
        }
    }

    private publishWorkerProgress(generation: number, workerProgress: WorkerProgress): void {
        if (generation !== this.generation || !this.activeProgress) return
        const progress = mapWorkerProgress(workerProgress)
        const value = Math.max(this.activeProgress.lastValue, progress.progress)
        this.activeProgress.lastValue = value
        this.activeProgress.callback({ ...progress, progress: value })
    }

    private isCancellation(error: unknown): boolean {
        return error instanceof Error && error.message === OCR_CANCELLED_MESSAGE
    }
}

export const ocrService = new OCRService()
