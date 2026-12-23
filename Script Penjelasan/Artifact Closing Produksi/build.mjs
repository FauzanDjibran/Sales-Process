// Builds closing.html: the application's globals.css verbatim, the shared
// components of the Rencana Produksi artifact, and makloon.js.
import { readFileSync, writeFileSync } from "node:fs";
const here = new URL(".", import.meta.url);
const root = new URL("../../", here);
const read = (p, base = root) => readFileSync(new URL(p, base), "utf8");
const old = read("Script Penjelasan/Artifact Rencana Produksi/rencana-produksi.html").split("\n");
const at = (s) => old.findIndex((l) => l.startsWith(s));
const icons = old.slice(at("const ICON_PATHS"), at("// ENGINE START")).join("\n");
const comps = [...old.slice(at("const { useState"), at("const Icon = ") + 1), ...old.slice(at("function Popup("), at("const RecordHistory = ") + 1)].join("\n")
  // makloon.js carries the register as the application draws it.
  .replace(/^function DocumentRegister\([\s\S]*?\n}\n(?=const RecordHistory)/m, "")
  .replace(/^const Field = .*\n/m, "")
  // The application's Dialog takes headExtra (a search box) beside its title.
  .replace("function Dialog({ icon, tone = \"brand\", title, subtitle, width = 760, onClose, foot, children })", "function Dialog({ icon, tone = \"brand\", title, subtitle, width = 760, onClose, foot, headExtra, children })")
  .replace("<${Icon} name=${icon} /></span><div className=\"t\"><h3>${title}</h3>${subtitle ? html`<p>${subtitle}</p>` : null}</div><button", "<${Icon} name=${icon} size=${16} /></span><div className=\"t\"><h3>${title}</h3>${subtitle ? html`<p>${subtitle}</p>` : null}</div>${headExtra}<button");
const css = read("src/app/globals.css").replace(/--f:var\(--font-jakarta\)/, "--f:'Plus Jakarta Sans'").replace(/--f-mono:var\(--font-jetbrains-mono\)/, "--f-mono:'JetBrains Mono'");
const extra = `
/* Artifact only: the page is the whole viewport. */
html,body,#root{height:100%}
.count.over b,.rsub.over{color:var(--warn)}
.cbh .cbo2{white-space:pre}
`;
const page = `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Closing Biaya Produksi</title>
<meta name="claude:search" content="Simulasi penutupan biaya produksi sebuah ERP: per fiscal period, biaya standar dari dokumen produksi dibandingkan biaya aktual, variansnya dibagi per line produksi dan dijurnal.">

<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&display=swap">
<style>${css}${extra}</style></head><body>
<div id="root"></div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js"></script>
<script src="https://unpkg.com/htm@3.1.1/dist/htm.umd.js"></script>
<script>
${icons}
${comps}
${read("closing.js", here)}
</script></body></html>
`;
writeFileSync(new URL("closing.html", here), page);
console.log("closing.html", page.length, "bytes");
