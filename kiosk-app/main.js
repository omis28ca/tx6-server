const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');
const http = require('http');

const LOCKDOWN_FLAG = '/etc/kiosk-lockdown';
const WIFI_HELPER = '/usr/local/bin/kiosk-wifi-set.sh';
const NODE_APP_HEALTH_URL = 'http://127.0.0.1:3000/health';

app.commandLine.appendSwitch('ozone-platform', 'wayland');
app.commandLine.appendSwitch('enable-features', 'UseOzonePlatform,WaylandWindowDecorations');
app.commandLine.appendSwitch('no-sandbox');
app.disableHardwareAcceleration_ = false;

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    fullscreen: true,
    kiosk: true,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#11151a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile('index.html');
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  app.quit();
});

function isLockedDown() {
  return fs.existsSync(LOCKDOWN_FLAG);
}

function readTemp() {
  try {
    const raw = fs.readFileSync('/sys/class/thermal/thermal_zone0/temp', 'utf8');
    return (parseInt(raw.trim(), 10) / 1000).toFixed(1) + ' C';
  } catch {
    return 'n/a';
  }
}

function readCpuModel() {
  try {
    const raw = fs.readFileSync('/proc/cpuinfo', 'utf8');
    const m = raw.match(/Hardware\s*:\s*(.+)/) || raw.match(/model name\s*:\s*(.+)/);
    return m ? m[1].trim() : os.cpus()[0]?.model || 'unknown';
  } catch {
    return 'unknown';
  }
}

function fmtBytes(n) {
  const gb = n / 1024 / 1024 / 1024;
  return gb.toFixed(2) + ' GB';
}

ipcMain.handle('system-info', async () => {
  return {
    hostname: os.hostname(),
    cpuModel: readCpuModel(),
    cpuCount: os.cpus().length,
    totalMem: fmtBytes(os.totalmem()),
    freeMem: fmtBytes(os.freemem()),
    uptime: Math.floor(os.uptime() / 60) + ' min',
    temp: readTemp(),
    lockdown: isLockedDown(),
  };
});

ipcMain.handle('network-info', async () => {
  const ifaces = os.networkInterfaces();
  const result = {};
  for (const [name, addrs] of Object.entries(ifaces)) {
    if (name === 'lo') continue;
    const v4 = addrs.find((a) => a.family === 'IPv4');
    if (v4) result[name] = { address: v4.address, mac: v4.mac };
  }

  let ssid = null;
  try {
    ssid = await new Promise((resolve) => {
      execFile('iw', ['dev', 'wlan0', 'link'], (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const m = stdout.match(/SSID:\s*(.+)/);
        resolve(m ? m[1].trim() : null);
      });
    });
  } catch {
    ssid = null;
  }

  return { interfaces: result, wifiSsid: ssid };
});

ipcMain.handle('wifi-scan', async () => {
  return new Promise((resolve) => {
    execFile('sudo', ['iw', 'dev', 'wlan0', 'scan'], { maxBuffer: 1024 * 1024 }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      const networks = [];
      const blocks = stdout.split('BSS ');
      for (const block of blocks) {
        const ssidMatch = block.match(/SSID:\s*(.+)/);
        const signalMatch = block.match(/signal:\s*(-?\d+\.\d+)/);
        if (ssidMatch) {
          const ssid = ssidMatch[1].trim();
          if (ssid && !networks.find((n) => n.ssid === ssid)) {
            networks.push({
              ssid,
              signal: signalMatch ? parseFloat(signalMatch[1]) : null,
            });
          }
        }
      }
      networks.sort((a, b) => (b.signal || -999) - (a.signal || -999));
      resolve(networks);
    });
  });
});

ipcMain.handle('wifi-connect', async (_evt, { ssid, password }) => {
  return new Promise((resolve) => {
    const child = execFile('sudo', [WIFI_HELPER, ssid], { timeout: 20000 }, (err, stdout, stderr) => {
      if (err) return resolve({ ok: false, error: stderr || err.message });
      resolve({ ok: true });
    });
    child.stdin.write(password + '\n');
    child.stdin.end();
  });
});

ipcMain.handle('quit-app', async () => {
  app.quit();
});

ipcMain.handle('get-readme', async () => {
  try {
    return fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8');
  } catch {
    return 'README.md not found.';
  }
});

ipcMain.handle('service-info', async () => {
  return new Promise((resolve) => {
    const req = http.get(NODE_APP_HEALTH_URL, { timeout: 2000 }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        try {
          resolve({ up: true, ...JSON.parse(body) });
        } catch {
          resolve({ up: false });
        }
      });
    });
    req.on('error', () => resolve({ up: false }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ up: false });
    });
  });
});
