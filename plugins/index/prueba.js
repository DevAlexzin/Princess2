let handler = async (m, { conn }) => {
    m.reply('¡Hola! El bot está funcionando y leyendo comandos correctamente. ✅');
}
handler.command = ['hola', 'prueba']
export default handler
