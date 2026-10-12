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

export const OCR_CANCELLED_MESSAGE = 'OCR was cancelled'

export interface OCRProgress {
    status: string
    progress: number
}

export interface OCRWorker {
    recognize: Worker['recognize']
    terminate: Worker['terminate']
}

type ProgressCallback = (progress: OCRProgress) => void
type WorkerFactory = (language: string) => Promise<OCRWorker>

interface Initialization {
    generation: number
    language: string
    promise: Promise<OCRWorker>
}

const defaultWorkerFactory: WorkerFactory = async language => Tesseract.createWorker(language, 1)

export class OCRService {
    private readonly createWorker: WorkerFactory
    private worker: OCRWorker | null = null
    private workerLanguage: string | null = null
    private initialization: Initialization | null = null
    private termination: Promise<void> | null = null
    private generation = 0

    constructor(createWorker: WorkerFactory = defaultWorkerFactory) {
        this.createWorker = createWorker
    }

    async initializeWorker(language: string = 'auto'): Promise<void> {
        if (this.termination) await this.termination
        const langCode = LANGUAGE_MAP[language] || 'eng'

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
        const promise = this.createWorker(langCode).then(async worker => {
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
            throw new Error('Failed to initialize OCR engine')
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
        await this.initializeWorker(language)
        const worker = this.worker
        const generation = this.generation
        if (!worker) throw new Error(OCR_CANCELLED_MESSAGE)

        try {
            onProgress?.({ status: 'Initializing...', progress: 5 })
            const result: RecognizeResult = await worker.recognize(imageData, {}, { text: true })
            if (generation !== this.generation || worker !== this.worker) {
                throw new Error(OCR_CANCELLED_MESSAGE)
            }

            onProgress?.({ status: 'Extracting text...', progress: 90 })
            const text = result.data.text.trim()
            const confidence = result.data.confidence
            onProgress?.({ status: 'Complete', progress: 100 })
            return { text, confidence }
        } catch (error) {
            if (generation !== this.generation || this.isCancellation(error)) {
                throw new Error(OCR_CANCELLED_MESSAGE)
            }
            throw new Error('OCR failed')
        }
    }

    terminate(): Promise<void> {
        if (this.termination) return this.termination

        this.generation++
        const worker = this.worker
        const initialization = this.initialization
        this.worker = null
        this.workerLanguage = null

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

    private isCancellation(error: unknown): boolean {
        return error instanceof Error && error.message === OCR_CANCELLED_MESSAGE
    }
}

export const ocrService = new OCRService()
