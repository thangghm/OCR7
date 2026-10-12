/**
 * Main App Component
 * 
 * Root component for the OCR7 application.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { Header, ControlBar, ProgressBar, ResultArea, ActionBar, SettingsModal } from './components'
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
import { selectedModelAfterDeletion } from './features/models/modelSelection'
import './App.css'


function App() {
    console.log('[App] Rendering App component')

    // State
    const [language, setLanguage] = useState('auto')
    const [model, setModel] = useState('tesseract')
    const [textState, setTextState] = useState<OCRTextState>(beginOCRResult)
    const [isProcessing, setIsProcessing] = useState(false)
    const [progress, setProgress] = useState(0)
    const [activeCase, setActiveCase] = useState<TextCase>('none')
    const [statusText, setStatusText] = useState('')
    const [isSettingsOpen, setIsSettingsOpen] = useState(false)
    const [modelsVersion, setModelsVersion] = useState(0)  // Track model changes
    const resultText = displayOCRResult(textState, activeCase)


    // Refs
    const fileInputRef = useRef<HTMLInputElement>(null)
    const languageRef = useRef(language)
    const modelRef = useRef(model)
    const jobControllerRef = useRef<OCRJobController | null>(null)
    if (!jobControllerRef.current) jobControllerRef.current = new OCRJobController()

    // Keep refs in sync with state
    useEffect(() => {
        languageRef.current = language
    }, [language])

    useEffect(() => {
        modelRef.current = model
    }, [model])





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

        try {
            setIsProcessing(true)
            setProgress(0)
            setStatusText('Initializing...')
            setTextState(beginOCRResult())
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
                setTextState(completeOCRResult(result.text))
            }

            if (!jobs.complete(job.id)) return
            setActiveCase('none')  // Reset to no formatting
            setIsProcessing(false)
            setProgress(100)
            setStatusText('')

        } catch (error) {
            if (!jobs.isCurrent(job.id)) return
            jobs.fail(job.id)
            const message = error instanceof Error ? error.message : 'OCR failed'
            console.warn('[App] processImageWithOCR: Job failed', { jobId: job.id, engine })
            if (message === OCR_CANCELLED_MESSAGE) {
                setTextState(beginOCRResult())
            } else {
                setTextState(failOCRResult(message))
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
        setIsSettingsOpen(prev => !prev)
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

    const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]
        if (!file) {
            console.log('[App] handleFileChange: No file selected')
            return
        }

        console.log('[App] handleFileChange: File selected', { type: file.type, size: file.size })

        // Validate file type
        const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/bmp', 'image/webp']
        if (!validTypes.includes(file.type)) {
            setTextState(failOCRResult('Unsupported file type. Please use PNG, JPG, BMP, or WEBP.'))
            return
        }

        // Read file as base64
        const reader = new FileReader()
        reader.onload = (e) => {
            const imageData = e.target?.result as string
            console.log('[App] handleFileChange: File loaded, starting OCR')
            processImageWithOCR(imageData)
        }
        reader.onerror = () => {
            console.error('[App] handleFileChange: Failed to read file')
            setTextState(failOCRResult('Failed to read file'))
        }
        reader.readAsDataURL(file)

        // Reset input so same file can be selected again
        event.target.value = ''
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

    const handleCopy = () => {
        console.log('[App] handleCopy: Text copied')
        window.electron?.closeAfterCopy()
    }

    const handleResultTextChange = (text: string) => {
        setTextState(state => editOCRResult(state, text))
        setActiveCase('none')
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
        <div className="app-container">
            {/* Hidden file input for image upload */}
            <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/bmp,image/webp"
                style={{ display: 'none' }}
                onChange={handleFileChange}
            />

            <Header
                isSettingsOpen={isSettingsOpen}
                onSettingsClick={handleSettingsClick}
            />

            <ControlBar
                language={language}
                model={model}
                modelsVersion={modelsVersion}
                isApiModel={model !== 'tesseract'}
                onLanguageChange={setLanguage}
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
                onTextChange={handleResultTextChange}
                onCopy={handleCopy}
            />

            <ActionBar
                isProcessing={isProcessing}
                activeCase={activeCase}
                onCaseChange={handleCaseChange}
                onUploadClick={handleUploadClick}
                onCaptureClick={handleCaptureClick}
            />

            <SettingsModal
                isOpen={isSettingsOpen}
                onClose={handleSettingsClose}
                selectedModelId={model}
                onModelsChange={handleModelsChange}
            />
        </div>
    )
}

export default App

