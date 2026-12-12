
import { findGroupTarget, smsg } from './lib/simple.js'
import { format } from 'util'
import { fileURLToPath } from 'url'
import path, { join } from 'path'
import { unwatchFile, watchFile } from 'fs'
import chalk from 'chalk'
import fetch from 'node-fetch'

const { proto } = (await import('@whiskeysockets/baileys')).default

const isNumber = x => typeof x === 'number' && !isNaN(x)

const delay = ms => isNumber(ms) && new Promise(resolve => {
    setTimeout(resolve, ms)
})

export async function handler(chatUpdate) {
    if (!chatUpdate?.messages?.length) return

    console.log('📩 [HANDLER] ¡Llegó un mensaje! Procesando...')

    this.msgqueque = this.msgqueque || []

    this.pushMessage(chatUpdate.messages).catch(console.error)

    let m = chatUpdate.messages[chatUpdate.messages.length - 1]
    if (!m) return

    let ignoredByAdminMode = false

    if (global.db.data == null) await global.loadDatabase()

    try {
        m = smsg(this, m) || m
        if (!m) return

        m.exp = 0
        m.limit = false

        try {
            const users = global.db.data.users
            const chats = global.db.data.chats
            const settingsData = global.db.data.settings

            let user = users[m.sender]

            if (typeof user !== 'object' || !user) {
                users[m.sender] = {
                    exp: 0,
                    limit: 10,
                    registered: false,
                    name: m.name || '',
                    age: -1,
                    regTime: -1,
                    afk: -1,
                    afkReason: '',
                    banned: false,
                    useDocument: true,
                    bank: 0,
                    level: 0,
                    premium: false,
                    premiumTime: 0
                }
            } else {
                if (!isNumber(user.exp)) user.exp = 0
                if (!isNumber(user.limit)) user.limit = 10
                if (!('premium' in user)) user.premium = false
                if (!('premiumTime' in user)) user.premiumTime = 0
                if (!('registered' in user)) user.registered = false
                if (!('name' in user)) user.name = m.name || ''
                if (!isNumber(user.age)) user.age = -1
                if (!isNumber(user.regTime)) user.regTime = -1
                if (!isNumber(user.afk)) user.afk = -1
                if (!('afkReason' in user)) user.afkReason = ''
                if (!('banned' in user)) user.banned = false
                if (!('useDocument' in user)) user.useDocument = false
                if (!isNumber(user.level)) user.level = 0
                if (!isNumber(user.bank)) user.bank = 0
            }

            let chat = chats[m.chat]

            if (typeof chat !== 'object' || !chat) {
                chats[m.chat] = {
                    isBanned: false,
                    bienvenida: true,
                    antiLink: false,
                    onlyLatinos: false,
                    nsfw: false,
                    modoadmin: false,
                    expired: 0
                }
            } else {
                if (!('isBanned' in chat)) chat.isBanned = false
                if (!('bienvenida' in chat)) chat.bienvenida = true
                if (!('antiLink' in chat)) chat.antiLink = false
                if (!('onlyLatinos' in chat)) chat.onlyLatinos = false
                if (!('nsfw' in chat)) chat.nsfw = false
                if (!('modoadmin' in chat)) chat.modoadmin = false
                if (!isNumber(chat.expired)) chat.expired = 0
            }

            let settings = settingsData[this.user.jid]

            if (typeof settings !== 'object' || !settings) {
                settingsData[this.user.jid] = {
                    self: false,
                    autoread: false,
                    status: 0
                }
            } else {
                if (!('self' in settings)) settings.self = false
                if (!('autoread' in settings)) settings.autoread = false
            }

        } catch (e) {
            console.error('ERROR DATABASE:', e)
        }

        if (typeof m.text !== 'string') m.text = ''

        // ===== DEBUG TEMPORAL DE PLUGINS =====
        const pluginsActuales = global.plugins || {}

        console.log('\n========== DEBUG COMANDOS ==========')
        console.log('Tipo:', m.mtype)
        console.log('Texto:', JSON.stringify(m.text))
        console.log('Prefijo global:', global.prefix)
        console.log('Prefijo conexion:', this.prefix)
        console.log('Plugins cargados:', Object.keys(pluginsActuales).length)
        console.log('Nombres de plugins:', Object.keys(pluginsActuales))
        console.log('====================================\n')
        // ===== FIN DEBUG TEMPORAL =====

        const _user = global.db.data.users[m.sender]

        const sender = this.decodeJid(m.sender)
        const matchesSender = number => sender === `${number}@s.whatsapp.net`
        const isROwner = Boolean(sender) && (sender === global.conn?.user?.jid ||
            global.owner.some(([number]) => matchesSender(number)))
        const isOwner = isROwner
        const isMods = isOwner || global.mods.some(matchesSender)
        const isPrems = isOwner || _user?.premium === true || global.prems.some(matchesSender)

        if (m.isBaileys) return

        m.exp += Math.ceil(Math.random() * 10)

        let usedPrefix
        let groupMetadata = {}

        if (m.isGroup) {
            const metadata = await this.groupMetadata(m.chat).catch(() => null)

            if (metadata) {
                groupMetadata = {
                    ...metadata,
                    participants: (metadata.participants || []).map(p => ({
                        id: p.id || p.lid || p.jid,
                        lid: p.lid,
                        phoneNumber: p.phoneNumber || p.jid,
                        admin: p.admin
                    }))
                }
            }
        }

        const participants = (
            m.isGroup ? (groupMetadata.participants || []) : []
        ).map(participant => ({
            id: participant.id,
            jid: participant.phoneNumber,
            lid: participant.lid,
            admin: participant.admin
        }))

        const findParticipant = async identities => {
            const ids = [...new Set(identities.filter(Boolean))]
            for (const jid of ids) {
                const member = findGroupTarget(this, participants, jid)
                if (member) return member
            }
            const mapping = this.signalRepository?.lidMapping
            if (!mapping || !participants.length) return {}
            for (const jid of ids) {
                const normalized = this.decodeJid(jid)
                let alternate
                try {
                    if (normalized.endsWith('@lid')) alternate = await mapping.getPNForLID(normalized)
                    else if (normalized.endsWith('@s.whatsapp.net')) alternate = await mapping.getLIDForPN(normalized)
                } catch {}
                if (!alternate) continue
                const member = findGroupTarget(this, participants, alternate)
                if (member) return member
            }
            return {}
        }
        const [user, bot] = await Promise.all([
            findParticipant([sender, m.key?.participant, m.key?.participantAlt]),
            findParticipant([this.user.jid, this.user.id, this.user.lid])
        ])

        const isRAdmin = user?.admin === 'superadmin'
        const isAdmin = isRAdmin || user?.admin === 'admin'
        const isBotAdmin = !!bot?.admin

        if (m.isGroup && !isAdmin && global.db.data.chats[m.chat]?.modoadmin === true) {
            ignoredByAdminMode = true
            return
        }

        const ___dirname = path.join(
            path.dirname(fileURLToPath(import.meta.url)),
            'plugins'
        )

        for (let name in global.plugins) {
            let plugin = global.plugins[name]

            if (!plugin || plugin.disabled) continue

            const __filename = join(___dirname, name)

            if (typeof plugin.all === 'function') {
                try {
                    await plugin.all.call(this, m, {
                        chatUpdate,
                        __dirname: ___dirname,
                        __filename
                    })
                } catch (e) {
                    console.error('ERROR PLUGIN ALL:', name, e)
                }
            }

            if (!opts['restrict']) {
                if (plugin.tags && plugin.tags.includes('admin')) continue
            }

            const str2Regex = str =>
                str.replace(/[|\\{}()[\]^$+*?.]/g, '\\$&')

            let _prefix = plugin.customPrefix
                ? plugin.customPrefix
                : this.prefix
                    ? this.prefix
                    : global.prefix

            let match = (
                _prefix instanceof RegExp
                    ? [[_prefix.exec(m.text), _prefix]]
                    : Array.isArray(_prefix)
                        ? _prefix.map(p => {
                            let re = p instanceof RegExp
                                ? p
                                : new RegExp(str2Regex(p))
                            return [re.exec(m.text), re]
                        })
                        : typeof _prefix === 'string'
                            ? [[
                                new RegExp(str2Regex(_prefix)).exec(m.text),
                                new RegExp(str2Regex(_prefix))
                            ]]
                            : [[null, null]]
            ).find(p => p[0])

            if (typeof plugin.before === 'function') {
                try {
                    const stop = await plugin.before.call(this, m, {
                        match,
                        conn: this,
                        participants,
                        groupMetadata,
                        user,
                        bot,
                        isROwner,
                        isOwner,
                        isRAdmin,
                        isAdmin,
                        isBotAdmin,
                        isPrems,
                        chatUpdate,
                        __dirname: ___dirname,
                        __filename
                    })

                    if (stop) continue
                } catch (e) {
                    console.error(`Error en before de ${name}:`, e)
                }
            }

            if (typeof plugin !== 'function') continue

            if (match && match[0]) {
                usedPrefix = match[0][0]

                let noPrefix = m.text.slice(usedPrefix.length)
                let [command, ...args] = noPrefix.trim().split(/\s+/).filter(Boolean)
                let text = noPrefix.trim().split(/\s+/).slice(1).join(' ')

                command = (command || '').toLowerCase()
                args = args || []

                let fail = plugin.fail || global.dfail

                let isAccept = plugin.command instanceof RegExp
                    ? plugin.command.test(command)
                    : Array.isArray(plugin.command)
                        ? plugin.command.some(cmd =>
                            cmd instanceof RegExp
                                ? cmd.test(command)
                                : String(cmd).toLowerCase() === command
                        )
                        : typeof plugin.command === 'string'
                            ? plugin.command.toLowerCase() === command
                            : false

                if (!isAccept) continue

                console.log('\n========== COMANDO DETECTADO ==========')
                console.log('Plugin:', name)
                console.log('Comando:', command)
                console.log('Prefijo:', usedPrefix)
                console.log('=======================================\n')

                m.plugin = name

                let chat = global.db.data.chats[m.chat]
                let currentUser = global.db.data.users[m.sender]
                let setting = global.db.data.settings[this.user.jid]

                if (name !== 'nable-bot.js' && chat?.isBanned) return
                if (name !== 'owner-unbanuser.js' && currentUser?.banned) return
                if (name !== 'owner-unbanbot.js' && setting?.banned) return

                if (plugin.rowner && !isROwner) {
                    fail('rowner', m, this)
                    continue
                }

                if (plugin.owner && !isOwner) {
                    fail('owner', m, this)
                    continue
                }

                if (plugin.mods && !isMods) {
                    fail('mods', m, this)
                    continue
                }

                if (plugin.premium && !isPrems) {
                    fail('premium', m, this)
                    continue
                }

                if (plugin.group && !m.isGroup) {
                    fail('group', m, this)
                    continue
                }

                if (plugin.admin && !isAdmin) {
                    fail('admin', m, this)
                    continue
                }

                if (plugin.botAdmin && !isBotAdmin) {
                    fail('botAdmin', m, this)
                    continue
                }

                if (plugin.private && m.isGroup) {
                    fail('private', m, this)
                    continue
                }

                if (plugin.register === true && _user.registered === false) {
                    fail('unreg', m, this)
                    continue
                }

                m.isCommand = true

                let xp = 'exp' in plugin ? parseInt(plugin.exp) : 17

                if (xp > 200) m.reply('chirrido -_-')
                else m.exp += xp

                if (
                    !isPrems &&
                    plugin.limit &&
                    global.db.data.users[m.sender].limit < plugin.limit * 1
                ) {
                    this.reply(m.chat, `Se agotaron tus *Estrellas ⭐*`, m)
                    continue
                }

                let extra = {
                    match,
                    usedPrefix,
                    noPrefix,
                    args,
                    command,
                    text,
                    conn: this,
                    participants,
                    groupMetadata,
                    user,
                    bot,
                    isROwner,
                    isOwner,
                    isRAdmin,
                    isAdmin,
                    isBotAdmin,
                    isPrems,
                    chatUpdate,
                    __dirname: ___dirname,
                    __filename
                }

                try {
                    console.log(`[HANDLER] Ejecutando comando: ${command}`)
                    await plugin.call(this, m, extra)
                    console.log(`[HANDLER] Comando ejecutado: ${command}`)

                    if (!isPrems) {
                        m.limit = m.limit || plugin.limit || false
                    }
                } catch (e) {
                    m.error = e
                    console.error('ERROR EJECUTANDO COMANDO:', e)

                    if (e) {
                        let errorText = format(e)
                        for (let key of Object.values(global.APIKeys || {})) {
                            if (key) {
                                errorText = errorText.replace(
                                    new RegExp(key, 'g'),
                                    '#HIDDEN#'
                                )
                            }
                        }
                        m.reply(errorText)
                    }
                } finally {
                    if (typeof plugin.after === 'function') {
                        try {
                            await plugin.after.call(this, m, extra)
                        } catch (e) {
                            console.error('ERROR AFTER:', e)
                        }
                    }

                    if (m.limit) {
                        this.reply(
                            m.chat,
                            `Utilizaste *${+m.limit}* Estrellas ⭐`,
                            m
                        )
                    }
                }

                break
            }
        }

    } catch (e) {
        console.error('ERROR GENERAL HANDLER:', e)
    } finally {
        if (opts['queque'] && m?.text) {
            const quequeIndex = this.msgqueque.indexOf(m.id || m.key.id)
            if (quequeIndex !== -1) {
                this.msgqueque.splice(quequeIndex, 1)
            }
        }

        let user, stats = global.db.data.stats

        if (m) {
            if (m.sender && (user = global.db.data.users[m.sender])) {
                user.exp += m.exp
                user.limit -= m.limit * 1
            }

            if (m.plugin) {
                let now = +new Date
                let stat = stats[m.plugin]

                if (!stat) {
                    stat = stats[m.plugin] = {
                        total: 0,
                        success: 0,
                        last: now,
                        lastSuccess: now
                    }
                }

                stat.total++
                stat.last = now

                if (m.error == null) {
                    stat.success++
                    stat.lastSuccess = now
                }
            }
        }

        try {
            if (!opts['noprint']) {
                await (await import('./lib/print.js')).default(m, this)
            }
        } catch (e) {
            console.log('ERROR PRINT:', e)
        }

        const settingsREAD = global.db.data.settings[this.user.jid] || {}

        if (!ignoredByAdminMode && (opts['autoread'] || settingsREAD.autoread)) {
            if (m?.key) await this.readMessages([m.key])
        }
    }
}

