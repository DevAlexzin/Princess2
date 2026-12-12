const handler = async (m, { conn, participants, text }) => {
  const botIds = [conn.user.id, conn.user.jid, conn.user.lid]
    .filter(Boolean).map(jid => conn.decodeJid(jid))
  const mentions = new Set()
  for (const participant of participants) {
    const ids = [participant.id, participant.jid, participant.lid]
      .filter(Boolean).map(jid => conn.decodeJid(jid))
    if (ids.some(jid => botIds.includes(jid))) continue
    const target = ids.find(jid => /^\d+@(lid|s\.whatsapp\.net)$/.test(jid))
    if (target) mentions.add(target)
  }
  if (!mentions.size) return m.reply('No encontré integrantes para etiquetar.')

  const list = [...mentions].map(jid => `• @${jid.split('@')[0]}`).join('\n')
  const title = text?.trim() || 'Atención, grupo'
  await conn.sendMessage(m.chat, {
    text: `📢 *${title}*\n\n${list}`,
    mentions: [...mentions]
  }, { quoted: m })
}

handler.help = ['todos [mensaje]']
handler.tags = ['group']
handler.command = ['todos']
handler.group = true
handler.admin = true

export default handler
