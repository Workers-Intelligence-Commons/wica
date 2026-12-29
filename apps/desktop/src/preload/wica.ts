// What the pages of a Wica receive in the application (ADR 0092).

import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS, type WicaRequest } from '../bridge.ts'

const ask = (request: WicaRequest): Promise<unknown> => ipcRenderer.invoke(CHANNELS.wica, request)

contextBridge.exposeInMainWorld('wicaApplication', {
  showSettings: () => void ask({ do: 'show-settings' }),
  computer: () => ask({ do: 'computer' }),
  /** Hears that this computer has just been connected to this Wica. */
  connected: (hear: () => void) => void ipcRenderer.on(CHANNELS.connected, () => hear()),
})
