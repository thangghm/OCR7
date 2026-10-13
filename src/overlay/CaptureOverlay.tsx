/**
 * CaptureOverlay Component
 * 
 * Fullscreen overlay for screen region selection.
 * Features:
 * - Dark tinted background
 * - Rectangle selection with mouse drag
 * - Coordinates display
 * - ESC to cancel, mouse release to confirm
 * - Multi-monitor support: sends the stable display and capture session identity
 */

import { useState, useEffect, useCallback, useRef } from 'react'

interface SelectionRect {
    startX: number
    startY: number
    endX: number
    endY: number
}

function getCaptureContext(): { sessionId: string; displayId: string } {
    const params = new URLSearchParams(window.location.search)
    return {
        sessionId: params.get('sessionId') || '',
        displayId: params.get('displayId') || '',
    }
}

export function CaptureOverlay() {
    const [isSelecting, setIsSelecting] = useState(false)
    const [selection, setSelection] = useState<SelectionRect | null>(null)
    const [mousePos, setMousePos] = useState({ x: 0, y: 0 })
    const [captureContext] = useState(getCaptureContext)
    const overlayRef = useRef<HTMLDivElement>(null)

    // Calculate normalized rectangle (positive width/height)
    const getNormalizedRect = useCallback(() => {
        if (!selection) return null
        const x = Math.min(selection.startX, selection.endX)
        const y = Math.min(selection.startY, selection.endY)
        const width = Math.abs(selection.endX - selection.startX)
        const height = Math.abs(selection.endY - selection.startY)
        return { x, y, width, height }
    }, [selection])

    // Handle mouse down - start selection
    const handleMouseDown = (e: React.MouseEvent) => {
        setIsSelecting(true)
        setSelection({
            startX: e.clientX,
            startY: e.clientY,
            endX: e.clientX,
            endY: e.clientY
        })
    }

    // Handle mouse move - update selection and crosshair position
    const handleMouseMove = (e: React.MouseEvent) => {
        // Always update cursor position for crosshair
        setMousePos({ x: e.clientX, y: e.clientY })

        if (!isSelecting || !selection) return
        setSelection(prev => prev ? {
            ...prev,
            endX: e.clientX,
            endY: e.clientY
        } : null)
    }

    // Handle mouse up - complete selection
    const handleMouseUp = () => {
        if (!isSelecting) return
        setIsSelecting(false)

        const rect = getNormalizedRect()
        if (rect && rect.width > 10 && rect.height > 10) {
            window.electron?.capture?.selectRegion({
                ...captureContext,
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
            })
        } else {
            window.electron?.capture?.cancel(captureContext.sessionId)
        }
    }

    // Handle keyboard events
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                window.electron?.capture?.cancel(captureContext.sessionId)
            }
        }

        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [captureContext.sessionId])

    const rect = getNormalizedRect()

    return (
        <div
            ref={overlayRef}
            className="capture-overlay"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
        >
            {/* Instruction text */}
            {!selection && (
                <div className="capture-instructions">
                    <span>Drag to select region</span>
                    <span className="capture-hint">Press ESC to cancel</span>
                </div>
            )}

            {/* Selection rectangle */}
            {rect && rect.width > 0 && rect.height > 0 && (
                <>
                    {/* Dark overlay with cutout */}
                    <div className="capture-mask">
                        <div className="mask-top" style={{ height: rect.y }} />
                        <div className="mask-middle" style={{ height: rect.height }}>
                            <div className="mask-left" style={{ width: rect.x }} />
                            <div
                                className="selection-box"
                                style={{
                                    width: rect.width,
                                    height: rect.height
                                }}
                            >
                                {/* Corner handles */}
                                <div className="corner top-left" />
                                <div className="corner top-right" />
                                <div className="corner bottom-left" />
                                <div className="corner bottom-right" />
                            </div>
                            <div className="mask-right" />
                        </div>
                        <div className="mask-bottom" />
                    </div>

                    {/* Coordinates display */}
                    <div
                        className="capture-coords"
                        style={{
                            left: rect.x,
                            top: rect.y > 30 ? rect.y - 28 : rect.y + rect.height + 4
                        }}
                    >
                        {rect.width} × {rect.height}
                    </div>
                </>
            )}

            {/* Custom crosshair cursor */}
            <div className="crosshair">
                <div className="crosshair-h" style={{ top: mousePos.y }} />
                <div className="crosshair-v" style={{ left: mousePos.x }} />
                <div className="crosshair-center" style={{ left: mousePos.x, top: mousePos.y }} />
            </div>
        </div>
    )
}
