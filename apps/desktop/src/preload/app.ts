// What the pages of the application receive: one way to ask, and what to show.

import { contextBridge, ipcRenderer } from 'electron'
import { type AppRequest, type AppState, CHANNELS, type Done } from '../bridge.ts'

const application = {
  ask: (request: AppRequest) => ipcRenderer.invoke(CHANNELS.app, request) as Promise<Done>,
  state: () => ipcRenderer.invoke(CHANNELS.state) as Promise<AppState>,
  changed: (hear: (state: AppState) => void) =>
    void ipcRenderer.on(CHANNELS.changed, (_event, state: AppState) => hear(state)),
  /** Hears that the window was just put in front of the person. */
  shown: (hear: () => void) => void ipcRenderer.on(CHANNELS.shown, () => hear()),
}
export type Application = typeof application

contextBridge.exposeInMainWorld('application', application)
