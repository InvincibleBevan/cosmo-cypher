import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createMemoryAuthState, decodeSessionId, encodeSessionId } from "../shared/baileys-session";

export async function loadBotAuth() {
  const authFile = path.resolve(process.env.AUTH_STORE_FILE || "./data/cosmo.session");
  let source: string | undefined;
  try {
    source = (await readFile(authFile, "utf8")).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    source = process.env.SESSION_ID?.trim();
  }

  const seed = source ? decodeSessionId(source) : undefined;
  let bundle: ReturnType<typeof createMemoryAuthState>;
  let writeQueue: Promise<void> = Promise.resolve();

  const persist = async () => {
    const write = async () => {
      const directory = path.dirname(authFile);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const temporary = `${authFile}.${process.pid}.tmp`;
      await writeFile(temporary, `${encodeSessionId(bundle.snapshot())}\n`, { encoding: "utf8", mode: 0o600 });
      await rename(temporary, authFile);
    };

    const nextWrite = writeQueue.catch(() => undefined).then(write);
    writeQueue = nextWrite;
    await nextWrite;
  };

  bundle = createMemoryAuthState(seed, persist);
  if (seed) await persist();

  return {
    bundle,
    authFile,
    persist,
    async remove() {
      await writeQueue.catch(() => undefined);
      await Promise.resolve(bundle.state.keys.clear?.()).catch(() => undefined);
      bundle.wipe();
      await writeQueue.catch(() => undefined);
      await unlink(authFile).catch(error => {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      });
    },
  };
}
