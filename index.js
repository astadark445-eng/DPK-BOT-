const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
} = require("@whiskeysockets/baileys");
const pino = require("pino");
const fs = require("fs");
const path = require("path");
const { BOT_NUMBER, OWNER, PREFIX, BOT_NAME, SLOGAN } = require("./config");

const LOGO = path.join(__dirname, "assets", "logo.png");
const PP_FLAG = path.join(__dirname, "session", ".pp_done");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (jid) => jid.split("@")[0].split(":")[0];

// Définit le logo comme photo de profil du bot (une seule fois)
async function setProfilePicture(sock) {
  try {
    if (fs.existsSync(PP_FLAG) || !fs.existsSync(LOGO)) return;
    await sock.updateProfilePicture(sock.user.id, fs.readFileSync(LOGO));
    fs.writeFileSync(PP_FLAG, "ok");
    console.log("🖼️ Photo de profil définie");
  } catch (e) {
    console.log("Photo de profil non définie :", e.message);
  }
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState("session");
  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
  });

  if (!sock.authState.creds.registered) {
    await sleep(3000);
    const code = await sock.requestPairingCode(BOT_NUMBER);
    console.log(`${BOT_NAME} code de jumelage:`, code);
  }

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
    if (connection === "open") {
      console.log(`✅ ${BOT_NAME} connecté`);
      setProfilePicture(sock);
    }
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) start();
      else console.log("Déconnecté. Supprimez le dossier « session » puis relancez.");
    }
  });

  sock.ev.on("messages.upsert", async ({ messages }) => {
    const m = messages[0];
    if (!m?.message || m.key.fromMe) return;

    const from = m.key.remoteJid;
    const sender = clean(m.key.participant || from);
    const text =
      m.message.conversation || m.message.extendedTextMessage?.text || "";
    if (!text.startsWith(PREFIX)) return;
    const cmd = text.slice(PREFIX.length).trim().split(/\s+/)[0].toLowerCase();

    if (cmd === "menu" || cmd === "help") {
      const caption =
        `👑 *${BOT_NAME}* 👑\n_${SLOGAN}_\n\n` +
        `• ${PREFIX}menu — liste des commandes\n` +
        `• ${PREFIX}ping — tester le bot\n` +
        `• ${PREFIX}kickall — retirer tous les membres (admins/propriétaires uniquement)`;
      if (fs.existsSync(LOGO))
        return sock.sendMessage(from, { image: fs.readFileSync(LOGO), caption });
      return sock.sendMessage(from, { text: caption });
    }

    if (cmd === "ping") {
      return sock.sendMessage(from, { text: `🏓 ${BOT_NAME} actif !` }, { quoted: m });
    }

    if (cmd === "kickall") {
      if (!from.endsWith("@g.us"))
        return sock.sendMessage(from, { text: "❌ Cette commande fonctionne uniquement dans un groupe." });

      const meta = await sock.groupMetadata(from);
      const admins = meta.participants.filter((p) => p.admin).map((p) => clean(p.id));
      const botId = clean(sock.user.id);

      if (!OWNER.includes(sender) && !admins.includes(sender))
        return sock.sendMessage(from, { text: "❌ Réservé aux admins et aux propriétaires du bot." });
      if (!admins.includes(botId))
        return sock.sendMessage(from, { text: "❌ Le bot doit d'abord être admin du groupe." });

      const targets = meta.participants.filter((p) => !p.admin).map((p) => p.id);

      await sock.sendMessage(from, { text: `⚔️ ${BOT_NAME} retire ${targets.length} membres...` });
      for (let i = 0; i < targets.length; i += 5) {
        await sock.groupParticipantsUpdate(from, targets.slice(i, i + 5), "remove");
        await sleep(2000);
      }
      await sock.sendMessage(from, { text: "✅ Terminé." });
    }
  });
}

start();
