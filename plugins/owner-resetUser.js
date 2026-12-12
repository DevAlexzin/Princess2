import { mentionedTarget } from '../lib/simple.js'

const handler = async (m, { conn, text }) => {
  const user = mentionedTarget(m, text)
  if (!user) return m.reply('🚩 Etiqueta, cita o escribe el número del usuario.')
  const number = user.split('@')[0]
  delete global.db.data.users[user]
  await conn.reply(m.chat, `🚩 @${number} fue reiniciado con éxito.`, null, { mentions: [user] })
}

handler.help = ['resetuser *@user*']
handler.tags = ['owner']
handler.command = ['resetuser'] 
handler.rowner = true

export default handler