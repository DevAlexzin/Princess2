import { Jimp } from "jimp";
import FormData from "form-data";

const handler = async (m, { conn, usedPrefix, command }) => {
  try {    
    let q = m.quoted ? m.quoted : m;
    let mime = (q.msg || q).mimetype || q.mediaType || "";
    
    if (!/image/.test(mime)) {
      return conn.reply(m.chat, `🚩 Responde a una *Imagen.*`, m);
    }
    
    await m.react('🕓');
    let img = await q.download?.();
    let pr = await remini(img, "enhance");
    
    await conn.sendFile(m.chat, pr, 'thumbnail.jpg', 'Aquí tienes tu imagen mejorada', m, null);
    await m.react('✅');
  } catch (e) {
    console.error("Error en remini/hd:", e);
    await m.react('✖️');
  }
};

handler.help = ["hd"];
handler.tags = ["tools"];
handler.command = ["remini", "hd", "enhance"];
handler.register = true;
export default handler;

async function remini(imageData, operation) {
  return new Promise(async (resolve, reject) => {
    const availableOperations = ["enhance", "recolor", "dehaze"];
    if (availableOperations.includes(operation)) {
      operation = operation;
    } else {
      operation = availableOperations[0];
    }
    const baseUrl = "https://inferenceengine.vyro.ai/" + operation + ".vyro";
    const formData = new FormData();
    formData.append("image", Buffer.from(imageData), { filename: "enhance_image_body.jpg", contentType: "image/jpeg" });
    formData.append("model_version", 1, { "Content-Transfer-Encoding": "binary", contentType: "multipart/form-data; charset=utf-8" });
    formData.submit({ url: baseUrl, host: "inferenceengine.vyro.ai", path: "/" + operation, protocol: "https:", headers: { "User-Agent": "okhttp/4.9.3", Connection: "Keep-Alive", "Accept-Encoding": "gzip" } },
      function (err, res) {
        if (err) return reject(err);
        const chunks = [];
        res.on("data", function (chunk) { chunks.push(chunk); });
        res.on("end", function () { resolve(Buffer.concat(chunks)); });
        res.on("error", function (err) { reject(err); });
      },
    );
  });
}
