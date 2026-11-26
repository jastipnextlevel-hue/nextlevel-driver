export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const rawUrl = String((req.query && req.query.url) || '').trim();
  if (!rawUrl) {
    return res.status(400).json({ ok: false, error: 'Parameter url wajib diisi' });
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl.startsWith('http') ? rawUrl : 'https://' + rawUrl);
  } catch (e) {
    return res.status(400).json({ ok: false, error: 'URL tidak valid' });
  }

  const host = parsedUrl.hostname.toLowerCase();
  const allowed =
    host === 'maps.app.goo.gl' ||
    host === 'goo.gl' ||
    host === 'g.page' ||
    host === 'maps.google.com' ||
    host === 'www.google.com' ||
    host === 'google.com' ||
    host.endsWith('.google.com') ||
    host.endsWith('.google.co.id');

  if (!allowed) {
    return res.status(400).json({ ok: false, error: 'Hanya mendukung link Google Maps' });
  }

  function extractCoords(text) {
    if (!text) return null;
    let decoded = String(text);
    try { decoded = decodeURIComponent(decoded); } catch (e) {}
    const patterns = [
      /@(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/,
      /[?&](?:q|query|ll|destination|origin|center)=(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/i,
      /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
      /\/dir\/[^/]*\/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/i,
      /\/place\/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/i,
      /\[null,null,(-?\d+\.\d+),(-?\d+\.\d+)\]/,
      /(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/
    ];
    for (const pat of patterns) {
      const m = decoded.match(pat);
      if (m) {
        const lat = parseFloat(m[1]);
        const lng = parseFloat(m[2]);
        if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
          return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
        }
      }
    }
    return null;
  }

  const direct = extractCoords(parsedUrl.toString());
  if (direct) {
    return res.status(200).json({ ok: true, lat: direct.lat, lng: direct.lng, resolvedUrl: parsedUrl.toString() });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    const resp = await fetch(parsedUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8'
      }
    });
    clearTimeout(timer);

    const finalUrl = resp.url || parsedUrl.toString();
    let coords = extractCoords(finalUrl);

    if (!coords) {
      const html = await resp.text();
      coords = extractCoords(html);
    }

    if (coords) {
      return res.status(200).json({ ok: true, lat: coords.lat, lng: coords.lng, resolvedUrl: finalUrl });
    }
    return res.status(200).json({ ok: false, resolvedUrl: finalUrl, error: 'Koordinat tidak ditemukan di link' });
  } catch (err) {
    return res.status(502).json({ ok: false, error: 'Gagal mengurai link Google Maps' });
  }
}
