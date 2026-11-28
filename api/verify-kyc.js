// Endpoint AI Gemini Seleksi Berkas KYC Driver NEXT LEVEL
// Memeriksa: 1) Video Wajah Kedip 2x, 2) Selfie Pegang KTP di Bawah Dagu (dengan toleransi teks KTP), 3) Foto KTP Asli (+ Ekstrak Teks Otomatis)
export const maxDuration = 60;

const MODELS = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash'];

function getApiKey() {
  return String(
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GEMINI_KEY ||
    ''
  ).trim();
}

function buildKycPrompt(type) {
  if (type === 'video') {
    return [
      'Kamu adalah pemeriksa AI KYC Pendaftaran Mitra Driver aplikasi NEXT LEVEL.',
      'Tugasmu menilai VIDEO PENDEK verifikasi wajah calon driver (durasi ~3-6 detik).',
      '',
      'SYARAT WAJIB LOLOS:',
      '1. Menampilkan wajah 1 orang manusia asli secara langsung/hidup (bukan foto diam, bukan rekaman layar HP lain, bukan kartun/benda).',
      '2. Wajah terlihat jelas dan pencahayaan cukup terang (tidak gelap total atau buram parah).',
      '3. TIDAK memakai masker penutup mulut/hidung, TIDAK memakai helm, TIDAK memakai topi yang menutupi wajah, dan TIDAK memakai kacamata hitam (kacamata bening biasa boleh jika mata terlihat jelas).',
      '4. Terlihat melakukan gerakan BERKEDIP MATA minimal 2 kali dengan jelas selama video berlangsung.',
      '',
      'Balas HANYA dalam format JSON valid tanpa markdown:',
      '{"approved": true atau false, "blinkDetected": angka_perkiraan_kedipan, "reason": "alasan singkat 1 kalimat bahasa Indonesia yang sopan dan jelas", "tips": "saran perbaikan singkat jika ditolak, atau kosongkan jika lolos"}'
    ].join('\n');
  }

  if (type === 'selfie_ktp') {
    return [
      'Kamu adalah pemeriksa AI KYC Pendaftaran Mitra Driver aplikasi NEXT LEVEL.',
      'Tugasmu menilai FOTO SELFIE PEGANG KTP DI BAWAH DAGU calon driver.',
      '',
      'SYARAT WAJIB LOLOS:',
      '1. Menampilkan 1 orang manusia asli dengan wajah terlihat jelas dan cukup terang (tidak gelap parah/siluet).',
      '2. Wajah TIDAK memakai masker penutup mulut/hidung, TIDAK memakai helm, dan TIDAK memakai kacamata hitam.',
      '3. Orang tersebut benar-benar terlihat memegang kartu identitas (KTP/e-KTP) di dekat/bawah dagu atau dada atas dengan tangannya.',
      '',
      'ATURAN TOLERANSI PENTING (WAJIB DIPATUHI):',
      '- Karena keterbatasan kamera depan HP, teks/tulisan kecil di kartu KTP pada foto selfie ini BOLEH agak buram atau tidak terbaca detail!',
      '- JANGAN menolak hanya karena teks KTP di foto selfie kurang tajam. Yang penting wajah driver jelas dan memang terlihat nyata memegang kartu KTP sebagai bukti kepemilikan.',
      '',
      'Balas HANYA dalam format JSON valid tanpa markdown:',
      '{"approved": true atau false, "reason": "alasan singkat 1 kalimat bahasa Indonesia yang sopan dan jelas", "tips": "saran perbaikan singkat jika ditolak, atau kosongkan jika lolos"}'
    ].join('\n');
  }

  // type === 'ktp'
  return [
    'Kamu adalah pemeriksa AI KYC Pendaftaran Mitra Driver aplikasi NEXT LEVEL.',
    'Tugasmu menilai FOTO KTP ASLI (e-KTP Indonesia) sekaligus mengekstrak data teksnya.',
    '',
    'SYARAT WAJIB LOLOS:',
    '1. Foto benar-benar menampilkan kartu e-KTP Indonesia asli (bukan objek lain, bukan wajah saja, bukan kertas kosong, bukan fotokopi buram total).',
    '2. Foto cukup terang, tidak silau parah, kartu KTP tidak terpotong parah, dan data utama (NIK, Nama, Alamat/Kecamatan) bisa dibaca.',
    '',
    'Balas HANYA dalam format JSON valid tanpa markdown:',
    '{"approved": true atau false, "reason": "alasan singkat 1 kalimat bahasa Indonesia yang jelas", "tips": "saran perbaikan singkat jika ditolak, atau kosongkan jika lolos", "ktpExtracted": {"nik": "16 digit angka atau kosong", "nama": "NAMA KAPITAL", "ttl": "TEMPAT, DD-MM-YYYY", "alamat": "ALAMAT JALAN/KP", "rtRw": "000/000", "kelDesa": "KELURAHAN/DESA", "kecamatan": "KECAMATAN", "kabKota": "KABUPATEN/KOTA"}}'
  ].join('\n');
}

