"use client";

import { useState, type FormEvent } from "react";
import type {
  OriginalVisualAtmosphere,
  OriginalVisualProvenance,
  OriginalVisualSymbol,
} from "@/lib/original-visual-engine";

type DataKind = "none" | "rating" | "ranking" | "comparison" | "timeline" | "stats" | "infographic";
type Preview = {
  imageDataUrl: string;
  provenance: OriginalVisualProvenance;
  aiFallback: boolean;
  fingerprint: string;
};
type PreviewResponse = {
  error?: string;
  imageDataUrl?: string;
  provenance?: OriginalVisualProvenance;
  aiFallback?: boolean;
};

const ATMOSPHERES: Array<{ value: OriginalVisualAtmosphere; label: string }> = [
  { value: "abstract", label: "Grafis abstrak" },
  { value: "palace", label: "Istana simbolis" },
  { value: "night_city", label: "Kota malam" },
  { value: "rain", label: "Hujan sinematik" },
  { value: "mystery_corridor", label: "Lorong misterius" },
  { value: "dramatic_room", label: "Ruang dramatis" },
  { value: "symbolic_landscape", label: "Lanskap simbolis" },
];

const SYMBOLS: Array<{ value: OriginalVisualSymbol; label: string }> = [
  { value: "crown", label: "Mahkota" },
  { value: "love_letter", label: "Surat cinta" },
  { value: "antique_clock", label: "Jam antik" },
  { value: "sword", label: "Pedang" },
  { value: "flower", label: "Bunga" },
  { value: "key", label: "Kunci" },
  { value: "microphone", label: "Mikrofon" },
  { value: "stage", label: "Panggung" },
  { value: "royal_ornament", label: "Ornamen kerajaan" },
  { value: "mirror", label: "Cermin" },
];

const DATA_EXAMPLES: Record<Exclude<DataKind, "none">, string> = {
  rating: JSON.stringify({
    kind: "rating",
    heading: "GANTI JUDUL CHART",
    scaleMax: 10,
    items: [{ label: "CONTOH — GANTI A", value: 0 }, { label: "CONTOH — GANTI B", value: 0 }],
    sourceLabel: "CONTOH DATA — BELUM TERVERIFIKASI",
    sourceUrl: "https://example.com/rating",
  }, null, 2),
  ranking: JSON.stringify({
    kind: "ranking",
    heading: "RANKING EDITORIAL",
    items: [{ rank: 1, label: "CONTOH — GANTI A", value: "GANTI" }, { rank: 2, label: "CONTOH — GANTI B", value: "GANTI" }],
    sourceLabel: "CONTOH DATA — BELUM TERVERIFIKASI",
    sourceUrl: "https://example.com/ranking",
  }, null, 2),
  comparison: JSON.stringify({
    kind: "comparison",
    heading: "PERBANDINGAN TERUKUR",
    leftLabel: "CONTOH — GANTI A",
    rightLabel: "CONTOH — GANTI B",
    items: [{ label: "GANTI METRIK", leftValue: 0, rightValue: 0, unit: "" }],
    sourceLabel: "CONTOH DATA — BELUM TERVERIFIKASI",
    sourceUrl: "https://example.com/comparison",
  }, null, 2),
  timeline: JSON.stringify({
    kind: "timeline",
    heading: "GANTI JUDUL TIMELINE",
    events: [{ dateLabel: "TAHUN?", label: "CONTOH — GANTI PERISTIWA A" }, { dateLabel: "TAHUN?", label: "CONTOH — GANTI PERISTIWA B" }],
    sourceLabel: "CONTOH DATA — BELUM TERVERIFIKASI",
    sourceUrl: "https://example.com/timeline",
  }, null, 2),
  stats: JSON.stringify({
    kind: "stats",
    heading: "ANGKA UTAMA",
    items: [{ label: "GANTI METRIK", value: "GANTI", unit: "" }],
    sourceLabel: "CONTOH DATA — BELUM TERVERIFIKASI",
    sourceUrl: "https://example.com/stats",
  }, null, 2),
  infographic: JSON.stringify({
    kind: "infographic",
    heading: "INFOGRAFIK RINGKAS",
    items: [{ label: "GANTI BAGIAN", value: "CONTOH — GANTI DATA", symbol: "key" }],
    sourceLabel: "CONTOH DATA — BELUM TERVERIFIKASI",
    sourceUrl: "https://example.com/infographic",
  }, null, 2),
};

