// Endpoint AI Verifikasi SOP Foto Profil Resmi Driver NEXT LEVEL
// Menggunakan GEMINI_API_KEY di Environment Variables Vercel proyek nextlevel-driver

const MODELS = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash'];

function getApiKey() {
  return String(
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GEMINI_KEY ||
    ''
  ).trim();
}

function buildPrompt() {
  return [
    'Kamu adalah pemeriksa SOP Foto Profil Resmi Mitra Driver aplikasi ojek & jastip NEXT LEVEL.',
    'Tugasmu menilai apakah foto yang diunggah LAYAK atau DITOLAK sebagai foto profil resmi driver.',
    '',
    'SYARAT WAJIB LOLOS (SEMUA HARUS TERPENUHI):',
    '1. Foto asli 1 orang manusia (bukan kartun/anime/logo/hewan/motor/benda/pemandangan/screenshot layar, dan bukan foto ramai-ramai lebih dari 1 orang yang fokus).',
    '2. Framing potret resmi menghadap ke depan: kepala, wajah utuh, leher, dan bahu/dada atas terlihat jelas (mirip pasfoto/selfie rapi dari kepala sampai dada; tidak terlalu jauh/kecil, tidak terpotong parah, bukan hanya sebagian wajah).',
    '3. Wajah terlihat jelas dan cukup terang: tidak gelap/siluet, tidak buram parah, TIDAK memakai helm, TIDAK memakai masker penutup mulut/hidung, dan TIDAK memakai kacamata hitam yang menutupi mata (kacamata bening biasa boleh).',
    '4. Berpakaian rapi dan sopan (wajib memakai baju/kaos/kemeja/jaket yang layak; tolak jika bertelanjang dada atau pose tidak sopan/asal-asalan).',
    '',
    'Catatan toleransi: Latar belakang rumah/ruangan/luar ruangan yang wajar BOLEH selama wajah terang dan rapi. Selfie langsung pakai baju polo/kaos/jaket rapi dari kepala sampai dada itu LOLOS.',
    '',
    'Balas HANYA dalam format JSON valid persis seperti ini tanpa markdown:',
    '{"approved": true atau false, "reason": "alasan singkat 1 kalimat bahasa Indonesia yang jelas dan sopan", "tips": "saran singkat perbaikan jika ditolak, atau kosongkan jika lolos"}'
  ].join('\n');
}

async function callGeminiVision(apiKey, model, base64Data, mimeType) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: buildPrompt() },
          {
            inlineData: {
              mimeType: mimeType || 'image/jpeg',
              data: base64Data
            }
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 256,
      responseMimeType: 'application/json'
    }
  };

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '');
    throw new Error(`HTTP ${resp.status}: ${errTxt.slice(0, 180)}`);
  }

  const data = await resp.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  if (!rawText.trim()) throw new Error('Respon AI kosong');

  const cleaned = rawText.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
  const parsed = JSON.parse(cleaned);
  return {
    approved: Boolean(parsed.approved),
    reason: String(parsed.reason || (parsed.approved ? 'Foto sudah sesuai SOP resmi NEXT LEVEL.' : 'Foto belum sesuai SOP resmi.')).trim(),
    tips: String(parsed.tips || '').trim()
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const apiKey = getApiKey();

  if (req.method === 'GET') {
    return res.status(200).json({
      ok: !!apiKey,
      configured: !!apiKey,
      error: apiKey ? '' : 'GEMINI_API_KEY belum dipasang di Environment Variables Vercel proyek nextlevel-driver.'
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!apiKey) {
    return res.status(200).json({
      ok: false,
      configured: false,
      error: 'GEMINI_API_KEY belum dipasang di Environment Variables Vercel proyek nextlevel-driver.'
    });
  }

  try {
    let body = req.body || {};
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { body = {}; }
    }

    let rawImg = String(body.imageBase64 || '').trim();
    let mimeType = String(body.mimeType || 'image/jpeg').trim();

    if (rawImg.startsWith('data:')) {
      const m = rawImg.match(/^data:([^;]+);base64,(.+)$/);
      if (m) {
        mimeType = m[1] || mimeType;
        rawImg = m[2];
      }
    }

    if (!rawImg || rawImg.length < 100) {
      return res.status(400).json({ ok: false, error: 'Data gambar tidak valid atau kosong.' });
    }

    let lastErr = null;
    for (let i = 0; i < MODELS.length; i++) {
      try {
        const result = await callGeminiVision(apiKey, MODELS[i], rawImg, mimeType);
        return res.status(200).json({
          ok: true,
          approved: result.approved,
          reason: result.reason,
          tips: result.tips,
          model: MODELS[i]
        });
      } catch (err) {
        lastErr = err;
      }
    }

    return res.status(500).json({
      ok: false,
      error: 'Gagal memverifikasi foto dengan AI: ' + (lastErr ? lastErr.message : 'Server sibuk')
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'Terjadi kesalahan saat memeriksa foto.'
    });
  }
}