async function callGeminiKyc(apiKey, model, type, base64Data, mimeType) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: buildKycPrompt(type) },
          {
            inlineData: {
              mimeType: mimeType || (type === 'video' ? 'video/webm' : 'image/jpeg'),
              data: base64Data
            }
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 512,
      responseMimeType: 'application/json'
    }
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), type === 'video' ? 42000 : 24000);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(body)
    });
    clearTimeout(timer);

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
      blinkDetected: parsed.blinkDetected !== undefined ? Number(parsed.blinkDetected) : null,
      reason: String(parsed.reason || (parsed.approved ? 'Berkas lolos seleksi AI NEXT LEVEL.' : 'Berkas belum memenuhi syarat SOP KYC.')).trim(),
      tips: String(parsed.tips || '').trim(),
      ktpExtracted: (parsed.ktpExtracted && typeof parsed.ktpExtracted === 'object') ? parsed.ktpExtracted : null
    };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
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
      types: ['video', 'selfie_ktp', 'ktp'],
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

    const type = String(body.type || '').trim().toLowerCase();
    if (!['video', 'selfie_ktp', 'ktp'].includes(type)) {
      return res.status(400).json({ ok: false, error: 'Tipe KYC harus video, selfie_ktp, atau ktp.' });
    }

    let rawData = String(body.dataBase64 || '').trim();
    let mimeType = String(body.mimeType || (type === 'video' ? 'video/webm' : 'image/jpeg')).trim();

    if (rawData.startsWith('data:')) {
      const m = rawData.match(/^data:([^;]+);base64,(.+)$/);
      if (m) {
        mimeType = m[1] || mimeType;
        rawData = m[2];
      }
    }
    // Strip codec params like ";codecs=vp8" which Gemini inlineData rejects
    if (mimeType.includes(';')) {
      mimeType = mimeType.split(';')[0].trim();
    }

    if (!rawData || rawData.length < 100) {
      return res.status(400).json({ ok: false, error: 'Data media tidak valid atau kosong.' });
    }

    let lastErr = null;
    for (let i = 0; i < MODELS.length; i++) {
      try {
        const result = await callGeminiKyc(apiKey, MODELS[i], type, rawData, mimeType);
        return res.status(200).json({
          ok: true,
          type,
          approved: result.approved,
          blinkDetected: result.blinkDetected,
          reason: result.reason,
          tips: result.tips,
          ktpExtracted: result.ktpExtracted,
          model: MODELS[i]
        });
      } catch (err) {
        lastErr = err;
      }
    }

    return res.status(500).json({
      ok: false,
      error: 'Gagal memeriksa berkas KYC dengan AI: ' + (lastErr ? lastErr.message : 'Server sedang sibuk')
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'Terjadi kesalahan saat verifikasi AI KYC.'
    });
  }
}
