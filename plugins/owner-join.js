const linkRegex = /chat\.whatsapp\.com\/([0-9A-Za-z]{20,24})(?:\s+([0-9]{1,3})(?!\d))?/i
const groupJidPattern = /^\d+(?:-\d+)?@g\.us$/
const dayInMilliseconds = 24 * 60 * 60 * 1000

const handler = async (m, { conn, text, isOwner }) => {
    if (!text) return m.reply('🚩 Ingresa el enlace del Grupo.')
    const [, code, days] = text.match(linkRegex) || []
    if (!code) return m.reply('🚩 Enlace inválido.')

    let groupJid = await conn.groupAcceptInvite(code)
    if (!groupJidPattern.test(groupJid ?? '')) {
        try {
            const { id } = await conn.groupGetInviteInfo(code)
            if (groupJidPattern.test(id ?? '')) {
                const groups = await conn.groupFetchAllParticipating()
                if (Object.hasOwn(groups, id)) groupJid = id
            }
        } catch (error) {
            console.warn('No se pudo confirmar la entrada al grupo:', error.message)
        }
    }

    if (!groupJidPattern.test(groupJid ?? '')) {
        return m.reply('🚩 No pude confirmar que me uní al grupo. Si requiere aprobación, revisa las solicitudes de ingreso.')
    }

    const duration = isOwner ? Math.max(1, Number(days ?? 1)) : 3
    const chats = global.db.data.chats
    chats[groupJid] ??= {}
    chats[groupJid].expired = Date.now() + duration * dayInMilliseconds
    await m.reply(`🚩 Me uní correctamente al Grupo *${groupJid}*. Duración: *${duration} ${duration === 1 ? 'día' : 'días'}*.`)

    const video = 'https://telegra.ph/file/4fa3f65b6698517cd8dcf.mp4'
    await conn.sendMessage(groupJid, {
        video: { url: video },
        gifPlayback: true,
        caption: 'Ya llego el mejor Bot de todo WhatsApp.',
        mentions: [m.sender]
    }, { quoted: estilo })
}

handler.help = ['join *<link> <días>*']
handler.tags = ['owner']
handler.command = ['join', 'entrar']
handler.owner = true

export default handler
