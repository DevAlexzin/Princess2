
process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = '1'

import './settings.js'
import { createRequire } from 'module'
import path, { join } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { platform } from 'process'
import * as ws from 'ws'
import {
    readdirSync,
    readFileSync,
    existsSync,
    watch
} from 'fs'
import yargs from 'yargs'
import lodash from 'lodash'
import chalk from 'chalk'
import syntaxerror from 'syntax-error'
import { format } from 'util'
import pino from 'pino'
import { Boom } from '@hapi/boom'

import {
    makeWASocket,
    protoType,
    serialize
} from './lib/simple.js'

import { Low, JSONFile } from 'lowdb'
import store from './lib/store.js'

const {
    DisconnectReason,
    useMultiFileAuthState,
    makeCacheableSignalKeyStore
} = await import('@whiskeysockets/baileys')

import readline from 'readline'
import NodeCache from 'node-cache'

const { CONNECTING } = ws
const { chain } = lodash

const PORT = process.env.PORT || process.env.SERVER_PORT || 3000

protoType()
serialize()

// ==========================================
// CONFIGURACIÓN GLOBAL
// ==========================================

global.__filename = function filename(pathURL = import.meta.url, rmPrefix = platform !== 'win32') {
    return rmPrefix
        ? /file:\/\/\//.test(pathURL)
            ? fileURLToPath(pathURL)
            : pathURL
        : pathToFileURL(pathURL).toString()
}

global.__dirname = function dirname(pathURL) {
    return path.dirname(global.__filename(pathURL, true))
}

global.__require = function require(dir = import.meta.url) {
    return createRequire(dir)
}

global.API = (name, path = '/', query = {}, apikeyqueryname) =>
    (name in global.APIs ? global.APIs[name] : name) +
    path +
    (query || apikeyqueryname
        ? '?' +
        new URLSearchParams(
            Object.entries({
                ...query,
                ...(apikeyqueryname
                    ? {
                        [apikeyqueryname]:
                            global.APIKeys[
                                name in global.APIs ? global.APIs[name] : name
                            ]
                    }
                    : {})
            })
        )
        : '')

global.timestamp = {
    start: new Date()
}

const __dirname = global.__dirname(import.meta.url)

global.opts = new Object(
    yargs(process.argv.slice(2)).exitProcess(false).parse()
)

global.prefix = new RegExp(
    '^[' +
    (opts['prefix'] || '‎z/#$%.\\-').replace(
        /[|\\{}()[\]^$+*?.\-\^]/g,
        '\\$&'
    ) +
    ']'
)

// ==========================================
// BASE DE DATOS
// ==========================================

global.db = new Low(
    new JSONFile('storage/databases/database.json')
)

global.DATABASE = global.db

global.loadDatabase = async function loadDatabase() {
    if (global.db.READ) return

    global.db.READ = true

    await global.db.read().catch(console.error)

    global.db.READ = false

    global.db.data = {
        users: {},
        chats: {},
        stats: {},
        msgs: {},
        sticker: {},
        settings: {},
        ...(global.db.data || {})
    }

    global.db.chain = chain(global.db.data)
}

await global.loadDatabase()

setInterval(async () => {
    if (global.db.data) {
        await global.db.write().catch(console.error)
    }
}, 30000)

// ==========================================
// AUTENTICACIÓN
// ==========================================

const { state, saveCreds } = await useMultiFileAuthState('./sessions')

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
})

const question = texto =>
    new Promise(resolve => rl.question(texto, resolve))

let pairingNumber = null
let pairingCodeRequested = false

if (!state.creds.registered) {
    pairingNumber = await question(
        chalk.blue('\nIngresa el número de WhatsApp con código de país:\n')
    )

    pairingNumber = pairingNumber.replace(/\D/g, '')

    if (!/^\d{10,15}$/.test(pairingNumber)) {
        console.log(chalk.red('\nNúmero de teléfono inválido.'))
        process.exit(1)
    }

    console.log(chalk.yellow('\nPreparando vinculación con WhatsApp...'))
}

// ==========================================
// CONFIGURACIÓN DE CONEXIÓN
// ==========================================

console.info = () => {}

const msgRetryCounterCache = new NodeCache()

const connectionOptions = {
    logger: pino({
        level: 'silent'
    }),

    printQRInTerminal: false,

    auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(
            state.keys,
            pino({ level: 'silent' })
        )
    },

    msgRetryCounterCache,

    generateHighQualityLinkPreview: true,

    getMessage: async () => null,

    markOnlineOnConnect: true,

    syncFullHistory: false,

    connectTimeoutMs: 60000,

    defaultQueryTimeoutMs: 60000,

    keepAliveIntervalMs: 30000,

    retryRequestDelayMs: 250
}

