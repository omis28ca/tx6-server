function tick() {
  document.getElementById('clock').textContent = new Date().toLocaleString();
}
setInterval(tick, 1000);
tick();

async function refreshInfo() {
  const sys = await window.kiosk.getSystemInfo();
  document.getElementById('hostname').textContent = sys.hostname;
  document.getElementById('cpu').textContent = sys.cpuModel;
  document.getElementById('cores').textContent = sys.cpuCount;
  document.getElementById('mem').textContent = `${sys.freeMem} free / ${sys.totalMem}`;
  document.getElementById('temp').textContent = sys.temp;
  document.getElementById('uptime').textContent = sys.uptime;

  const exitBtn = document.getElementById('exit-btn');
  exitBtn.style.display = sys.lockdown ? 'none' : 'inline-block';

  const net = await window.kiosk.getNetworkInfo();
  const eth = net.interfaces['end0'] || net.interfaces['eth0'];
  document.getElementById('eth').textContent = eth ? eth.address : 'not connected';

  const wifi = net.interfaces['wlan0'];
  document.getElementById('wifi-ssid').textContent = net.wifiSsid || 'not connected';
  document.getElementById('wifi-ip').textContent = wifi ? wifi.address : '-';

  const svc = await window.kiosk.getServiceInfo();
  const statusEl = document.getElementById('svc-status');
  if (svc.up) {
    statusEl.innerHTML = '<span class="dot up"></span>running';
    document.getElementById('svc-name').textContent = svc.name || '-';
    document.getElementById('svc-uptime').textContent = svc.uptimeSeconds != null ? `${svc.uptimeSeconds}s` : '-';
    document.getElementById('svc-pid').textContent = svc.pid ?? '-';
  } else {
    statusEl.innerHTML = '<span class="dot down"></span>down';
    document.getElementById('svc-name').textContent = '-';
    document.getElementById('svc-uptime').textContent = '-';
    document.getElementById('svc-pid').textContent = '-';
  }
}

refreshInfo();
setInterval(refreshInfo, 10000);

document.getElementById('exit-btn').addEventListener('click', () => {
  window.kiosk.quitApp();
});

const readmeOverlay = document.getElementById('readme-overlay');
document.getElementById('readme-btn').addEventListener('click', async () => {
  readmeOverlay.classList.add('show');
  const content = document.getElementById('readme-content');
  content.textContent = 'Loading...';
  content.textContent = await window.kiosk.getReadme();
});
document.getElementById('close-readme-btn').addEventListener('click', () => {
  readmeOverlay.classList.remove('show');
});

const overlay = document.getElementById('overlay');
const netList = document.getElementById('net-list');
const pwRow = document.getElementById('pw-row');
const pwInput = document.getElementById('pw-input');
const statusMsg = document.getElementById('status-msg');
let selectedSsid = null;

async function doScan() {
  netList.textContent = 'Scanning...';
  pwRow.style.display = 'none';
  statusMsg.textContent = '';
  statusMsg.className = '';
  selectedSsid = null;
  const networks = await window.kiosk.scanWifi();
  netList.innerHTML = '';
  if (!networks.length) {
    netList.textContent = 'No networks found.';
    return;
  }
  for (const n of networks) {
    const el = document.createElement('div');
    el.className = 'net-item';
    el.innerHTML = `<span>${n.ssid}</span><span>${n.signal ?? ''} dBm</span>`;
    el.addEventListener('click', () => {
      document.querySelectorAll('.net-item').forEach((x) => x.classList.remove('selected'));
      el.classList.add('selected');
      selectedSsid = n.ssid;
      pwRow.style.display = 'flex';
      pwInput.value = '';
      pwInput.focus();
    });
    netList.appendChild(el);
  }
}

document.getElementById('settings-btn').addEventListener('click', () => {
  overlay.classList.add('show');
  doScan();
});
document.getElementById('close-modal-btn').addEventListener('click', () => {
  overlay.classList.remove('show');
});
document.getElementById('rescan-btn').addEventListener('click', doScan);

document.getElementById('connect-btn').addEventListener('click', async () => {
  if (!selectedSsid) return;
  statusMsg.textContent = 'Connecting...';
  statusMsg.className = '';
  const res = await window.kiosk.connectWifi(selectedSsid, pwInput.value);
  if (res.ok) {
    statusMsg.textContent = `Connected to ${selectedSsid}`;
    statusMsg.className = 'ok';
    setTimeout(refreshInfo, 3000);
  } else {
    statusMsg.textContent = `Failed: ${res.error || 'unknown error'}`;
    statusMsg.className = 'err';
  }
});
