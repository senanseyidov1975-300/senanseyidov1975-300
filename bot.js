// Minecraft AFK bot (mineflayer) - yüngül, stabil, funksiyalı
// İşə salmaq: node --max-old-space-size=128 bot.js

const mineflayer = require('mineflayer')

// ==================== AYARLAR ====================
const CONFIG = {
  server: {
    // 'ip' və ya 'ip:port' yaz. Port yazmasan 25565 olur. Boş qoysan işə salanda soruşur.
    address: 'kenanlogaming.aternos.me:36085',
    version: '1.21.4',
  },
  account: {
    username: 'AFK_Bot',
    auth: 'offline',            // premium hesab üçün: 'microsoft'
    password: undefined,        // yalnız premium üçün
  },
  // Server /register və /login istəyirsə (AuthMe) true et
  authme: {
    enabled: false,
    password: 'Bot12345Parol',
  },
  // Chat komandaları (!status, !say, !stop) yalnız bu oyunçudan qəbul olunur.
  // Boş qoysan komandalar söndürülür.
  owner: '',
  antiAfk: {
    lookEveryMs: 25000,         // baxış + qol yelləmə
    jumpEveryMs: 180000,        // tullanma
    walkEnabled: false,         // true = ara-sıra bir addım gəzir (təhlükəli yerdə bağlı saxla)
    walkEveryMs: 120000,
  },
  autoEat: true,                // aclıq azalanda envanterdəki yeməyi yeyir
  reconnect: {
    baseMs: 5000,               // 5s, 10s, 20s ... maksimuma qədər
    maxMs: 120000,
  },
  maxRssMb: 300,                // RAM bundan çox olsa proses bağlanır (panel yenidən başladar)
  statusEveryMs: 600000,        // 10 dəqiqədən bir status log
  http: {
    enabled: false,             // hostinq port tələb edirsə true et
    port: process.env.PORT || 3000,
  },
}
// =================================================

let bot = null
let retry = 0
let timers = []
let reconnecting = false
let stopping = false
let eating = false
let lastAuthAt = 0

const log = (...a) => console.log(new Date().toISOString(), ...a)

function clearTimers() {
  timers.forEach(clearInterval)
  timers = []
}

// Hər timer xəta versə də botu çökdürmür
function every(ms, fn) {
  timers.push(
    setInterval(() => {
      try {
        if (bot && bot.entity) fn()
      } catch (e) {
        log('timer xəta:', e.message)
      }
    }, ms)
  )
}

function scheduleReconnect() {
  if (reconnecting || stopping) return
  reconnecting = true
  clearTimers()
  const delay = Math.min(CONFIG.reconnect.baseMs * 2 ** retry, CONFIG.reconnect.maxMs)
  retry++
  log(`Yenidən qoşulma ${delay / 1000}s sonra...`)
  setTimeout(() => {
    reconnecting = false
    start()
  }, delay)
}

async function eatIfNeeded() {
  if (!CONFIG.autoEat || eating || !bot || !bot.entity || bot.food > 14) return
  const food = bot.inventory.items().find((i) => bot.registry.foods[i.type])
  if (!food) return
  eating = true
  try {
    await bot.equip(food, 'hand')
    await bot.consume()
  } catch (e) {
    log('yemək xətası:', e.message)
  } finally {
    eating = false
  }
}

function handleAuthMe(msg) {
  if (!CONFIG.authme.enabled) return
  const now = Date.now()
  if (now - lastAuthAt < 4000) return // spam olmasın
  const pw = CONFIG.authme.password
  if (/\/register/i.test(msg)) {
    lastAuthAt = now
    bot.chat(`/register ${pw} ${pw}`)
    log('AuthMe: register göndərildi')
  } else if (/\/login/i.test(msg)) {
    lastAuthAt = now
    bot.chat(`/login ${pw}`)
    log('AuthMe: login göndərildi')
  }
}

function handleOwnerCommand(username, message) {
  if (!CONFIG.owner || username !== CONFIG.owner) return
  if (!message.startsWith('!')) return
  const [cmd, ...rest] = message.slice(1).split(' ')
  if (cmd === 'status') {
    const p = bot.entity ? bot.entity.position : null
    const pos = p ? `${p.x.toFixed(0)} ${p.y.toFixed(0)} ${p.z.toFixed(0)}` : '?'
    bot.chat(`HP ${bot.health | 0}, aclıq ${bot.food | 0}, yer: ${pos}`)
  } else if (cmd === 'say' && rest.length) {
    bot.chat(rest.join(' '))
  } else if (cmd === 'stop') {
    shutdown('owner komandası')
  }
}

