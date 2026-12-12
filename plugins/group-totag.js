const handler = async (m, { conn, text, participants, usedPrefix, command }) => {
    const mentions = participants.map(user => user.id).filter(id => id !== conn.user.jid)
    const message = text?.trim() || (command === 'todos' && !m.quoted ? '📢 Atención, grupo.' : '')

    if (message) {
        return conn.sendMessage(m.chat, { text: message, mentions }, { quoted: m.quoted?.fakeObj ?? m })
    }

    if (m.quoted) {
        return conn.sendMessage(m.chat, { forward: m.quoted.fakeObj, mentions })
    }

    return m.reply(`🚩 Escribe un mensaje o responde a uno. Ejemplo: *${usedPrefix}${command} llenen*`)
}

handler.help = ['tag <mensaje>', 'n <mensaje>', 'todos [mensaje]']
handler.tags = ['group']
handler.command = /^(totag|tag|n|todos)$/i

handler.admin = true
handler.group = true

export default handler
