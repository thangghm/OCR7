/**
 * OCR Service
 * 
 * Wrapper for Tesseract.js OCR engine.
 * Provides text extraction from images with progress tracking.
 */

import Tesseract, { Worker, RecognizeResult } from 'tesseract.js'

// Language code mapping
// Supports both 2-letter (ISO 639-1) and 3-letter (ISO 639-2/Tesseract) codes
const LANGUAGE_MAP: Record<string, string> = {
    'auto': 'eng',
    'en': 'eng',
    'eng': 'eng',
    'vi': 'vie',
    'vie': 'vie',
    'ja': 'jpn',
    'jpn': 'jpn',
    'ko': 'kor',
    'kor': 'kor',
    'zh': 'chi_sim',
    'chi': 'chi_sim',
    'zh-tw': 'chi_tra',
    'chi_tra': 'chi_tra',
    'fr': 'fra',
    'fra': 'fra',
    'de': 'deu',
    'deu': 'deu',
    'es': 'spa',
    'spa': 'spa',
    'ru': 'rus',
    'rus': 'rus',
    'pt': 'por',
    'por': 'por',
    'it': 'ita',
    'ita': 'ita',
    'th': 'tha',
    'tha': 'tha',
}

export interface OCRProgress {
    status: string
    progress: number  // 0-100
}

export interface OCRResult {
    text: string
    confidence: number
}

type ProgressCallback = (progress: OCRProgress) => void

class OCRService {
    private worker: Worker | null = null
    private currentLanguage: string = 'eng'
    private isInitialized: boolean = false
    private isTerminating: boolean = false

    constructor() {
        console.log('[OCRService] Created new OCRService instance')
    }

    /**
     * Initialize Tesseract worker with specified language
     * @param language - Language code (e.g., 'en', 'vi', 'auto')
     */
    async initializeWorker(language: string = 'auto'): Promise<void> {
        const langCode = LANGUAGE_MAP[language] || 'eng'
        const oem = 1 // LSTM only

        console.log(`[OCRService] initializeWorker: language=${language}, langCode=${langCode}`)

        // If already initialized with same language, reuse worker
        if (this.isInitialized && this.currentLanguage === langCode && this.worker) {
            console.log('[OCRService] initializeWorker: Reusing existing worker')
            return
        }

        // Terminate existing worker if different language
        if (this.worker) {
            console.log('[OCRService] initializeWorker: Terminating old worker')
            await this.terminate()
        }

        try {
            console.log('[OCRService] initializeWorker: Creating new worker')

            const workerOptions = {
                logger: (m: { status: string; progress: number }) => {
                    console.log('[OCRService] Worker log:', m)
                }
            }

            this.worker = await Tesseract.createWorker(langCode, oem, workerOptions)

            this.currentLanguage = langCode
            this.isInitialized = true
            this.isTerminating = false
            console.log('[OCRService] initializeWorker: Worker ready')
        } catch (error) {
            console.error('[OCRService] initializeWorker: Failed to create worker:', error)
            throw new Error(`Failed to initialize OCR engine: ${error}`)
        }
    }

    /**
     * Recognize text from image
     * @param imageData - Base64 encoded image or image URL
     * @param onProgress - Optional callback for progress updates
     * @returns OCR result with text and confidence
     */
    async recognize(
        imageData: string,
        onProgress?: ProgressCallback
    ): Promise<OCRResult> {
        console.log('[OCRService] recognize: Starting OCR')

        if (!this.worker || !this.isInitialized) {
            console.log('[OCRService] recognize: Worker not initialized, initializing now')
            await this.initializeWorker()
        }

        if (this.isTerminating) {
            throw new Error('OCR was cancelled')
        }

        try {
            // Report starting
            onProgress?.({ status: 'Initializing...', progress: 5 })

            const result: RecognizeResult = await this.worker!.recognize(imageData, {
                // Progress callback from Tesseract
            }, {
                text: true,
            })

            // Simulate progress updates since Tesseract.js v5 doesn't have inline progress
            onProgress?.({ status: 'Processing...', progress: 50 })

            if (this.isTerminating) {
                throw new Error('OCR was cancelled')
            }

            onProgress?.({ status: 'Extracting text...', progress: 90 })

            const text = result.data.text.trim()
            const confidence = result.data.confidence

            console.log(`[OCRService] recognize: Complete. Confidence: ${confidence}%, Length: ${text.length}`)
            onProgress?.({ status: 'Complete', progress: 100 })

            return {
                text,
                confidence
            }
        } catch (error) {
            if (this.isTerminating) {
                console.log('[OCRService] recognize: OCR was cancelled')
                throw new Error('OCR was cancelled')
            }
            console.error('[OCRService] recognize: Error:', error)
            throw new Error(`OCR failed: ${error}`)
        }
    }

    /**
     * Terminate the worker and clean up resources
     */
    async terminate(): Promise<void> {
        console.log('[OCRService] terminate: Cleaning up')
        this.isTerminating = true

        if (this.worker) {
            try {
                await this.worker.terminate()
                console.log('[OCRService] terminate: Worker terminated')
            } catch (error) {
                console.error('[OCRService] terminate: Error terminating worker:', error)
            }
            this.worker = null
        }

        this.isInitialized = false
    }

    /**
     * Check if service is ready
     */
    isReady(): boolean {
        return this.isInitialized && this.worker !== null && !this.isTerminating
    }
}

// Export singleton instance
export const ocrService = new OCRService()
