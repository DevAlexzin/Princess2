import { Jimp } from 'jimp';

let handler = async (m, { conn, usedPrefix, command, args, isOwner, isAdmin, isROwner }) => {
    try {
        let jid = conn.user.jid;
        let quoted = m.quoted ? m.quoted : m;
        if (!m.quoted) return m.reply('🚩 Responde a una *Imagen.*');
        let mime = (quoted.msg || quoted).mimetype || '';
        var media = await quoted.download();
        let target = await jid;
        
        async function resizeImg(buffer) {
            const image = await Jimp.read(buffer);
            const resized = image.getWidth() > image.getHeight() 
                ? image.resize({ w: 720 }) 
                : image.resize({ h: 720 });
            
            await resized.getBuffer('image/jpeg');
            return {
                img: await resized.getBuffer('image/jpeg')
            };
        }
        
        var { img } = await resizeImg(media);
        
        await conn.query({
            tag: 'iq',
            attrs: {
                to: target,
                type: 'set',
                xmlns: 'w:profile:picture'
            },
            content: [{
                tag: 'picture',
                attrs: {
                    type: 'image'
                },
                content: img
            }]
        });
        
        m.reply('🚩 Foto cambiada con exito.');
    } catch {
        return m.reply('🚩 Responde a una *Imagen.*');
    }
};

handler.command = ['setppbot']
handler.owner = true 
export default handler;
