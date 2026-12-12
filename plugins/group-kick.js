const handler = async (m, { conn, participants, bot }) => {
  const mention = m.mentionedJid?.[0]
  const user = mention || m.quoted?.sender
  if (!user) return m.reply('🚩 Menciona al usuario que deseas eliminar.')

  const normalize = jid => jid && conn.decodeJid(jid)
  const target = normalize(user)
  const member = participants.find(participant =>
    [participant.id, participant.jid].some(jid => jid && normalize(jid) === target)
  )
  const botIds = [conn.user.id, conn.user.jid, conn.user.lid, bot?.id, bot?.jid]
    .filter(Boolean).map(normalize)
  if ((!mention && m.quoted?.fromMe) ||
      [target, normalize(member?.id), normalize(member?.jid)].some(jid => jid && botIds.includes(jid))) {
    return m.reply('🚩 No puedo expulsarme del grupo.')
  }
  if (!member) return m.reply('🚩 Esa persona no está en el grupo.')

  const [result] = await conn.groupParticipantsUpdate(m.chat, [member.id || user], 'remove')
  if (String(result?.status) !== '200') return m.reply('🚩 WhatsApp no confirmó la expulsión.')

  const updated = await conn.groupMetadata(m.chat).catch(() => null)
  if (!Array.isArray(updated?.participants)) return m.reply('🚩 WhatsApp aceptó la solicitud, pero no pude verificar la lista del grupo.')
  const targetIds = [target, normalize(member.id), normalize(member.jid)].filter(Boolean)
  const stillInGroup = updated.participants.some(participant =>
    [participant.id, participant.jid, participant.phoneNumber, participant.lid]
      .some(jid => jid && targetIds.includes(normalize(jid)))
  )
  if (stillInGroup) return m.reply('🚩 La persona sigue en el grupo. WhatsApp no confirmó la expulsión.')

  await m.reply('🚩 Usuario eliminado.')
  await m.reply('Lo siento, acabas de ser eliminado del grupo.', user).catch(error => {
    console.warn('[kick] No se pudo avisar al usuario:', error.message)
  })
}

handler.help = ['kick *@user*']
handler.tags = ['group']
handler.command = ['kick', 'expulsar']
handler.admin = true
handler.group = true
handler.botAdmin = true

export default handler
