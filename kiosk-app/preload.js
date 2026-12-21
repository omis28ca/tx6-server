const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kiosk', {
  getSystemInfo: () => ipcRenderer.invoke('system-info'),
  getNetworkInfo: () => ipcRenderer.invoke('network-info'),
  getServiceInfo: () => ipcRenderer.invoke('service-info'),
  getReadme: () => ipcRenderer.invoke('get-readme'),
  scanWifi: () => ipcRenderer.invoke('wifi-scan'),
  connectWifi: (ssid, password) => ipcRenderer.invoke('wifi-connect', { ssid, password }),
  quitApp: () => ipcRenderer.invoke('quit-app'),
});
