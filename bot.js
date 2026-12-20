// Yüngül Minecraft AFK bot (mineflayer)
// İşə salmaq: node --max-old-space-size=128 bot.js

const mineflayer = require('mineflayer')

// ====== BURANI DOLDUR ======
const SERVER_IP = 'kenanlogaming.aternos.me'   // məs: 'play.serverim.com'
const SERVER_PORT = 36085          // port
const BOT_NAME = 'AFK_Bot'          // botun adı
// ===========================

const CONFIG = {
  host: SERVER_IP,
  port: SERVER_PORT,
  username: BOT_NAME,
  password: process.env.MC_PASS || undefined,      // yalnız premium hesab üçün
  auth: process.env.MC_AUTH || 'offline',          // premium üçün: 'microsoft'
  version: process.env.MC_VERSION || '1.21.4',     // default 1.21.4
}

let bot = null
let retry = 0
let timers = []
let reconnecting = false

const log = (...a) => console.log(new Date().toISOString(), ...a)

function clearTimers() {
  timers.forEach(clearInterval)
  timers = []
}

function scheduleReconnect() {
  if (reconnecting) return
  reconnecting = true
  clearTimers()
  // 5s, 10s, 20s ... maksimum 2 dəqiqə
  const delay = Math.min(5000 * 2 ** retry, 120000)
  retry++
  log(`Yenidən qoşulma ${delay / 1000}s sonra...`)
  setTimeout(() => {
    reconnecting = false
    start()
  }, delay)
}

function start() {
  log('Qoşulur...', CONFIG.host + ':' + CONFIG.port)

  bot = mineflayer.createBot({
    ...CONFIG,
    viewDistance: 'tiny',        // RAM/CPU qənaəti
    checkTimeoutInterval: 60000, // yavaş CPU-da yalançı timeout olmasın
    hideErrors: true,
  })

  bot.once('spawn', () => {
    retry = 0
    log('Serverə girdi.')

    // Anti-AFK: hər 25s kiçik baxış + qol yelləmə
    timers.push(setInterval(() => {
      if (!bot || !bot.entity) return
      bot.look(Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.6, true)
      bot.swingArm('right')
    }, 25000))

    // Hər 3 dəqiqədən bir tullanma
    timers.push(setInterval(() => {
      if (!bot || !bot.entity) return
      bot.setControlState('jump', true)
      setTimeout(() => bot && bot.setControlState('jump', false), 300)
    }, 180000))
  })

  bot.on('kicked', (reason) => log('Kick:', typeof reason === 'string' ? reason : JSON.stringify(reason)))
  bot.on('error', (err) => log('Xəta:', err.code || err.message))
  bot.once('end', (reason) => {
    log('Bağlantı kəsildi:', reason)
    scheduleReconnect()
  })
}

// Heç bir xəta botu söndürməsin
process.on('uncaughtException', (e) => log('uncaught:', e.message))
process.on('unhandledRejection', (e) => log('unhandled:', e && e.message))

// Render üçün kiçik HTTP server (port açıq olmalıdır, UptimeRobot buranı ping edir)
require('http')
  .createServer((req, res) => res.end('bot isleyir'))
  .listen(process.env.PORT || 3000)

start()
