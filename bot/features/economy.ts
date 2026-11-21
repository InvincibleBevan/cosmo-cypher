import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "../config";

type Player = { balance: number; dailyAt: number; workedAt: number };
type Store = Record<string, Player>;
const file = path.resolve(config.dataDir, "economy.json");
let queue: Promise<unknown> = Promise.resolve();

function keyFor(jid: string) {
  return createHash("sha256").update(jid).digest("hex");
}

async function load(): Promise<Store> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as Store;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

async function save(data: Store) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(data), { encoding: "utf8", mode: 0o600 });
  await rename(temporary, file);
}

async function updatePlayer(jid: string, update: (player: Player, now: number) => string) {
  let result = "";
  const next = queue.then(async () => {
    const data = await load();
    const key = keyFor(jid);
    const now = Date.now();
    const player = data[key] ?? { balance: 100, dailyAt: 0, workedAt: 0 };
    result = update(player, now);
    data[key] = player;
    await save(data);
  });
  queue = next.catch(() => undefined);
  await next;
  return result;
}

export function economyCommand(jid: string, command: string) {
  if (!config.rpgEnabled) return Promise.resolve("RPG/economy is disabled by the bot owner.");
  return updatePlayer(jid, (player, now) => {
    if (command === "balance") return `You have ${player.balance} virtual stars. They have no cash value.`;
    if (command === "daily") {
      if (now - player.dailyAt < 24 * 60 * 60 * 1000) return "Your daily reward is on cooldown. Try again tomorrow.";
      player.dailyAt = now;
      player.balance += 120;
      return "Daily reward: +120 virtual stars.";
    }
    if (command === "work") {
      if (now - player.workedAt < 60 * 60 * 1000) return "Work is on cooldown. Try again in an hour.";
      player.workedAt = now;
      const reward = 20 + Math.floor(Math.random() * 81);
      player.balance += reward;
      return `You earned ${reward} virtual stars.`;
    }
    return "Use !balance, !daily, or !work.";
  });
}
