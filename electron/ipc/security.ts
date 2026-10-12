export type IpcCapability = 'main' | 'overlay'

export interface IpcSenderContext {
    senderId: number
    senderFrameId: number
    mainFrameId: number
    mainWindowSenderId: number | null
    overlaySenderIds: ReadonlySet<number>
}

export function canUseIpc(capability: IpcCapability, context: IpcSenderContext): boolean {
    if (context.senderFrameId !== context.mainFrameId) return false
    if (capability === 'main') return context.senderId === context.mainWindowSenderId
    return context.overlaySenderIds.has(context.senderId)
}
