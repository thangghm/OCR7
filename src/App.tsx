/**
 * Main App Component
 * 
 * Root component for the OCR7 application.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { Header, ControlBar, ProgressBar, ResultArea, ActionBar, SettingsModal, HistoryDialog } from './components'
import { ocrService, OCR_CANCELLED_MESSAGE, OCRProgress } from './services/OCRService'
import { OCRJobController, OCRJobEngine } from './services/OCRJobController'
import {
    beginOCRResult,
    completeOCRResult,
    displayOCRResult,
    editOCRResult,
    failOCRResult,
    OCRTextState,
    TextCase,
} from './features/ocr/resultState'
import {
    beginTranslation,
    completeTranslation,
    displayTranslation,
    failTranslation,
    IDLE_TRANSLATION,
    isTranslationStale,
    TranslationState,
} from './features/ocr/translationState'
import { selectedModelAfterDeletion } from './features/models/modelSelection'
import { cleanupText } from '../shared/textCleanup'
import { DEFAULT_OCR_LANGUAGES } from '../shared/ocrLanguages'
import {
    hasDraggedFiles,
    isSupportedImageType,
    pickDroppedImage,
    SUPPORTED_IMAGE_ACCEPT,
    UNSUPPORTED_IMAGE_MESSAGE,
} from './features/ocr/imageFile'
import './App.css'


function App() {
    // State
    const [languages, setLanguages] = useState<string[]>([...DEFAULT_OCR_LANGUAGES])
    const [model, setModel] = useState('tesseract')
    const [textState, setTextState] = useState<OCRTextState>(beginOCRResult)
    const [isProcessing, setIsProcessing] = useState(false)
    const [progress, setProgress] = useState(0)
    const [activeCase, setActiveCase] = useState<TextCase>('none')
    // Text as it was before the cleanup button (or automatic cleanup) ran; null when there is nothing to undo.
    const [cleanupUndo, setCleanupUndo] = useState<string | null>(null)
    const [statusText, setStatusText] = useState('')
    const [isSettingsOpen, setIsSettingsOpen] = useState(false)
    const [isHistoryOpen, setIsHistoryOpen] = useState(false)
    const [modelsVersion, setModelsVersion] = useState(0)  // Track model changes
    const [translation, setTranslation] = useState<TranslationState>(IDLE_TRANSLATION)
    const [resultView, setResultView] = useState<'original' | 'translated'>('original')
    const [isDragActive, setIsDragActive] = useState(false)
    // A drop starts OCR exactly like the upload button, so it is refused whenever that button is unavailable.
    const canAcceptDrop = !isProcessing && !isSettingsOpen && !isHistoryOpen
    const isTranslatedView = resultView === 'translated' && translation.status === 'done'
    // Case formatting is a derived view and applies to whichever text is on screen.
    const resultText = isTranslatedView
        ? displayTranslation(translation, activeCase)
        : displayOCRResult(textState, activeCase)


    // Refs
    const fileInputRef = useRef<HTMLInputElement>(null)
    // dragenter/dragleave also fire when the pointer crosses child elements.
    const dragDepthRef = useRef(0)
    // Tesseract language request: the chosen languages joined by "+", first one primary.
    const languageRef = useRef(languages.join('+'))
    const modelRef = useRef(model)
    const editedTextRef = useRef(textState.editedText)
    const translateJobRef = useRef<string | null>(null)
    const translateSeqRef = useRef(0)
    const jobControllerRef = useRef<OCRJobController | null>(null)
    if (!jobControllerRef.current) jobControllerRef.current = new OCRJobController()

    // Keep refs in sync with state
    useEffect(() => {
        languageRef.current = languages.join('+')
    }, [languages])

    // The chosen languages are remembered between sessions.
    useEffect(() => {
        let cancelled = false
        window.electron?.settings?.get()
            .then(settings => { if (!cancelled) setLanguages(settings.ocrLanguages) })
            .catch(() => console.warn('[App] Could not load the saved OCR languages'))
        return () => { cancelled = true }
    }, [])

    const handleLanguagesChange = (next: string[]) => {
        setLanguages(next)
        window.electron?.settings?.set('ocrLanguages', next)
            .catch(() => console.warn('[App] Could not save the OCR languages'))
    }

    // A hidden OCR7 mirrors the progress in its corner notice; the main process ignores it otherwise.
    useEffect(() => {
        if (isProcessing) window.electron?.notify?.progress(progress)
    }, [isProcessing, progress])

    useEffect(() => {
        modelRef.current = model
    }, [model])

    useEffect(() => {
        editedTextRef.current = textState.editedText
    }, [textState.editedText])

    const cancelTranslation = useCallback(() => {
        const jobId = translateJobRef.current
        translateJobRef.current = null
        if (jobId) window.electron.translate.cancel(jobId)
    }, [])

    // A new OCR result or a manual edit invalidates the translation of the previous text.
    useEffect(() => {
        if (!isTranslationStale(translation, textState.editedText)) return
        cancelTranslation()
        setTranslation(IDLE_TRANSLATION)
        setResultView('original')
    }, [textState.editedText, translation, cancelTranslation])

    useEffect(() => cancelTranslation, [cancelTranslation])





    // Process image with OCR - use useCallback to create stable reference
    const processImageWithOCR = useCallback(async (imageData: string) => {
        console.log('[App] processImageWithOCR: Starting OCR processing')
        const currentLanguage = languageRef.current
        const currentModel = modelRef.current
        const engine: OCRJobEngine = currentModel !== 'tesseract' && currentModel.startsWith('model_') ? 'api' : 'tesseract'
        const jobs = jobControllerRef.current!
        const { job, replaced } = jobs.begin(engine)

        if (replaced?.engine === 'api') window.electron.api.cancel(replaced.id)
        if (replaced?.engine === 'tesseract') void ocrService.terminate()
        console.log('[App] processImageWithOCR: Job started', { jobId: job.id, engine })
        let recognizedText = ''

        // Cleanup and copying follow the settings. Copying goes through the main process so it also works
        // while the window is hidden in the tray.
        const deliverResult = async (text: string) => {
            try {
                const settings = await window.electron.settings.get()
                // A newer capture may have started while the settings were being read.
                if (!jobs.isCurrent(job.id)) return
                let finalText = text
                if (settings.autoCleanup) {
                    const cleaned = cleanupText(text)
                    if (cleaned !== text) {
                        finalText = cleaned
                        // Only replace the text while it is still exactly what OCR produced.
                        setTextState(state => state.rawText === text && state.editedText === text
                            ? editOCRResult(state, cleaned)
                            : state)
                        setCleanupUndo(text)
                    }
                }
                if (settings.autoCopy) await window.electron.clipboard.autoCopy(finalText)
                if (settings.historyEnabled && finalText.trim()) await window.electron.history.add(finalText)
            } catch {
                console.warn('[App] processImageWithOCR: Delivering the result failed')
            }
        }

        try {
            setIsProcessing(true)
            setProgress(0)
            setStatusText('Initializing...')
            setTextState(beginOCRResult())
            setCleanupUndo(null)
            setActiveCase('none')

            // Check if using API model or Tesseract
            if (engine === 'api') {
                // API Model - call via main process to avoid CORS
                console.log('[App] processImageWithOCR: Using API model via main process')
                setProgress(10)
                setStatusText('Sending to API...')

                jobs.markRunning(job.id)
                const result = await window.electron.api.call(job.id, currentModel, imageData)

                if (!jobs.isCurrent(job.id)) return

                if (!result.success) {
                    if (result.error?.code === 'CANCELLED') throw new Error(OCR_CANCELLED_MESSAGE)
                    throw new Error(result.error?.message || 'API call failed')
                }

                console.log('[App] processImageWithOCR: API Complete')
                recognizedText = result.text
                setTextState(completeOCRResult(result.text))

            } else {
                // Tesseract OCR
                console.log('[App] processImageWithOCR: Using Tesseract')
                const result = await ocrService.recognize(imageData, (prog: OCRProgress) => {
                    if (!jobs.isCurrent(job.id)) return
                    jobs.markRunning(job.id)
                    setProgress(prog.progress)
                    setStatusText(prog.status)
                }, currentLanguage)

                if (!jobs.isCurrent(job.id)) return

                console.log('[App] processImageWithOCR: Complete, confidence:', result.confidence)
                recognizedText = result.text
                setTextState(completeOCRResult(result.text))
            }

            if (!jobs.complete(job.id)) return
            setActiveCase('none')  // Reset to no formatting
            setIsProcessing(false)
            setProgress(100)
            setStatusText('')
            void deliverResult(recognizedText)

        } catch (error) {
            if (!jobs.isCurrent(job.id)) return
            jobs.fail(job.id)
            const message = error instanceof Error ? error.message : 'OCR failed'
            console.warn('[App] processImageWithOCR: Job failed', { jobId: job.id, engine })
            if (message === OCR_CANCELLED_MESSAGE) {
                setTextState(beginOCRResult())
            } else {
                setTextState(failOCRResult(message))
                window.electron?.notify?.ocrFailed()
            }
            setIsProcessing(false)
            setProgress(0)
            setStatusText('')
        }
    }, [])

    // Listen for capture complete event - only register once on mount
    useEffect(() => {
        console.log('[App] useEffect: Setting up capture listeners (once)')

        const handleCaptureComplete = (imageData: string) => {
            console.log('[App] Capture complete, received image data, starting OCR')
            processImageWithOCR(imageData)
        }

        const handleCaptureError = (error: string) => {
            console.warn('[App] Capture failed')
            setTextState(failOCRResult(`Capture error: ${error}`))
        }

        const unsubscribeComplete = window.electron?.capture?.onComplete(handleCaptureComplete)
        const unsubscribeError = window.electron?.capture?.onError(handleCaptureError)

        // Cleanup on unmount
        return () => {
            console.log('[App] useEffect cleanup: Terminating OCR service')
            unsubscribeComplete?.()
            unsubscribeError?.()
            const cancelled = jobControllerRef.current?.cancelActive()
            if (cancelled?.engine === 'api') window.electron.api.cancel(cancelled.id)
            void ocrService.terminate()
        }
    }, [processImageWithOCR])

    // Handlers
    const handleSettingsClick = () => {
        console.log('[App] handleSettingsClick: Toggling settings')
        setIsHistoryOpen(false)
        setIsSettingsOpen(prev => !prev)
    }

    const handleHistoryClick = () => {
        setIsSettingsOpen(false)
        setIsHistoryOpen(prev => !prev)
    }

    const handleHistoryClose = useCallback(() => setIsHistoryOpen(false), [])

    // A saved result is shown like a new one, without running OCR again.
    const handleHistoryUse = (text: string) => {
        setTextState(completeOCRResult(text))
        setCleanupUndo(null)
        setActiveCase('none')
        setIsHistoryOpen(false)
    }

    const handleHistoryOpenSettings = () => {
        setIsHistoryOpen(false)
        setIsSettingsOpen(true)
    }

    const handleSettingsClose = () => {
        console.log('[App] handleSettingsClose: Closing settings')
        setIsSettingsOpen(false)
    }



    const handleCaseChange = (textCase: TextCase) => {
        console.log('[App] handleCaseChange:', textCase)
        if (textState.errorMessage) return
        setActiveCase(textCase)
    }

    const handleUploadClick = () => {
        console.log('[App] handleUploadClick: Opening file dialog')
        fileInputRef.current?.click()
    }

    // Shared by the upload dialog and drag-and-drop.
    const recognizeImageFile = (file: File) => {
        if (!isSupportedImageType(file.type)) {
            setTextState(failOCRResult(UNSUPPORTED_IMAGE_MESSAGE))
            return
        }

        // Read file as base64
        const reader = new FileReader()
        reader.onload = (e) => {
            const imageData = e.target?.result as string
            console.log('[App] recognizeImageFile: File loaded, starting OCR')
            processImageWithOCR(imageData)
        }
        reader.onerror = () => {
            console.error('[App] recognizeImageFile: Failed to read file')
            setTextState(failOCRResult('Failed to read file'))
        }
        reader.readAsDataURL(file)
    }

    const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]
        if (!file) {
            console.log('[App] handleFileChange: No file selected')
            return
        }

        console.log('[App] handleFileChange: File selected', { type: file.type, size: file.size })
        recognizeImageFile(file)

        // Reset input so same file can be selected again
        event.target.value = ''
    }

    const handleDragEnter = (event: React.DragEvent) => {
        if (!hasDraggedFiles(event.dataTransfer.types)) return
        event.preventDefault()
        dragDepthRef.current += 1
        if (canAcceptDrop) setIsDragActive(true)
    }

    const handleDragOver = (event: React.DragEvent) => {
        if (!hasDraggedFiles(event.dataTransfer.types)) return
        // Without preventDefault the browser would open the dropped file in place of the app.
        event.preventDefault()
        event.dataTransfer.dropEffect = canAcceptDrop ? 'copy' : 'none'
    }

    const handleDragLeave = (event: React.DragEvent) => {
        if (!hasDraggedFiles(event.dataTransfer.types)) return
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
        if (dragDepthRef.current === 0) setIsDragActive(false)
    }

    const handleDrop = (event: React.DragEvent) => {
        if (!hasDraggedFiles(event.dataTransfer.types)) return
        event.preventDefault()
        dragDepthRef.current = 0
        setIsDragActive(false)
        if (!canAcceptDrop) return

        const files = event.dataTransfer.files
        if (!files.length) return
        const file = pickDroppedImage(files)
        console.log('[App] handleDrop: Files dropped', { count: files.length, type: file?.type ?? null, size: file?.size ?? null })
        if (!file) {
            setTextState(failOCRResult(UNSUPPORTED_IMAGE_MESSAGE))
            return
        }
        recognizeImageFile(file)
    }

    const handleCaptureClick = () => {
        console.log('[App] handleCaptureClick: Starting screen capture')
        // Start real screen capture via Electron
        if (window.electron?.capture) {
            console.log('[App] handleCaptureClick: Calling capture.start()')
            window.electron.capture.start()
        } else {
            console.error('[App] handleCaptureClick: capture API not available!')
        }
    }

    const handleStopClick = async () => {
        console.log('[App] handleStopClick: Stopping processing')
        const jobs = jobControllerRef.current!
        const cancelled = jobs.cancelActive()
        if (!cancelled) return
        if (cancelled.engine === 'api') window.electron.api.cancel(cancelled.id)
        if (cancelled.engine === 'tesseract') await ocrService.terminate()
        jobs.settleCancellation()
        setIsProcessing(false)
        setProgress(0)
        setStatusText('')
    }

    const handleTranslateClick = async () => {
        if (translation.status === 'translating') {
            cancelTranslation()
            setTranslation(IDLE_TRANSLATION)
            return
        }
        const sourceText = textState.editedText
        if (textState.errorMessage || !sourceText.trim()) return

        const jobId = `tr_${Date.now()}_${++translateSeqRef.current}`
        cancelTranslation()
        translateJobRef.current = jobId
        setTranslation(beginTranslation(sourceText))

        const finish = (update: (state: TranslationState) => TranslationState) => {
            if (translateJobRef.current !== jobId) return
            translateJobRef.current = null
            setTranslation(update)
        }

        try {
            const settings = await window.electron.settings.get()
            if (translateJobRef.current !== jobId) return
            if (settings.translateEngine === 'model' && !settings.translateModelId) {
                finish(state => failTranslation(state, editedTextRef.current, 'Choose a translation model in Settings'))
                return
            }
            const result = await window.electron.translate.call({
                jobId,
                text: sourceText,
                targetLang: settings.translateTargetLanguage,
                engine: settings.translateEngine,
                modelId: settings.translateEngine === 'model' ? settings.translateModelId : null,
            })
            if (result.success) {
                const stillCurrent = translateJobRef.current === jobId && editedTextRef.current === sourceText
                finish(state => completeTranslation(state, editedTextRef.current, result.text))
                if (stillCurrent) setResultView('translated')
            } else if (result.error?.code === 'CANCELLED') {
                finish(() => IDLE_TRANSLATION)
            } else {
                finish(state => failTranslation(state, editedTextRef.current, result.error?.message ?? 'Translation failed'))
            }
        } catch (error) {
            finish(state => failTranslation(
                state,
                editedTextRef.current,
                error instanceof Error ? error.message : 'Translation failed',
            ))
        }
    }

    const handleCopy = () => {
        console.log('[App] handleCopy: Text copied')
        window.electron?.closeAfterCopy()
    }

    const handleResultTextChange = (text: string) => {
        setTextState(state => editOCRResult(state, text))
        setCleanupUndo(null)
        setActiveCase('none')
    }

    // One button: clean the text up, or put the previous text back when it was just cleaned.
    const handleCleanup = () => {
        if (cleanupUndo !== null) {
            setTextState(state => editOCRResult(state, cleanupUndo))
            setCleanupUndo(null)
            return
        }
        const cleaned = cleanupText(textState.editedText)
        if (cleaned === textState.editedText) return
        setCleanupUndo(textState.editedText)
        setTextState(state => editOCRResult(state, cleaned))
    }

    const handleModelsChange = (change: { type: 'saved' | 'deleted'; modelId?: string }) => {
        setModelsVersion(version => version + 1)
        if (change.type === 'deleted' && change.modelId === modelRef.current) {
            const nextModel = selectedModelAfterDeletion(modelRef.current, change.modelId)
            modelRef.current = nextModel
            setModel(nextModel)
        }
    }

    return (
        <div
            className="app-container"
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
        >
            {/* Hidden file input for image upload */}
            <input
                ref={fileInputRef}
                type="file"
                accept={SUPPORTED_IMAGE_ACCEPT}
                style={{ display: 'none' }}
                onChange={handleFileChange}
            />

            <Header
                isSettingsOpen={isSettingsOpen}
                onSettingsClick={handleSettingsClick}
                isHistoryOpen={isHistoryOpen}
                onHistoryClick={handleHistoryClick}
            />

            <ControlBar
                languages={languages}
                model={model}
                modelsVersion={modelsVersion}
                isApiModel={model !== 'tesseract'}
                onLanguageChange={handleLanguagesChange}
                onModelChange={setModel}
            />

            {/* Progress bar between ControlBar and ResultArea */}
            <ProgressBar
                progress={progress}
                isVisible={isProcessing}
                onStop={handleStopClick}
                statusText={statusText}
            />

            <ResultArea
                text={resultText}
                readOnly={isTranslatedView}
                view={resultView}
                hasTranslation={translation.status === 'done'}
                notice={translation.status === 'error'
                    ? { kind: 'error', message: translation.errorMessage ?? 'Translation failed' }
                    : translation.status === 'translating'
                        ? { kind: 'info', message: 'Translating...' }
                        : null}
                onViewChange={setResultView}
                onTextChange={handleResultTextChange}
                onCopy={handleCopy}
                canCleanup={!isProcessing && !isTranslatedView && !textState.errorMessage && Boolean(textState.editedText.trim())}
                cleanupApplied={cleanupUndo !== null}
                onCleanup={handleCleanup}
            />

            <ActionBar
                isProcessing={isProcessing}
                activeCase={activeCase}
                onCaseChange={handleCaseChange}
                onUploadClick={handleUploadClick}
                onCaptureClick={handleCaptureClick}
                translationStatus={translation.status}
                canTranslate={!textState.errorMessage && Boolean(textState.editedText.trim())}
                onTranslateClick={handleTranslateClick}
            />

            <HistoryDialog
                isOpen={isHistoryOpen}
                onClose={handleHistoryClose}
                onUse={handleHistoryUse}
                onOpenSettings={handleHistoryOpenSettings}
            />

            <SettingsModal
                isOpen={isSettingsOpen}
                onClose={handleSettingsClose}
                selectedModelId={model}
                onModelsChange={handleModelsChange}
            />

            {isDragActive && (
                <div className="drop-overlay" aria-hidden="true">
                    <div className="drop-overlay-content">
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="17,8 12,3 7,8" />
                            <line x1="12" y1="3" x2="12" y2="15" />
                        </svg>
                        <span>Drop image to recognize text</span>
                        <span className="drop-overlay-hint">PNG, JPG, BMP or WEBP</span>
                    </div>
                </div>
            )}
        </div>
    )
}

export default App