const DATA_KINDS: Array<{ value: DataKind; label: string }> = [
  { value: "none", label: "Tipografi & ilustrasi (tanpa angka)" },
  { value: "rating", label: "Rating chart" },
  { value: "ranking", label: "Ranking" },
  { value: "comparison", label: "Perbandingan" },
  { value: "timeline", label: "Timeline" },
  { value: "stats", label: "Statistik" },
  { value: "infographic", label: "Infografik" },
];

function makeFingerprint(input: {
  headline: string;
  subtitle: string;
  eyebrow: string;
  atmosphere: OriginalVisualAtmosphere;
  symbols: OriginalVisualSymbol[];
  dataKind: DataKind;
  dataJson: string;
  useAiBackground: boolean;
}): string {
  return JSON.stringify(input);
}

export function OriginalVisualStudio({ secret }: { secret: string }) {
  const [headline, setHeadline] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [eyebrow, setEyebrow] = useState("POPBEEZ EDITORIAL");
  const [atmosphere, setAtmosphere] = useState<OriginalVisualAtmosphere>("night_city");
  const [symbols, setSymbols] = useState<OriginalVisualSymbol[]>(["royal_ornament"]);
  const [dataKind, setDataKind] = useState<DataKind>("none");
  const [dataJson, setDataJson] = useState("");
  const [useAiBackground, setUseAiBackground] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const fingerprint = makeFingerprint({ headline, subtitle, eyebrow, atmosphere, symbols, dataKind, dataJson, useAiBackground });
  const currentPreview = preview?.fingerprint === fingerprint ? preview : null;

  function changeDataKind(next: DataKind) {
    setDataKind(next);
    setDataJson(next === "none" ? "" : DATA_EXAMPLES[next]);
    setPreview(null);
    setMessage("");
  }

  function toggleSymbol(symbol: OriginalVisualSymbol) {
    setSymbols((current) => {
      if (current.includes(symbol)) return current.filter((item) => item !== symbol);
      if (current.length >= 3) return current;
      return [...current, symbol];
    });
    setPreview(null);
  }

  async function createPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setPreview(null);

    try {
      const brief: Record<string, unknown> = {
        headline,
        subtitle,
        eyebrow,
        atmosphere,
        symbols,
      };
      if (dataKind !== "none") {
        const data = JSON.parse(dataJson) as unknown;
        if (!data || typeof data !== "object" || Array.isArray(data)) {
          throw new Error("Data chart harus berupa satu objek JSON.");
        }
        if ((data as { kind?: unknown }).kind !== dataKind) {
          throw new Error(`Nilai kind di JSON harus cocok dengan pilihan “${dataKind}”.`);
        }
        brief.data = data;
      }

      const submittedFingerprint = fingerprint;
      const response = await fetch("/api/admin/original-visual", {
        method: "POST",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ brief, useAiBackground }),
      });
      const result = await response.json().catch(() => null) as PreviewResponse | null;
      if (!response.ok) throw new Error(result?.error || `Permintaan gagal (HTTP ${response.status}).`);
      if (!result?.imageDataUrl || !result.provenance) throw new Error("Respons preview visual tidak lengkap.");

      setPreview({
        imageDataUrl: result.imageDataUrl,
        provenance: result.provenance,
        aiFallback: Boolean(result.aiFallback),
        fingerprint: submittedFingerprint,
      });
      setMessage(result.aiFallback
        ? "Latar AI tidak tersedia; pratinjau dibuat dengan grafis vektor orisinal."
        : "Pratinjau siap. Periksa data, keterbacaan, konteks, dan label sebelum penggunaan apa pun.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gagal membuat pratinjau visual.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel original-visual-studio">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">STUDIO · VISUAL ORIGINAL</p>
          <h2>Visual tanpa poster atau foto aktor</h2>
          <p className="muted small-note">Susun hook tipografi, simbol, suasana, dan data yang telah diperiksa editor. Studio ini hanya membuat pratinjau lokal untuk diunduh—tidak menyimpan ke database, Blob, antrean, Facebook, atau Instagram.</p>
        </div>
        <span className="format-tag carousel">ILUSTRASI</span>
      </div>

      <div className="original-visual-safety-note">
        <strong>Aturan aset &amp; akurasi</strong>
        <span>Visual ini tidak menerima foto, poster, nama aktor, karakter, atau referensi adegan. Angka dan sumber wajib diverifikasi manusia; label “Ilustrasi” selalu ditambahkan. Foto aktor bukan bagian dari jalur generator ini.</span>
      </div>

      <form className="original-visual-form" onSubmit={(event) => void createPreview(event)}>
        <div className="form-grid">
          <label className="full-field">Headline editorial
            <input value={headline} onChange={(event) => setHeadline(event.target.value)} required minLength={3} maxLength={120} placeholder="Contoh: Mengapa angka ini jadi bahan obrolan?" />
          </label>
          <label className="full-field">Subheadline (opsional)
            <input value={subtitle} onChange={(event) => setSubtitle(event.target.value)} maxLength={140} placeholder="Konteks singkat, tanpa menambah klaim baru" />
          </label>
          <label>Eyebrow
            <input value={eyebrow} onChange={(event) => setEyebrow(event.target.value)} maxLength={32} />
          </label>
          <label>Suasana sinematik
            <select value={atmosphere} onChange={(event) => { setAtmosphere(event.target.value as OriginalVisualAtmosphere); setPreview(null); }}>
              {ATMOSPHERES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
        </div>

        <fieldset className="original-visual-symbol-fieldset">
          <legend>Simbol buatan sendiri · opsional, pilih hingga 3</legend>
          <div className="original-visual-symbol-grid">
            {SYMBOLS.map((item) => (
              <label key={item.value}>
                <input type="checkbox" checked={symbols.includes(item.value)} onChange={() => toggleSymbol(item.value)} disabled={!symbols.includes(item.value) && symbols.length >= 3} />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="form-grid">
          <label className="full-field">Susunan data (opsional)
            <select value={dataKind} onChange={(event) => changeDataKind(event.target.value as DataKind)}>
              {DATA_KINDS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          {dataKind !== "none" && (
            <label className="full-field">Data JSON
              <textarea className="original-visual-json" value={dataJson} onChange={(event) => setDataJson(event.target.value)} rows={13} spellCheck={false} aria-describedby="original-visual-data-help" />
            </label>
          )}
        </div>
        {dataKind !== "none" && <p id="original-visual-data-help" className="muted small-note original-visual-data-help">Template contoh sengaja tidak bisa dirender: ganti semua teks “CONTOH/GANTI”, label sumber, dan URL contoh dengan sumber publik HTTPS yang benar-benar Anda periksa. Generator hanya menggambar data yang Anda masukkan; ia tidak memverifikasi rating, popularitas, ranking, tanggal, atau statistik.</p>}

        <label className="original-visual-ai-toggle">
          <input type="checkbox" checked={useAiBackground} onChange={(event) => { setUseAiBackground(event.target.checked); setPreview(null); }} />
          <span><strong>Gunakan latar ilustrasi AI (opsional)</strong><small>Model hanya menerima pilihan suasana dan simbol—bukan headline, nama, foto, poster, atau teks sumber. Jika tidak tersedia, sistem memakai grafis vektor lokal.</small></span>
        </label>

        <div className="original-visual-actions">
          <button type="submit" className="secondary-button" disabled={busy}>{busy ? "Merender pratinjau…" : "Buat pratinjau"}</button>
          {message && <span className="muted small-note" role="status">{message}</span>}
        </div>
      </form>

      {preview && !currentPreview && <p className="notice error-notice">Isian berubah sejak preview dibuat. Buat preview baru sebelum mengunduh agar gambar cocok dengan isi terakhir.</p>}
      {currentPreview && (
        <div className="original-visual-preview">
          <div className="original-visual-preview-image">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={currentPreview.imageDataUrl} alt={`Ilustrasi editorial: ${headline}`} />
          </div>
          <div className="original-visual-preview-details">
            <strong>Pratinjau siap ditinjau</strong>
            <span>Sumber latar: {currentPreview.provenance.source === "ai_generated_background" ? "ilustrasi generatif + komposisi vektor" : "grafis vektor PopBeez"}</span>
            <span>Label visual: {currentPreview.provenance.illustrationLabel} · Foto aktor/poster sumber: tidak digunakan</span>
            {currentPreview.provenance.commercialTermsReviewRequired && <span className="original-visual-review-warning">Tinjau ketentuan komersial provider AI sebelum memakai hasilnya secara komersial.</span>}
            <span className="muted small-note">Pemeriksaan manusia tetap wajib: validasi angka/sumber, pastikan gambar tidak menyerupai materi promosi atau adegan asli, dan cek label tetap terbaca.</span>
            <a className="primary-button original-visual-download" href={currentPreview.imageDataUrl} download="popbeez-visual-ilustrasi.jpg">Unduh pratinjau JPEG</a>
            <small className="muted">Versi engine {currentPreview.provenance.engineVersion} · render {new Date(currentPreview.provenance.generatedAt).toLocaleString("id-ID")}</small>
          </div>
        </div>
      )}
    </section>
  );
}