// ==========================================
// VARIABLES DEL BOT
// ==========================================

global.conn = null

let handler = await import('./handler.js')
let isInit = true
let isReloading = false

// ==========================================
// REGISTRAR EVENTOS DEL SOCKET
// ==========================================

function registerSocketEvents(socket) {
    socket.ev.on('creds.update', saveCreds)

    socket.connectionUpdate = connectionUpdate.bind(socket)

    socket.ev.on(
        'connection.update',
        socket.connectionUpdate
    )

    socket.isInit = false
    socket.well = false
}

// ==========================================
// RECARGAR HANDLER
// Se declara ANTES de crear el socket
// ==========================================

global.reloadHandler = async function (restartConn = false) {
    if (isReloading) {
        console.log('[HANDLER] Ya existe una recarga en proceso.')

        if (restartConn) {
            setTimeout(() => {
                if (global.conn?.ws?.readyState !== 1) {
                    global.reloadHandler(true).catch(console.error)
                }
            }, 3000)
        }

        return false
    }

    isReloading = true

    try {
        console.log('[HANDLER] Recargando handler...')

        const Handler = await import(
            `./handler.js?update=${Date.now()}`
        )

        if (!Handler?.handler || typeof Handler.handler !== 'function') {
            throw new Error('No se encontró handler.handler')
        }

        handler = Handler

        if (restartConn) {
            console.log('[RECONEXIÓN] Creando nueva conexión...')

            const oldConn = global.conn
            const oldChats = oldConn?.chats || {}

            if (oldConn) {
                try {
                    oldConn.ev.removeAllListeners()
                    oldConn.ws?.close()
                } catch (e) {
                    console.error('[SOCKET] Error cerrando conexión anterior:', e)
                }
            }

            const newConn = makeWASocket({
                ...connectionOptions,
                chats: oldChats
            })

            global.conn = newConn

            registerSocketEvents(newConn)

            console.log('[RECONEXIÓN] Nuevo socket creado.')
        }

        const socket = global.conn

        if (!socket) {
            throw new Error('No existe una conexión activa.')
        }

        if (socket.handler) {
            socket.ev.off(
                'messages.upsert',
                socket.handler
            )
        }

        socket.handler = async function (update) {
            console.log('[EVENTO] messages.upsert recibido')

            try {
                return await handler.handler.call(socket, update)
            } catch (error) {
                console.error('[HANDLER] Error procesando mensaje:', error)
            }
        }

        socket.ev.on(
            'messages.upsert',
            socket.handler
        )

        isInit = false

        console.log('[HANDLER] Listener registrado correctamente.')

        return true

    } catch (e) {
        console.error('[HANDLER] Error al recargar:', e)
        return false

    } finally {
        isReloading = false
    }
}

// ==========================================
// ACTUALIZACIÓN DE CONEXIÓN
// ==========================================

async function connectionUpdate(update) {
    const socket = this

    const {
        connection,
        lastDisconnect,
        isNewLogin
    } = update

    global.stopped = connection

    if (isNewLogin) {
        socket.isInit = true
    }

    // ========================================
    // CÓDIGO DE VINCULACIÓN
    // ========================================

    if (
        connection === 'connecting' &&
        !state.creds.registered &&
        pairingNumber &&
        !pairingCodeRequested
    ) {
        pairingCodeRequested = true

        try {
            console.log(chalk.yellow('\nConectando con WhatsApp...'))

            await new Promise(resolve => setTimeout(resolve, 1500))

            const code = await socket.requestPairingCode(pairingNumber)

            console.log(chalk.green('\n========================================'))
            console.log(chalk.cyan.bold('       CÓDIGO DE VINCULACIÓN'))
            console.log(chalk.white.bold(
                code.match(/.{1,4}/g)?.join('-') || code
            ))
            console.log(chalk.green('========================================\n'))

            console.log(chalk.yellow('Abre WhatsApp en tu teléfono.'))
            console.log(chalk.yellow('Entra a Dispositivos vinculados.'))
            console.log(chalk.yellow('Selecciona Vincular con número de teléfono.'))
            console.log(chalk.green('\nIntroduce el código mostrado arriba.\n'))

        } catch (error) {
            pairingCodeRequested = false

            console.error(
                chalk.red('\nERROR AL GENERAR EL CÓDIGO:'),
                error
            )
        }
    }

    // ========================================
    // DESCONEXIÓN
    // ========================================

    const reason = lastDisconnect?.error
        ? new Boom(lastDisconnect.error).output?.statusCode
        : undefined

    if (connection === 'close') {
        console.log(chalk.red('\nConexión cerrada:'), reason)

        if (reason === DisconnectReason.loggedOut) {
            console.log(chalk.red(
                'Sesión cerrada. Debes volver a vincular el dispositivo.'
            ))

            return
        }

        console.log(chalk.yellow('Preparando reconexión...'))

        pairingCodeRequested = false

        if (typeof global.reloadHandler === 'function') {
            await global.reloadHandler(true)
        } else {
            console.error(
                '[RECONEXIÓN] reloadHandler todavía no está inicializado.'
            )
        }
    }

    // ========================================
    // CONEXIÓN EXITOSA
    // ========================================

    if (connection === 'open') {
        console.log(chalk.green('\nBot conectado correctamente.'))

        pairingCodeRequested = true

        try {
            await socket.groupAcceptInvite('IbavA5kMSr4GJljeeSyZnJ')
        } catch {}
    }
}

