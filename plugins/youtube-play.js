import yts from 'yt-search'
import axios from 'axios'

const formats = ['audio', 'mp3', 'mp4', 'mp3doc', 'mp4doc']
const maxFileSize = 100 * 1024 * 1024

const apiTimeout = 300_000
const apiKey = process.env.PLAY_MEDIA_API_KEY || process.env.API_KEY || 'sk_a5ada4c2-572d-47eb-b862-e019dfb58539'

async function downloadMedia(url, format) {
  const apiBase = new URL(process.env.PLAY_MEDIA_API_URL || process.env.API_BASE || 'https://api.orbitxspace.com')
  const headers = { Accept: 'application/json', apikey: apiKey }
  const body = format === 'mp3'
    ? { url, type: 'audio' }
    : { url, type: 'video', quality: '360' }
  const options = { headers, timeout: apiTimeout, maxRedirects: 0 }

  async function requestMedia(path, payload) {
    const { data } = await axios.post(new URL(path, apiBase).href, payload, options)
    if (!(data?.status === true || data?.status === 'true' || data?.ok === true || data?.success === true)) {
      throw new Error('La API de OrbitX rechazó la solicitud')
    }

    const result = data.result || data.data || data
    const media = result.media
    const links = typeof media === 'string'
      ? [media]
      : [media?.direct, media?.dl_download, media?.dl_inline, media?.url, media?.download, result.url, result.download]
    return links.filter(link => typeof link === 'string' && link.trim())
  }

  let candidates = await requestMedia('/youtube', body)
  if (!candidates.length) {
    const payload = format === 'mp3' ? { ...body, format: 'mp3' } : body
    candidates = await requestMedia('/youtube/resolve', payload)
  }

  let lastError = new Error('OrbitX no devolvió un enlace de descarga')
  for (const candidate of new Set(candidates)) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue

    try {
      const fileUrl = new URL(candidate, apiBase)
      if (!['http:', 'https:'].includes(fileUrl.protocol)) continue

      const isApi = fileUrl.origin === apiBase.origin
      const file = await axios.get(fileUrl.href, {
        headers: isApi ? { apikey: apiKey } : undefined,
        beforeRedirect: isApi ? options => {
          const origin = new URL(options.href).origin
          if (origin !== apiBase.origin) delete options.headers.apikey
        } : undefined,
        responseType: 'arraybuffer',
        maxContentLength: maxFileSize,
        timeout: apiTimeout
      })

      const contentType = file.headers['content-type']?.split(';')[0].trim().toLowerCase()
      const expectedType = format === 'mp3' ? 'audio/' : 'video/'
      if (!file.data.byteLength || (contentType && contentType !== 'application/octet-stream' &&
          !contentType.startsWith(expectedType))) {
        throw new Error('El enlace no devolvió el archivo multimedia solicitado')
      }
      return Buffer.from(file.data)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

const handler = async (m, { conn, usedPrefix, command, text }) => {
  const input = text.trim()
  const firstWord = input.split(/\s+/, 1)[0].toLowerCase()
  const feature = formats.includes(firstWord) ? firstWord : 'mp3'
  const query = formats.includes(firstWord) ? input.slice(firstWord.length).trim() : input

  if (!query) {
    return conn.reply(m.chat, `Ingresa el título de un video o canción. Ejemplo: *${usedPrefix}${command} mp3 título*\nFormatos: audio, mp3, mp3doc, mp4 y mp4doc.`, m, global.rcanal)
  }

  await m.react('🕓')

  try {
    const vid = (await yts(query)).videos?.[0]
    if (!vid?.videoId) {
      await m.react('✖️')
      return conn.reply(m.chat, 'No encontré resultados en YouTube para esa búsqueda.', m, global.rcanal)
    }

    const url = `https://youtu.be/${vid.videoId}`
    const format = feature.startsWith('mp4') ? 'mp4' : 'mp3'
    const mimetype = format === 'mp3' ? 'audio/mpeg' : 'video/mp4'
    const type = feature.endsWith('doc') ? 'document' : format === 'mp3' ? 'audio' : 'video'
    const file = await downloadMedia(url, format)
    const summary = `*${vid.title}*\nDuración: ${vid.timestamp || 'Desconocida'}\n${url}`

    if (vid.thumbnail) {
      try {
        await conn.sendFile(m.chat, vid.thumbnail, 'thumbnail.jpg', summary, m, false, global.rcanal)
      } catch {
        // El archivo multimedia se envía aunque falle la miniatura.
      }
    }

    await conn.sendMessage(m.chat, {
      [type]: file,
      mimetype,
      fileName: `${vid.title || vid.videoId}.${format}`
    }, { quoted: m })
  } catch (error) {
    console.error('[PLAY] Falló la descarga o el envío:', error.code || error.response?.status || error.name)
    await m.react('✖️')
    return conn.reply(m.chat, 'No pude descargar o enviar el archivo de YouTube. Prueba con otro título.', m, global.rcanal)
  }

  await m.react('✅')
}

handler.help = ['play *[formato] <búsqueda>*']
handler.tags = ['downloader']
handler.command = ['play', 'plau']
handler.register = true

export default handler
