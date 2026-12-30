// Builds laporan-nilai-produksi.html from the application's own components and globals.css: `node build.mjs`.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const here = fileURLToPath(new URL(".", import.meta.url)), root = fileURLToPath(new URL("../../", import.meta.url));
const stubs = `${here}stubs.jsx`;
const out = await build({
  entryPoints: [`${here}main.jsx`], bundle: true, write: false, format: "iife", jsx: "automatic", charset: "utf8", legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
  alias: { "next/link": stubs, "next/navigation": stubs, "@/app/actions/book-entries": stubs, "@/app/actions/auth": stubs, "@": `${root}src` },
});
const css = readFileSync(`${root}src/app/globals.css`, "utf8").replace("var(--font-jakarta)", "'Plus Jakarta Sans'").replace("var(--font-jetbrains-mono)", "'JetBrains Mono'");
writeFileSync(`${here}laporan-nilai-produksi.html`, `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Laporan produksi</title>
<meta name="claude:search" content="Simulasi enam laporan produksi sebuah aplikasi pabrik: Saldo, Kartu dan Telusur Produksi untuk jumlah, serta Kartu Partai, Kartu Nilai dan Saldo Nilai Produksi untuk nilai. Pembaca membuka satu partai untuk melihat history dokumen, qty, biaya dan HPP berjalannya, lalu kartu nilai setiap No. Stok dan saldo bernilai per unit atau barang. Tampilannya aplikasi bisnis dengan menu samping, memakai data contoh.">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap">
<style>${css}
:root{color-scheme:light}</style></head><body><div id="root"></div>
<script>${out.outputFiles[0].text.replaceAll("</script", "<\\/script")}</script></body></html>
`);
