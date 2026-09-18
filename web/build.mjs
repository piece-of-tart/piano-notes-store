import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const script = await readFile("app.js");
const hash = createHash("sha256").update(script).digest("hex").slice(0, 12);
const filename = `app.${hash}.js`;
const page = await readFile("index.html", "utf8");

await mkdir("dist", { recursive: true });
await writeFile(`dist/${filename}`, script);
await writeFile("dist/index.html", page.replace("app.js", filename));