function start() {
  if (stopping) return
  log('Qoşulur...', `${CONFIG.server.host}:${CONFIG.server.port}`)

  bot = mineflayer.createBot({
    host: CONFIG.server.host,
    port: CONFIG.server.port,
    version: CONFIG.server.version,
    username: CONFIG.account.username,
    auth: CONFIG.account.auth,
    password: CONFIG.account.password,
    viewDistance: 'tiny',        // RAM/CPU qənaəti
    checkTimeoutInterval: 60000, // zəif CPU-da yalançı timeout olmasın
    hideErrors: true,
  })

  bot.on('spawn', () => {
    retry = 0
    log('Serverdə spawn oldu.')
    clearTimers() // ölüb dirilmədə timerlər təkrarlanmasın

    every(CONFIG.antiAfk.lookEveryMs, () => {
      bot.look(Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.6, true)
      bot.swingArm('right')
    })

    every(CONFIG.antiAfk.jumpEveryMs, () => {
      bot.setControlState('jump', true)
      setTimeout(() => bot && bot.setControlState('jump', false), 300)
    })

    if (CONFIG.antiAfk.walkEnabled) {
      every(CONFIG.antiAfk.walkEveryMs, () => {
        bot.setControlState('forward', true)
        setTimeout(() => bot && bot.setControlState('forward', false), 800)
      })
    }

    every(CONFIG.statusEveryMs, () => {
      const rssMb = process.memoryUsage().rss / 1048576
      log(`Status: HP ${bot.health | 0}, aclıq ${bot.food | 0}, RAM ${rssMb.toFixed(0)}MB`)
      if (rssMb > CONFIG.maxRssMb) {
        log('RAM limiti aşıldı, proses yenidən başladılır.')
        process.exit(1)
      }
    })
  })

  bot.on('health', eatIfNeeded)
  bot.on('death', () => log('Öldü, avtomatik dirilir.'))
  bot.on('messagestr', (msg) => handleAuthMe(msg))
  bot.on('chat', (username, message) => handleOwnerCommand(username, message))
  bot.on('kicked', (reason) => {
    log('Kick:', typeof reason === 'string' ? reason : JSON.stringify(reason))
  })
  bot.on('error', (err) => log('Xəta:', err.code || err.message))
  bot.once('end', (reason) => {
    log('Bağlantı kəsildi:', reason)
    scheduleReconnect()
  })
}

function shutdown(why) {
  if (stopping) return
  stopping = true
  log('Bağlanır:', why)
  clearTimers()
  try {
    if (bot) bot.quit()
  } catch (_) {}
  setTimeout(() => process.exit(0), 500)
}

// Heç bir gözlənilməz xəta botu söndürməsin
process.on('uncaughtException', (e) => log('uncaught:', e.message))
process.on('unhandledRejection', (e) => log('unhandled:', e && e.message))
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

if (CONFIG.http.enabled) {
  require('http')
    .createServer((req, res) => res.end('bot isleyir'))
    .listen(CONFIG.http.port)
}

// 'ip' və ya 'ip:port' -> { host, port }
function parseAddress(addr) {
  const m = String(addr).trim().match(/^(.+?)(?::(\d{1,5}))?$/)
  return { host: m[1], port: m[2] ? Number(m[2]) : 25565 }
}

function askAddress() {
  return new Promise((resolve) => {
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout })
    rl.question('Server IP (ip və ya ip:port): ', (a) => {
      rl.close()
      resolve(a)
    })
  })
}

async function main() {
  let addr = process.env.MC_ADDRESS || CONFIG.server.address
  if (!addr || addr === 'BURAYA_IP_YAZ') {
    if (!process.stdin.isTTY) {
      log('IP yazılmayıb. bot.js içində server.address yerini doldur.')
      process.exit(1)
    }
    addr = await askAddress()
  }
  Object.assign(CONFIG.server, parseAddress(addr))
  start()
}

main()