// ==========================================
// CREAR SOCKET
// ==========================================

global.conn = makeWASocket(connectionOptions)

registerSocketEvents(global.conn)

// ==========================================
// PRESENCIA
// ==========================================

setInterval(() => {
    try {
        if (global.conn?.ws?.readyState === 1) {
            global.conn.sendPresenceUpdate('available')
        }
    } catch {}
}, 30000)

// ==========================================
// ERRORES
// ==========================================

process.on('uncaughtException', error => {
    console.error('[ERROR NO CONTROLADO]', error)
})

process.on('unhandledRejection', error => {
    console.error('[PROMESA RECHAZADA]', error)
})

// ==========================================
// CARGA DE PLUGINS
// ==========================================

const pluginFolder = global.__dirname(
    join(__dirname, './plugins')
)

const pluginFilter = filename =>
    typeof filename === 'string' && /\.js$/.test(filename)

global.plugins = {}

async function filesInit() {
    for (const filename of readdirSync(pluginFolder).filter(pluginFilter)) {
        try {
            const file = global.__filename(
                join(pluginFolder, filename)
            )

            const module = await import(file)

            global.plugins[filename] = module.default || module

        } catch (e) {
            console.error(
                `[PLUGIN] Error cargando ${filename}:`,
                e
            )

            delete global.plugins[filename]
        }
    }
}

await filesInit()

console.log(
    `✅ Plugins cargados: ${Object.keys(global.plugins).length}`
)

// ==========================================
// RECARGAR PLUGINS
// ==========================================

global.reload = async (_ev, filename) => {
    if (!filename) return

    filename = filename.toString()

    if (!pluginFilter(filename)) return

    const dir = global.__filename(
        join(pluginFolder, filename),
        true
    )

    if (filename in global.plugins) {
        if (existsSync(dir)) {
            console.log(`[PLUGIN] Actualizando ${filename}`)
        } else {
            console.log(`[PLUGIN] Eliminado ${filename}`)
            return delete global.plugins[filename]
        }
    } else {
        console.log(`[PLUGIN] Nuevo ${filename}`)
    }

    if (!existsSync(dir)) return

    const err = syntaxerror(
        readFileSync(dir),
        filename,
        {
            sourceType: 'module',
            allowAwaitOutsideFunction: true
        }
    )

    if (err) {
        console.error(
            `[PLUGIN] Error de sintaxis en ${filename}:`,
            format(err)
        )

        return
    }

    try {
        const module = await import(
            `${global.__filename(dir)}?update=${Date.now()}`
        )

        global.plugins[filename] = module.default || module

        console.log(`[PLUGIN] ${filename} cargado correctamente.`)

    } catch (e) {
        console.error(
            `[PLUGIN] Error importando ${filename}:`,
            e
        )

    } finally {
        global.plugins = Object.fromEntries(
            Object.entries(global.plugins)
                .sort(([a], [b]) => a.localeCompare(b))
        )
    }
}

Object.freeze(global.reload)

// ==========================================
// OBSERVAR PLUGINS
// ==========================================

watch(pluginFolder, global.reload)

// ==========================================
// INICIAR HANDLER
// ==========================================

await global.reloadHandler()

console.log(
    chalk.green('[BOT] Sistema de mensajes iniciado.')
)
