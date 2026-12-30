// Only in this artifact: which report answers which question, and for whom.
import Link from "next/link";

const PAIRS = [
  ["Barang ada di mana sekarang?", ["wip-balance", "Saldo Produksi", "Berapa gram di Unit atau barang ini"], ["wip-value", "Saldo Nilai Produksi", "Berapa rupiah nilai WIP-nya"]],
  ["Apa yang terjadi pada barang?", ["production-card", "Kartu Produksi", "Riwayat gram: masuk, keluar, pindah tahap"], ["production-value-card", "Kartu Nilai Produksi", "Riwayat nilai setiap No. Stok"]],
  ["Dari mana asalnya, ke mana perginya?", ["trace", "Telusur Produksi", "Silsilah No. Stok, mundur sampai gudang dan maju sampai hasil"], null],
  ["Berapa HPP partai ini, dan kenapa?", null, ["partai-card", "Kartu Partai", "Biaya, susut dan QC gagal yang membentuk HPP per gram"]],
];
const Cell = ({ c }) => (c ? <><Link className="lab" href={`/production/report/${c[0]}`}>{c[1]}</Link><span className="rsub" style={{ whiteSpace: "normal", fontFamily: "inherit" }}>{c[2]}</span></> : <span className="dash">—</span>);

export function Guide() {
  return (
    <>
      <div className="ph">
        <div className="crumb"><span className="cur">Panduan Laporan</span></div>
        <div className="ph-row"><h1>Panduan Laporan Produksi</h1></div>
      </div>
      <div className="card">
        <div className="card-b">
          <div className="tw">
            <table className="grid" style={{ minWidth: 760, tableLayout: "fixed" }}>
              <thead><tr><th style={{ width: "28%" }}>Pertanyaan</th><th>Laporan Jumlah · orang produksi</th><th>Laporan Nilai · finance</th></tr></thead>
              <tbody>
                {PAIRS.map(([q, a, b]) => <tr key={q} style={{ cursor: "default" }}><td><b>{q}</b></td><td><Cell c={a} /></td><td><Cell c={b} /></td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <p className="foot-note">Kedua sisi membaca buku produksi yang sama, jadi gram di kiri selalu sama dengan gram di kanan. Laporan Jumlah tidak pernah menampilkan harga. Halaman ini hanya ada di artifact.</p>
    </>
  );
}
