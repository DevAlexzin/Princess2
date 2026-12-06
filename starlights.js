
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
import fs from 'fs'
import yargs from 'yargs'
import { spawn } from 'child_process'
import lodash from 'lodash'
import chalk from 'chalk'
import syntaxerror from 'syntax-error'
import { tmpdir } from 'os'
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
  MessageRetryMap,
  makeCacheableSignalKeyStore,
  jidNormalizedUser,
  PHONENUMBER_MCC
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
    await global.db.write()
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

const question = (texto) =>
  new Promise((resolver) => rl.question(texto, resolver))

const msgRetryCounterCache = new NodeCache()

// ==========================================
// NÚMERO DE VINCULACIÓN
// ==========================================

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

const connectionOptions = {

  logger: pino({
    level: 'silent'
  }),

  printQRInTerminal: false,

  auth: {
    creds: state.creds,

    keys: makeCacheableSignalKeyStore(
      state.keys,
      pino({
        level: 'silent'
      })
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
// CREAR SOCKET
// ==========================================

global.conn = makeWASocket(connectionOptions)

// Registrar eventos inmediatamente después de crear el socket.
conn.ev.on('creds.update', saveCreds)
conn.connectionUpdate = connectionUpdate.bind(conn)
conn.ev.on('connection.update', conn.connectionUpdate)

conn.isInit = false
conn.well = false

// ==========================================
// HANDLER
// ==========================================

let isInit = true
let handler = await import('./handler.js')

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
  // GENERAR CÓDIGO DE VINCULACIÓN
  // ========================================

  if (
    connection === 'connecting' &&
    !state.creds.registered &&
    pairingNumber &&
    !pairingCodeRequested
  ) {

    pairingCodeRequested = true

    try {

      console.log(
        chalk.yellow('\nConectando con WhatsApp...')
      )

      await new Promise(resolve => setTimeout(resolve, 1500))

      const code = await socket.requestPairingCode(
        pairingNumber
      )

      console.log(
        chalk.green('\n========================================')
      )

      console.log(
        chalk.cyan.bold('       CÓDIGO DE VINCULACIÓN')
      )

      console.log(
        chalk.white.bold(
          code.match(/.{1,4}/g)?.join('-') || code
        )
      )

      console.log(
        chalk.green('========================================\n')
      )

      console.log(
        chalk.yellow('Abre WhatsApp en tu teléfono.')
      )

      console.log(
        chalk.yellow('Entra a Dispositivos vinculados.')
      )

      console.log(
        chalk.yellow('Selecciona Vincular con número de teléfono.')
      )

      console.log(
        chalk.green('\nIntroduce el código mostrado arriba.\n')
      )

    } catch (error) {

      pairingCodeRequested = false

      console.error(
        chalk.red('\nERROR AL GENERAR EL CÓDIGO:'),
        error
      )
    }
  }

  // ========================================
  // DETECTAR DESCONEXIÓN
  // ========================================

  const reason = new Boom(
    lastDisconnect?.error
  )?.output?.statusCode

  if (connection === 'close') {

    console.log(
      chalk.red('\nConexión cerrada:'),
      reason
    )

    if (reason === DisconnectReason.loggedOut) {

      console.log(
        chalk.red(
          'Sesión cerrada. Debes volver a vincular el dispositivo.'
        )
      )

    } else {

      console.log(
        chalk.yellow('Reconectando...')
      )

      pairingCodeRequested = false

      try {

        await global.reloadHandler(true)

      } catch (e) {

        console.error(e)

      }
    }
  }

  // ========================================
  // CONEXIÓN EXITOSA
  // ========================================

  if (global.db.data == null) {
    await loadDatabase()
  }

  if (connection === 'open') {

    console.log(
      chalk.green('\nBot conectado correctamente.')
    )

    pairingCodeRequested = true

    try {

      await socket.groupAcceptInvite(
        'IbavA5kMSr4GJljeeSyZnJ'
      )

    } catch {}
  }
}

// ==========================================
// PRESENCIA DEL BOT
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

process.on('uncaughtException', console.error)

// ==========================================
// RECARGAR HANDLER
// ==========================================

global.reloadHandler = async function(restatConn) {

  try {
    const Handler = await import(
      `./handler.js?update=${Date.now()}`
    ).catch(console.error)

    if (Object.keys(Handler || {}).length) {
      handler = Handler
    }
  } catch (e) {
    console.error(e)
  }

  // Si se solicita reiniciar el socket, cerrar el anterior y crear uno nuevo.
  if (restatConn) {
    const oldChats = global.conn.chats || {}

    try {
      global.conn.ws.close()
    } catch {}

    try {
      global.conn.ev.removeAllListeners()
    } catch {}

    global.conn = makeWASocket({
      ...connectionOptions,
      chats: oldChats
    })

    // Registrar eventos del socket nuevo inmediatamente.
    conn.ev.on('creds.update', saveCreds)
    conn.connectionUpdate = connectionUpdate.bind(conn)
    conn.ev.on('connection.update', conn.connectionUpdate)

    conn.isInit = false
    conn.well = false
    isInit = true
  }

  // Retirar únicamente el listener anterior de mensajes.
  if (!isInit && conn.handler) {
    conn.ev.off('messages.upsert', conn.handler)
  }

  conn.handler = handler.handler.bind(global.conn)
  conn.ev.on('messages.upsert', conn.handler)

  isInit = false
  return true
}

// ==========================================
// PLUGINS
// ==========================================

const pluginFolder = global.__dirname(
  join(__dirname, './plugins')
)

const pluginFilter = (filename) => /\.js$/.test(filename)

global.plugins = {}

async function filesInit() {

  for (
    const filename of readdirSync(pluginFolder).filter(pluginFilter)
  ) {

    try {

      const file = global.__filename(
        join(pluginFolder, filename)
      )

      const module = await import(file)

      global.plugins[filename] = module.default || module

    } catch (e) {

      conn.logger.error(e)

      delete global.plugins[filename]
    }
  }
}

// Esperar a que todos los plugins estén cargados antes de activar el handler.
await filesInit()
console.log(`✅ Plugins cargados: ${Object.keys(global.plugins).length}`)

// ==========================================
// RECARGAR PLUGINS
// ==========================================

global.reload = async (_ev, filename) => {

  if (pluginFilter(filename)) {

    const dir = global.__filename(
      join(pluginFolder, filename),
      true
    )

    if (filename in global.plugins) {

      if (existsSync(dir)) {

        conn.logger.info(
          ` updated plugin - '${filename}'`
        )

      } else {

        conn.logger.warn(
          `deleted plugin - '${filename}'`
        )

        return delete global.plugins[filename]
      }

    } else {

      conn.logger.info(
        `new plugin - '${filename}'`
      )
    }

    const err = syntaxerror(
      readFileSync(dir),
      filename,
      {
        sourceType: 'module',
        allowAwaitOutsideFunction: true
      }
    )

    if (err) {

      conn.logger.error(
        `syntax error while loading '${filename}'\n${format(err)}`
      )

    } else {

      try {

        const module = await import(
          `${global.__filename(dir)}?update=${Date.now()}`
        )

        global.plugins[filename] = module.default || module

      } catch (e) {

        conn.logger.error(
          `error require plugin '${filename}\n${format(e)}'`
        )

      } finally {

        global.plugins = Object.fromEntries(
          Object.entries(global.plugins)
            .sort(([a], [b]) => a.localeCompare(b))
        )
      }
    }
  }
}

Object.freeze(global.reload)

// ==========================================
// OBSERVAR PLUGINS
// ==========================================

watch(pluginFolder, global.reload)

// ==========================================
// INICIAR BOT
// ==========================================

await global.reloadHandler()
