export const maxDuration = 15;

function extractCoordsFromText(raw) {
  const text = String(raw || '');
  if (!text) return null;
  const variants = [text];
  try { variants.push(decodeURIComponent(text)); } catch (e) {}

  const patterns = [
    /@(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/,
    /!3d(-?\d{1,2}\.\d{4,})!4d(-?\d{1,3}\.\d{4,})/,
    /[?&](?:q|query|ll|center|destination|origin)=(-?\d{1,2}\.\d{4,})(?:%2C|,)(-?\d{1,3}\.\d{4,})/i,
    /\/(?:place|search|dir)\/[^/]*\/(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/i,
    /center=(-?\d{1,2}\.\d{4,})(?:%2C|,)(-?\d{1,3}\.\d{4,})/i,
    /\\u0026center=(-?\d{1,2}\.\d{4,})%2C(-?\d{1,3}\.\d{4,})/i,
    /\[null,null,(-?\d{1,2}\.\d{4,}),(-?\d{1,3}\.\d{4,})\]/,
    /"latitude"\s*:\s*(-?\d{1,2}\.\d{4,})\s*,\s*"longitude"\s*:\s*(-?\d{1,3}\.\d{4,})/i,
    /ll=(-?\d{1,2}\.\d{4,}),(-?\d{1,3}\.\d{4,})/i
  ];

  for (const str of variants) {
    for (const rx of patterns) {
      const m = str.match(rx);
      if (m) {
        const lat = parseFloat(m[1]);
        const lng = parseFloat(m[2]);
        if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
          // Avoid false zero or invalid coordinates
          if (Math.abs(lat) > 0.001 && Math.abs(lng) > 0.001) {
            return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
          }
        }
      }
    }
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const rawUrl = String((req.query && req.query.url) || '').trim();
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
    return res.status(400).json({ ok: false, error: 'URL tidak valid' });
  }

  // 1. Cek langsung dari string URL
  const direct = extractCoordsFromText(rawUrl);
  if (direct) {
    return res.status(200).json({ ok: true, lat: direct.lat, lng: direct.lng, finalUrl: rawUrl });
  }

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7'
  };

  let currentUrl = rawUrl;
  try {
    // 2. Ikuti rantai redirect secara manual (maks 7 hop) agar tidak kelewat header Location
    for (let hop = 0; hop < 7; hop++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      const r = await fetch(currentUrl, { method: 'GET', redirect: 'manual', headers, signal: controller.signal });
      clearTimeout(timer);

      const loc = r.headers.get('location');
      if (loc) {
        const nextUrl = loc.startsWith('http') ? loc : new URL(loc, currentUrl).toString();
        const fromLoc = extractCoordsFromText(nextUrl);
        if (fromLoc) {
          return res.status(200).json({ ok: true, lat: fromLoc.lat, lng: fromLoc.lng, finalUrl: nextUrl });
        }
        currentUrl = nextUrl;
        continue;
      }

      // Tidak ada redirect lagi -> periksa final URL & isi HTML halaman (termasuk og:image staticmap & JSON place)
      const fromFinal = extractCoordsFromText(r.url || currentUrl);
      if (fromFinal) {
        return res.status(200).json({ ok: true, lat: fromFinal.lat, lng: fromFinal.lng, finalUrl: r.url || currentUrl });
      }
      const html = await r.text().catch(() => '');
      const fromBody = extractCoordsFromText(html);
      if (fromBody) {
        return res.status(200).json({ ok: true, lat: fromBody.lat, lng: fromBody.lng, finalUrl: r.url || currentUrl });
      }

      // Cek apakah ada meta refresh / link google.com/maps di dalam body
      const mapHrefMatch = html.match(/https?:\/\/(?:www\.)?google\.com\/maps\/[^"'\s<>]+/i);
      if (mapHrefMatch && mapHrefMatch[0] !== currentUrl) {
        const fromHref = extractCoordsFromText(mapHrefMatch[0]);
        if (fromHref) {
          return res.status(200).json({ ok: true, lat: fromHref.lat, lng: fromHref.lng, finalUrl: mapHrefMatch[0] });
        }
        currentUrl = mapHrefMatch[0].replace(/&amp;/g, '&');
        continue;
      }
      break;
    }

    // 3. Fallback: jika URL berisi nama tempat (/maps/place/NAMA+TEMPAT/), cari via Nominatim (fokus area Jawa Barat / Indonesia)
    const placeMatch = currentUrl.match(/\/maps\/(?:place|search)\/([^/?#]+)/i);
    if (placeMatch && placeMatch[1]) {
      const placeName = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
      if (placeName && placeName.length >= 3) {
        const c2 = new AbortController();
        const t2 = setTimeout(() => c2.abort(), 4500);
        const nomRes = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=id&q=${encodeURIComponent(placeName)}`,
          { headers: { 'User-Agent': 'NextLevelMapsResolver/1.0' }, signal: c2.signal }
        );
        clearTimeout(t2);
        if (nomRes.ok) {
          const arr = await nomRes.json().catch(() => []);
          if (arr && arr[0] && arr[0].lat && arr[0].lon) {
            return res.status(200).json({
              ok: true,
              lat: Number(parseFloat(arr[0].lat).toFixed(6)),
              lng: Number(parseFloat(arr[0].lon).toFixed(6)),
              finalUrl: currentUrl,
              via: 'nominatim'
            });
          }
        }
      }
    }

    return res.status(200).json({ ok: false, finalUrl: currentUrl, error: 'Koordinat tidak ditemukan pada link ini' });
  } catch (err) {
    return res.status(200).json({ ok: false, finalUrl: currentUrl, error: err.message || 'Gagal mengurai link' });
  }
}
