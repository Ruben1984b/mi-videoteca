const { admin } = require('./_firebase');
const { readFirstBytes } = require('./_http');

module.exports = async (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = m ? m[1].trim() : '';
  if (!token) return res.status(401).json({ error: 'No autorizado' });

  try { await admin.auth().verifyIdToken(token); } catch(e) { return res.status(401).json({ error: 'Token inválido' }); }

  const videoUrl = String(req.query.url || '').trim();
  if (!videoUrl || !/ok\.ru\/(?:video|videoembed)\/(\d+)/.test(videoUrl)) {
    return res.status(400).json({ error: 'URL de OK.RU inválida' });
  }

  try {
    const r = await fetch(videoUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9'
      },
      signal: AbortSignal.timeout(8000)
    });

    const html = await readFirstBytes(r, 1_000_000);
    let directUrl = null;
    let type = null;

    // BUSCAMOS EL JSON DE CALIDADES (videos: [...])
    const qualityMatch = html.match(/"videos":\s*(\[[^\]]+\])/);
    if (qualityMatch) {
      try {
        const videos = JSON.parse(qualityMatch[1].replace(/\\/g, ''));
        // Buscamos 720p, si no hay, 480p, si no, el primero que haya
        const best = videos.find(v => v.name === '720p') || 
                     videos.find(v => v.name === '480p') || 
                     videos.find(v => v.name === '360p') ||
                     videos[0];
        if (best && best.url) {
          directUrl = best.url;
          type = directUrl.includes('.m3u8') ? 'hls' : 'mp4';
        }
      } catch (e) {
        console.warn("Error parseando JSON de calidades:", e.message);
      }
    }

    // FALLBACK: Si no encontramos el JSON, usamos las expresiones regulares
    if (!directUrl) {
      const hlsMatch = html.match(/"hlsUrl":"([^"]+)"/) || html.match(/(https:\/\/[^"]+\.m3u8[^"]*)/);
      const mp4Match = html.match(/"videoUrl":"([^"]+)"/) || html.match(/(https:\/\/[^"]+\.mp4[^"]*)/);
      
      if (hlsMatch) { directUrl = hlsMatch[1].replace(/\\/g, ''); type = 'hls'; }
      else if (mp4Match) { directUrl = mp4Match[1].replace(/\\/g, ''); type = 'mp4'; }
    }

    if (!directUrl) {
      return res.status(404).json({ error: 'No se pudo extraer el enlace de vídeo' });
    }

    return res.status(200).json({ url: directUrl, type });

  } catch (e) {
    console.error('okru-stream:', e.message);
    return res.status(500).json({ error: 'Error al conectar con OK.RU' });
  }
};