global.dfail = (type, m, conn) => {
    let msg = {
        rowner: `[ ✰ ] Hola, este comando solo puede ser utilizado por el *Creador* de la Bot.`,
        owner: `[ ✰ ] Hola, este comando solo puede ser utilizado por el *Creador* de la Bot y *Sub Bots*.`,
        mods: `[ ✰ ] Hola, este comando solo puede ser utilizado por los *Moderadores* de la Bot.`,
        premium: `[ ✰ ] Hola, este comando solo puede ser utilizado por Usuarios *Premium*.`,
        group: `[ ✰ ] Hola, este comando solo puede ser utilizado en *Grupos*.`,
        private: `[ ✰ ] Hola, este comando solo puede ser utilizado en mi Chat *Privado*.`,
        admin: `[ ✰ ] Hola, este comando solo puede ser utilizado por los *Administradores* del Grupo.`,
        botAdmin: `[ ✰ ] Hola, la bot debe ser *Administradora* para ejecutar este Comando.`,
        unreg: `[ ✰ ] Para utilizar este comando, debe estar registrado.\n\n> Ejemplo:\n/reg Nombre.19`,
        restrict: `[ ✰ ] Hola, esta característica está *deshabilitada.*`
    }[type]

    if (msg) {
        return conn.reply(m.chat, msg, m).then(() => m.react('✖️'))
    }
}

let file = global.__filename(import.meta.url, true)

watchFile(file, async () => {
    unwatchFile(file)
    console.log(chalk.magenta("Se actualizó 'handler.js'"))

    if (global.reloadHandler) {
        console.log(await global.reloadHandler())
    }
})
