import { findGroupTarget, mentionedTarget } from '../lib/simple.js'

const handler = async (m, { conn, participants, text }) => {
  const user = mentionedTarget(m, text)
  if (!user) return m.reply('🚩 Menciona a una persona o responde a su mensaje.')
  const member = findGroupTarget(conn, participants, user)
  if (!member) return m.reply('🚩 Esa persona no está en el grupo.')
  const [result] = await conn.groupParticipantsUpdate(m.chat, [member.id || user], 'promote')
  if (String(result?.status) !== '200') return m.reply('🚩 WhatsApp no confirmó el cambio de administrador.')

  await m.reply('🚩 Usuario promovido.')
  await m.react('✅')
}

handler.help = ['promote *@user*']
handler.tags = ['group']
handler.command = ['promote', 'promover']
handler.group = true
handler.admin = true
handler.botAdmin = true
handler.fail = null

export default handler
