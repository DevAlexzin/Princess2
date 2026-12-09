const name = 'Alex'
const number = '51924537931'

const handler = async (m, { conn }) => {
    const vcard = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `N:;${name};;;`,
        `FN:${name}`,
        `TEL;TYPE=CELL;waid=${number}:+${number}`,
        'END:VCARD'
    ].join('\r\n')

    await conn.sendMessage(m.chat, {
        contacts: { displayName: name, contacts: [{ vcard }] }
    }, { quoted: m })
}

handler.help = ['owner']
handler.tags = ['main']
handler.command = ['owner', 'creator', 'creador', 'dueño']

export default handler
