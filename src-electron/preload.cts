import { contextBridge, ipcRenderer } from 'electron';
import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

contextBridge.exposeInMainWorld('caldiyNimiHost', {
  getConnection: () => ipcRenderer.invoke('caldiy:get-connection'),
  getReconnectHint: () => ipcRenderer.invoke('caldiy:get-reconnect-hint'),
  testConnection: (input: { serverUrl: string; apiKey: string }) =>
    ipcRenderer.invoke('caldiy:test-connection', input),
  saveConnection: (input: { serverUrl: string; apiKey: string; label?: string }) =>
    ipcRenderer.invoke('caldiy:save-connection', input),
  disconnect: () => ipcRenderer.invoke('caldiy:disconnect'),
});
