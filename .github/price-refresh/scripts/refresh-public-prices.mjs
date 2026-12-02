// Update each store independently, retaining its last published snapshot on failure.
import {readFile, writeFile, rename} from "node:fs/promises";
import {latestPublicShelf} from "../server/moscow-prices.mjs";

const [catalogPath, rulesPath, observationsPath] = process.argv.slice(2);
const source = await readFile(catalogPath, "utf8"), marker = "const referenceCatalogs = ";
const split = source.indexOf(marker);
if (split < 0) throw Error("В файле нет московских витрин");
const shelves = JSON.parse(source.slice(split + marker.length).trim().replace(/;$/, ""));
const rules = JSON.parse(await readFile(rulesPath, "utf8"));
const incoming = JSON.parse(await readFile(observationsPath, "utf8"));
let confirmed = 0, changed = false;
for (const [id, config] of Object.entries(rules)) {
  try {
    const shelf = latestPublicShelf(config, incoming[id]);
    const old = shelves[id];
    if (old && (shelf.checkedOn < old.checkedOn ||
        (shelf.checkedOn === old.checkedOn && shelf.checkedAt < old.checkedAt))) {
      console.log(id, "Уже опубликован более поздний снимок", old.checkedOn);
    } else if (JSON.stringify(old) !== JSON.stringify(shelf)) {
      shelves[id] = shelf;
      changed = true;
    }
    confirmed++;
    console.log(id, shelf.address, new Date(shelf.checkedAt).toISOString(), Object.keys(shelf.products).length);
  } catch (error) {
    console.error("::warning::" + id + " — " + error.message);
  }
}
if (!confirmed) throw Error("Свежие московские цены не подтверждены");
if (changed) {
  const updated = source.slice(0, split) + marker + JSON.stringify(shelves) + ";";
  await writeFile(catalogPath + ".tmp", updated);
  await rename(catalogPath + ".tmp", catalogPath);
}
