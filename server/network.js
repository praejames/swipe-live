const os = require('os');
const QRCode = require('qrcode');

function getLocalIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family !== 'IPv4' || info.internal) continue;
      // Prioritize typical Wi-Fi / hotspot subnets (192.168.*, 172.20.*, 10.*)
      let priority = 3;
      if (/^192\.168\./.test(info.address)) priority = 1;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(info.address)) priority = 1;
      else if (/^10\./.test(info.address)) priority = 2;

      if (/en0|wlan|wi-fi|wifi|ap/i.test(name)) priority -= 0.5;
      candidates.push({ name, address: info.address, priority });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates;
}

async function getConnectionInfo(port) {
  const addresses = getLocalIPv4Addresses();
  const urls = addresses.map((a) => ({
    name: a.name,
    ip: a.address,
    url: `http://${a.address}:${port}/play.html`,
  }));

  const primaryUrl = urls.length > 0 ? urls[0].url : `http://localhost:${port}/play.html`;
  let qrDataUrl = '';
  try {
    qrDataUrl = await QRCode.toDataURL(primaryUrl, {
      margin: 1,
      width: 360,
      color: {
        dark: '#1A1815',
        light: '#FFFFFF',
      },
    });
  } catch (_) {
    qrDataUrl = '';
  }

  return {
    port,
    urls,
    primaryUrl,
    qrDataUrl,
  };
}

module.exports = { getLocalIPv4Addresses, getConnectionInfo };
