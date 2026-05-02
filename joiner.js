import fs from "fs/promises";
import path from "path";
import { chromium } from "playwright";

const ROOT = process.cwd();
const LINKS_FILE = path.join(ROOT, "links.txt");
const PROFILE_DIR = path.join(ROOT, "wa-profile");
const SCREENSHOT_DIR = path.join(ROOT, "screenshots");
const RESULTS_FILE = path.join(ROOT, "results.csv");

const SETTINGS = {
  minDelayMs: 8000,
  maxDelayMs: 18000,
  perLinkTimeoutMs: 90000
};

const TEXT = {
  continue: [
    "Continue to WhatsApp Web",
    "Continue to Chat",
    "Continue to chat",
    "Continue on WhatsApp Web",
    "Use WhatsApp Web",
    "Lanjutkan ke chat",
    "Lanjutkan di WhatsApp Web",
    "Gunakan WhatsApp Web"
  ],
  join: [
    "Join Group",
    "Join group",
    "Join Chat",
    "Join chat",
    "Gabung Grup",
    "Gabung grup",
    "Gabung Chat",
    "Gabung chat",
    "Bergabung ke grup",
    "Bergabung ke Grup",
    "Bergabung ke chat",
    "Bergabung ke Chat"
  ],
  alreadyJoined: [
    "already a participant",
    "already joined",
    "you are already in this group",
    "sudah menjadi peserta",
    "sudah bergabung"
  ],
  invalid: [
    "link has expired",
    "invite link has been reset",
    "link is invalid",
    "tautan undangan telah direset",
    "tautan undangan kedaluwarsa",
    "tautan undangan tidak valid"
  ],
  joinedSuccess: [
    "You joined via an invite link",
    "Anda bergabung via tautan undangan",
    "Bergabung via tautan undangan"
  ],
  login: [
    "Log into WhatsApp Web",
    "Scan the QR code",
    "Use WhatsApp on your computer",
    "Link with phone number",
    "pindai kode qr",
    "gunakan whatsapp di komputer anda"
  ],
  loggedIn: [
    "Chats",
    "Search or start a new chat",
    "Search input textbox",
    "New chat",
    "Archived",
    "Ketik pesan",
    "Terenkripsi secara end-to-end",
    "Cari atau mulai chat baru",
    "Chat baru",
    "Diarsipkan"
  ]
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay() {
  return SETTINGS.minDelayMs + Math.floor(Math.random() * (SETTINGS.maxDelayMs - SETTINGS.minDelayMs + 1));
}

function normalizeLink(value) {
  const match = String(value || "").match(/(?:chat\.whatsapp\.com\/|web\.whatsapp\.com\/accept\?code=)([A-Za-z0-9_-]{6,64})/i);
  return match ? `https://chat.whatsapp.com/${match[1]}` : null;
}

function inviteCodeFromLink(link) {
  const match = String(link || "").match(/chat\.whatsapp\.com\/([A-Za-z0-9_-]{6,64})/i);
  return match ? match[1] : "";
}

function toWhatsappWebAcceptUrl(link) {
  const code = inviteCodeFromLink(link);
  return code ? `https://web.whatsapp.com/accept?code=${code}` : link;
}

async function readLinks() {
  const text = await fs.readFile(LINKS_FILE, "utf8");
  const links = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map(normalizeLink)
    .filter(Boolean);

  return [...new Set(links)];
}

async function ensureFiles() {
  await fs.mkdir(SCREENSHOT_DIR, { recursive: true });
  try {
    await fs.access(RESULTS_FILE);
  } catch {
    await fs.writeFile(RESULTS_FILE, "time,link,status,message\n", "utf8");
  }
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

async function appendResult(link, status, message) {
  const row = [new Date().toISOString(), link, status, message].map(csvCell).join(",");
  await fs.appendFile(RESULTS_FILE, `${row}\n`, "utf8");
}

async function bodyText(page) {
  return page.locator("body").innerText({ timeout: 3000 }).catch(() => "");
}

function hasAny(text, patterns) {
  const lower = text.toLowerCase();
  return patterns.some((pattern) => lower.includes(pattern.toLowerCase()));
}

async function clickByText(page, labels, timeout = 5000, options = {}) {
  const { dialogOnly = false } = options;
  for (const label of labels) {
    const escapedLabel = label.replaceAll('"', '\\"');
    const selector = dialogOnly
      ? [
          `[role="dialog"] button:has-text("${escapedLabel}")`,
          `[role="dialog"] [role="button"]:has-text("${escapedLabel}")`,
          `[data-animate-modal-popup="true"] button:has-text("${escapedLabel}")`,
          `[data-animate-modal-popup="true"] [role="button"]:has-text("${escapedLabel}")`
        ].join(", ")
      : [
          `button:has-text("${escapedLabel}")`,
          `[role="button"]:has-text("${escapedLabel}")`,
          `a[role="button"]:has-text("${escapedLabel}")`
        ].join(", ");
    const locator = page.locator(selector).first();
    try {
      await locator.waitFor({ state: "visible", timeout: Math.min(timeout, 2000) });
      await locator.click({ timeout: 5000 });
      return label;
    } catch {
      // Try the next language/label.
    }
  }
  return null;
}

async function looksLikeChat(page) {
  const selectors = [
    "#main",
    "#pane-side",
    "[aria-label='Chat list']",
    "[aria-label='Daftar chat']",
    "footer [contenteditable='true']",
    "[aria-label='Ketik pesan']",
    "[aria-label='Type a message']",
    "div[contenteditable='true'][role='textbox']",
    "[data-testid='conversation-panel-wrapper']"
  ];

  for (const selector of selectors) {
    if (await page.locator(selector).first().isVisible({ timeout: 1500 }).catch(() => false)) {
      return true;
    }
  }

  return false;
}

async function looksLoggedIn(page) {
  const text = await bodyText(page);
  if (await looksLikeChat(page)) {
    return true;
  }

  if (hasAny(text, TEXT.loggedIn)) {
    return true;
  }

  return text.length > 500 && !hasAny(text, TEXT.login);
}

async function waitForLoginIfNeeded(page) {
  await page.goto("https://web.whatsapp.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
  console.log("Jika muncul QR, scan dulu. Script akan menunggu sampai WhatsApp Web terbuka.");

  for (let attempt = 0; attempt < 240; attempt += 1) {
    const text = await bodyText(page);
    if (await looksLoggedIn(page)) {
      console.log("Login WhatsApp Web terdeteksi.");
      return;
    }
    if (hasAny(text, TEXT.login) || text.length < 20) {
      await sleep(2000);
      continue;
    }
    await sleep(2000);
  }

  throw new Error("Login WhatsApp Web belum terdeteksi. Jalankan lagi setelah scan QR selesai.");
}

async function processLink(page, link, index) {
  const startedAt = Date.now();
  console.log(`\n[${index}] Proses: ${link}`);

  await page.goto(toWhatsappWebAcceptUrl(link), { waitUntil: "domcontentloaded", timeout: 60000 });

  let lastStep = "open";
  while (Date.now() - startedAt < SETTINGS.perLinkTimeoutMs) {
    const text = await bodyText(page);

    if (hasAny(text, TEXT.invalid)) {
      return { status: "expired", message: "Link invalid/kedaluwarsa." };
    }

    if (hasAny(text, TEXT.alreadyJoined)) {
      return { status: "already_joined", message: "Akun sudah ada di grup." };
    }

    if (hasAny(text, TEXT.joinedSuccess)) {
      return { status: "joined", message: "WhatsApp menampilkan konfirmasi sudah bergabung." };
    }

    const continued = await clickByText(page, TEXT.continue, 2500);
    if (continued) {
      lastStep = `clicked_continue:${continued}`;
      console.log(`  klik: ${continued}`);
      await page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
      await sleep(4000);
      continue;
    }

    const joined = await clickByText(page, TEXT.join, 2500, { dialogOnly: true });
    if (joined) {
      lastStep = `clicked_join:${joined}`;
      console.log(`  klik: ${joined}`);
      await sleep(7000);
      continue;
    }

    if (lastStep.startsWith("clicked_join") && (await looksLikeChat(page) || hasAny(text, TEXT.loggedIn))) {
      return { status: "joined", message: "Chat grup terbuka setelah klik join." };
    }

    if (await looksLikeChat(page)) {
      lastStep = "chat_open_waiting_join_confirmation";
    }

    await sleep(2500);
  }

  const screenshotName = `failed-${Date.now()}.png`;
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, screenshotName), fullPage: true }).catch(() => {});
  return {
    status: "manual_action_required",
    message: `Timeout pada step ${lastStep}. Screenshot: screenshots/${screenshotName}`
  };
}

async function main() {
  await ensureFiles();
  const links = await readLinks();
  if (!links.length) {
    console.log("links.txt masih kosong. Isi link dulu, satu link per baris.");
    return;
  }

  const browser = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: false,
    viewport: { width: 1366, height: 768 },
    args: ["--ozone-platform=x11"]
  });

  const page = browser.pages()[0] || await browser.newPage();

  try {
    await waitForLoginIfNeeded(page);

    for (let index = 0; index < links.length; index += 1) {
      const link = links[index];
      try {
        const result = await processLink(page, link, index + 1);
        console.log(`  hasil: ${result.status} - ${result.message}`);
        await appendResult(link, result.status, result.message);
      } catch (error) {
        const message = error.message || "Error tidak dikenal.";
        console.log(`  error: ${message}`);
        await appendResult(link, "failed", message);
      }

      if (index < links.length - 1) {
        const delay = randomDelay();
        console.log(`  tunggu ${Math.round(delay / 1000)} detik sebelum link berikutnya...`);
        await sleep(delay);
      }
    }

    console.log("\nSelesai. Cek results.csv untuk hasil.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
