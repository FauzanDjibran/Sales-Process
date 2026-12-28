import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";

import { printAddress, printCity } from "../src/lib/erp/partner-shape";
import { printPdf } from "../src/lib/erp/print-pdf";
import { terbilang } from "../src/lib/erp/terbilang";

const IDR = { label: "IDR", name: "Rupiah" };
const USD = { label: "USD", name: "US Dollar" };

test("terbilang: an amount in words, rupiah whole and a foreign amount with its cents (P428)", () => {
  const cases: [number, string][] = [
    [0, "Nol"],
    [11, "Sebelas"],
    [15, "Lima Belas"],
    [100, "Seratus"],
    [1_000, "Seribu"],
    [2_111, "Dua Ribu Seratus Sebelas"],
    [21_000, "Dua Puluh Satu Ribu"],
    [1_000_000, "Satu Juta"],
    [44_788_500, "Empat Puluh Empat Juta Tujuh Ratus Delapan Puluh Delapan Ribu Lima Ratus"],
    [1_001_000_000_000, "Satu Triliun Satu Miliar"],
  ];
  for (const [n, text] of cases) assert.equal(terbilang(n, IDR), `${text} Rupiah`);
  assert.equal(terbilang(1_250.5, USD), "Seribu Dua Ratus Lima Puluh Dolar Amerika Serikat Lima Puluh Sen");
  assert.equal(terbilang(0.29, USD), "Nol Dolar Amerika Serikat Dua Puluh Sembilan Sen");
});

test("an address prints street first, its city without Kabupaten or Kota (P428)", () => {
  assert.deepEqual(["Kabupaten Klaten", "Kota Surakarta", "Kota Administrasi Jakarta Selatan", "Kotabaru"].map(printCity), ["Klaten", "Surakarta", "Jakarta Selatan", "Kotabaru"]);
  assert.equal(printAddress({ street: "Jl. Veteran No. 12", villageName: "Penumping", districtName: "Laweyan", cityName: "Surakarta", postalCode: "57141" }), "Jl. Veteran No. 12, Penumping, Laweyan, Surakarta 57141");
  assert.equal(printAddress({}), "");
});

describe("the template as a PDF (P428)", () => {
  const pages = async (lines: number, name = "Serum Wajah") => {
    const file = await printPdf({
      template: "Invoice",
      values: { note: "Catatan \u2192 \u6f22", company_name: "PT Uji" },
      images: {},
      lines: Array.from({ length: lines }, (_, i) => ({ line_no: String(i + 1), item_name: name })),
    });
    return (await PDFDocument.load(file)).getPageCount();
  };

  test("as many lines as the template holds fit one page; more run onto further pages", async () => {
    assert.equal(await pages(1), 1);
    assert.equal(await pages(8), 1);
    assert.equal(await pages(60), 3);
  });

  test("a name too long for its cell makes the row taller instead of being cut", async () => {
    assert.ok((await pages(12, "Serum Wajah Vitamin C ".repeat(12))) > (await pages(12)));
  });
});
