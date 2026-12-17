const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pdfForWorkAPI', {
  isDesktop: true,
  signalReady: () => ipcRenderer.invoke('renderer-ready'),
  openPdfDialog: (options) => ipcRenderer.invoke('dialog-open-pdfs', options),
  openImageDialog: () => ipcRenderer.invoke('dialog-open-image'),
  saveFileDialog: (payload) => ipcRenderer.invoke('dialog-save-file', payload),
  writeDirectFile: (payload) => ipcRenderer.invoke('write-direct-file', payload),
  readSystemFont: (key) => ipcRenderer.invoke('read-system-font', key),
  detectLocalModels: () => ipcRenderer.invoke('ai-detect-local-models'),
  downloadLocalModelPack: () => ipcRenderer.invoke('ai-download-model-pack'),
  importLocalOnnxDialog: () => ipcRenderer.invoke('ai-import-onnx-dialog'),
  removeLocalModels: () => ipcRenderer.invoke('ai-remove-models'),
  showNotification: (title, body) => ipcRenderer.send('show-notification', { title, body }),
  isSystemOnline: () => ipcRenderer.invoke('is-system-online'),
  getAdminOfflineStatus: () => ipcRenderer.invoke('admin-get-offline-status'),
  adminOfflineLogin: (payload) => ipcRenderer.invoke('admin-offline-login', payload),
  adminImportLicenseDialog: () => ipcRenderer.invoke('admin-import-license-dialog'),
  adminOfflineLogout: () => ipcRenderer.invoke('admin-offline-logout'),
  onOpenExternalPdf: (cb) => ipcRenderer.on('open-external-pdf', (_e, payload) => cb(payload)),
  onMenuCommand: (cb) => ipcRenderer.on('menu-command', (_e, cmd) => cb(cmd)),
});
