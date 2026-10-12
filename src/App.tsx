/**
 * Main App Component
 * 
 * Root component for the OCR7 application.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { Header, ControlBar, ProgressBar, ResultArea, ActionBar, SettingsModal } from './components'
import { ocrService, OCRProgress } from './services/OCRService'
import './App.css'

type TextCase = 'none' | 'sentence' | 'upper' | 'lower'


function App() {
    console.log('[App] Rendering App component')

    // State
    const [language, setLanguage] = useState('auto')
    const [model, setModel] = useState('tesseract')
    const [resultText, setResultText] = useState('')
    const [originalText, setOriginalText] = useState('')  // Store original OCR result
    const [isProcessing, setIsProcessing] = useState(false)
    const [progress, setProgress] = useState(0)
    const [activeCase, setActiveCase] = useState<TextCase>('none')
    const [statusText, setStatusText] = useState('')
    const [isSettingsOpen, setIsSettingsOpen] = useState(false)
    const [modelsVersion, setModelsVersion] = useState(0)  // Track model changes


    // Refs
    const fileInputRef = useRef<HTMLInputElement>(null)
    const languageRef = useRef(language)
    const modelRef = useRef(model)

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
        console.log('[App] processImageWithOCR: Using language:', currentLanguage, 'model:', currentModel)

        try {
            setIsProcessing(true)
            setProgress(0)
            setStatusText('Initializing...')
            setResultText('')

            // Check if using API model or Tesseract
            if (currentModel !== 'tesseract' && currentModel.startsWith('model_')) {
                // API Model - call via main process to avoid CORS
                console.log('[App] processImageWithOCR: Using API model via main process')
                setProgress(10)
                setStatusText('Sending to API...')

                const result = await window.electron.api.call(currentModel, imageData) as { text: string; success: boolean; error?: string }

                if (!result.success) {
                    throw new Error(result.error || 'API call failed')
                }

                console.log('[App] processImageWithOCR: API Complete')
                setOriginalText(result.text)
                setResultText(result.text)

            } else {
                // Tesseract OCR
                console.log('[App] processImageWithOCR: Using Tesseract')
                await ocrService.initializeWorker(currentLanguage)

                const result = await ocrService.recognize(imageData, (prog: OCRProgress) => {
                    console.log('[App] OCR Progress:', prog)
                    setProgress(prog.progress)
                    setStatusText(prog.status)
                })

                console.log('[App] processImageWithOCR: Complete, confidence:', result.confidence)
                setOriginalText(result.text)
                setResultText(result.text)
            }

            setActiveCase('none')  // Reset to no formatting
            setIsProcessing(false)
            setProgress(100)
            setStatusText('')

        } catch (error) {
            console.error('[App] processImageWithOCR: Error:', error)
            if ((error as Error).message === 'OCR was cancelled') {
                setResultText('')
            } else {
                setResultText(`Error: ${(error as Error).message}`)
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
            console.error('[App] Capture error:', error)
            setResultText(`Capture error: ${error}`)
        }

        window.electron?.capture?.onComplete(handleCaptureComplete)
        window.electron?.capture?.onError(handleCaptureError)

        // Cleanup on unmount
        return () => {
            console.log('[App] useEffect cleanup: Terminating OCR service')
            ocrService.terminate()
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
        setActiveCase(textCase)

        // Apply text case transformation using original text
        const textToTransform = originalText || resultText
        if (textToTransform) {
            let transformed = textToTransform
            switch (textCase) {
                case 'none':
                    // Restore original text
                    transformed = originalText || resultText
                    break
                case 'upper':
                    transformed = textToTransform.toUpperCase()
                    break
                case 'lower':
                    transformed = textToTransform.toLowerCase()
                    break
                case 'sentence':
                    transformed = textToTransform.charAt(0).toUpperCase() + textToTransform.slice(1).toLowerCase()
                    break
            }
            setResultText(transformed)
            console.log('[App] handleCaseChange: Text transformed')
        }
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

        console.log('[App] handleFileChange: File selected:', file.name, file.type)

        // Validate file type
        const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/bmp', 'image/webp']
        if (!validTypes.includes(file.type)) {
            setResultText(`Error: Unsupported file type. Please use PNG, JPG, BMP, or WEBP.`)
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
            setResultText('Error: Failed to read file')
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
        await ocrService.terminate()
        setIsProcessing(false)
        setProgress(0)
        setStatusText('')
    }

    const handleCopy = () => {
        console.log('[App] handleCopy: Text copied')
        window.electron?.closeAfterCopy()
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
                onTextChange={setResultText}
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
                onModelsChange={() => setModelsVersion(v => v + 1)}
            />
        </div>
    )
}

export default App

