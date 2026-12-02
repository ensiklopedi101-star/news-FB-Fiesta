"use client";

import { useMemo, useState, type FormEvent } from "react";
import type { EditorialAssetUse, EditorialRightsBasis, EditorialRightsStatus } from "@/lib/editorial-evidence";
import type { DramaReviewSymbol } from "@/lib/drama-review-carousel";
import { DRAMA_REVIEW_COVER_HOOK_MAX_CHARS } from "@/lib/drama-review-constants";

type ReviewForm = {
  title: string;
  hook: string;
  genre: string;
  episodeCount: string;
  releaseLabel: string;
  synopsis: string;
  factSourceLabel: string;
  factSourceUrl: string;
  ratingValue: string;
  ratingType: "editorial" | "external";
  ratingSourceLabel: string;
  ratingSourceUrl: string;
  ratingAsOf: string;
  highlights: Array<{ heading: string; text: string; symbol: DramaReviewSymbol }>;
  analysis: string;
  strength: string;
  caveat: string;
  verdict: "recommended" | "watchlist" | "skip";
  verdictCopy: string;
  audienceFit: string;
  question: string;
  atmosphere: "abstract" | "palace" | "night_city" | "rain" | "mystery_corridor" | "dramatic_room" | "symbolic_landscape";
  symbols: DramaReviewSymbol[];
};

type PosterForm = {
  enabled: boolean;
  imageUrl: string;
  sourceUrl: string;
  credit: string;
  assetId: string;
  rightsStatus: EditorialRightsStatus;
  basis: EditorialRightsBasis | "";
  commercialUseAllowed: boolean;
  permittedUses: EditorialAssetUse[];
  proofReference: string;
  reviewedBy: string;
  reviewedAt: string;
  expiresAt: string;
};

type RightsDecision = { allowed: boolean; reasons: string[] } | null;
type Preview = {
  draftId: string;
  expiresAt: string;
  title: string;
  hookRewrite?: { original: string; text: string; model: string };
  images: string[];
  provenance: Record<string, unknown> & {
    heroVisualSource?: "poster" | "ai_generated_illustration" | "cinematic_vector_illustration";
    heroModel?: string;
    commercialTermsReviewRequired?: boolean;
  };
  rights: RightsDecision;
  publishable: boolean;
  fingerprint: string;
};
type ApiResponse = {
  ok?: boolean;
  error?: string;
  detail?: string;
  draftId?: string;
  expiresAt?: string;
  title?: string;
  hookRewrite?: { original: string; text: string; model: string };
  previewImages?: string[];
  provenance?: Record<string, unknown>;
  rights?: RightsDecision;
  publishable?: boolean;
  warning?: string | null;
  id?: string;
  provider?: string;
  mediaFormat?: string;
};

const SYMBOLS: Array<{ value: DramaReviewSymbol; label: string }> = [
  { value: "heart", label: "Hati" },
  { value: "plot", label: "Plot" },
  { value: "star", label: "Bintang" },
  { value: "book", label: "Buku" },
  { value: "mask", label: "Topeng" },
  { value: "feather", label: "Bulu pena" },
  { value: "lightbulb", label: "Ide" },
  { value: "chess", label: "Catur" },
  { value: "rose", label: "Mawar" },
  { value: "hourglass", label: "Jam pasir" },
];
const USE_OPTIONS: Array<{ value: EditorialAssetUse; label: string }> = [
  { value: "facebook_publish", label: "Publikasi Facebook" },
  { value: "instagram_publish", label: "Publikasi Instagram" },
  { value: "blob_storage", label: "Penyimpanan Blob untuk slide" },
  { value: "carousel_derivative", label: "Turunan desain carousel" },
];
const RIGHTS_BASES: Array<{ value: EditorialRightsBasis; label: string }> = [
  { value: "owned", label: "Aset milik PopBeez" },
  { value: "written_permission", label: "Izin tertulis" },
  { value: "license", label: "Lisensi" },
  { value: "public_domain", label: "Domain publik (sudah diverifikasi)" },
];
const ATMOSPHERES = [
  { value: "mystery_corridor", label: "Lorong misterius" },
  { value: "palace", label: "Istana simbolis" },
  { value: "night_city", label: "Kota malam" },
  { value: "rain", label: "Hujan sinematik" },
  { value: "dramatic_room", label: "Ruang dramatis" },
  { value: "symbolic_landscape", label: "Lanskap simbolis" },
  { value: "abstract", label: "Grafis abstrak" },
] as const;

function blankReview(): ReviewForm {
  return {
    title: "",
    hook: "",
    genre: "",
    episodeCount: "",
    releaseLabel: "",
    synopsis: "",
    factSourceLabel: "",
    factSourceUrl: "",
    ratingValue: "",
    ratingType: "editorial",
    ratingSourceLabel: "",
    ratingSourceUrl: "",
    ratingAsOf: "",
    highlights: [
      { heading: "", text: "", symbol: "star" },
      { heading: "", text: "", symbol: "plot" },
      { heading: "", text: "", symbol: "heart" },
    ],
    analysis: "",
    strength: "",
    caveat: "",
    verdict: "recommended",
    verdictCopy: "",
    audienceFit: "",
    question: "",
    atmosphere: "mystery_corridor",
    symbols: ["hourglass", "rose", "heart"],
  };
}

function blankPoster(): PosterForm {
  return {
    enabled: true,
    imageUrl: "",
    sourceUrl: "",
    credit: "",
    assetId: "drama-review-poster",
    rightsStatus: "unknown",
    basis: "",
    commercialUseAllowed: false,
    permittedUses: [],
    proofReference: "",
    reviewedBy: "",
    reviewedAt: "",
    expiresAt: "",
  };
}

function toIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function dateLabel(value: string): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(date) : value;
}

export function DramaReviewStudio({ secret, schemaReady }: { secret: string; schemaReady: boolean }) {
  const [review, setReview] = useState<ReviewForm>(blankReview);
  const [poster, setPoster] = useState<PosterForm>(blankPoster);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [humanReviewed, setHumanReviewed] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [useAiIllustration, setUseAiIllustration] = useState(false);
  const [aiTermsConfirmed, setAiTermsConfirmed] = useState(false);
  const [reviewer, setReviewer] = useState("");

  const payload = useMemo(() => {
    const result: Record<string, unknown> = {
      title: review.title,
      hook: review.hook,
      genre: review.genre,
      releaseLabel: review.releaseLabel,
      synopsis: review.synopsis,
      factSourceLabel: review.factSourceLabel,
      factSourceUrl: review.factSourceUrl,
      ...(review.ratingValue.trim() ? { ratingValue: Number(review.ratingValue) } : {}),
      ratingType: review.ratingType,
      highlights: review.highlights,
      analysis: review.analysis,
      strength: review.strength,
      caveat: review.caveat,
      verdict: review.verdict,
      verdictCopy: review.verdictCopy,
      audienceFit: review.audienceFit,
      question: review.question,
      atmosphere: review.atmosphere,
      symbols: review.symbols,
    };
    if (review.episodeCount.trim()) result.episodeCount = Number(review.episodeCount);
    if (review.ratingType === "external") {
      result.ratingSourceLabel = review.ratingSourceLabel;
      result.ratingSourceUrl = review.ratingSourceUrl;
      result.ratingAsOf = review.ratingAsOf;
    }
    if (poster.enabled) {
      result.poster = {
        imageUrl: poster.imageUrl,
        sourceUrl: poster.sourceUrl,
        credit: poster.credit,
        rights: {
          assetId: poster.assetId,
          sourceUrl: poster.sourceUrl,
          rightsStatus: poster.rightsStatus,
          ...(poster.basis ? { basis: poster.basis } : {}),
          commercialUseAllowed: poster.commercialUseAllowed,
          permittedUses: poster.permittedUses,
          ...(poster.proofReference.trim() ? { proofReference: poster.proofReference.trim() } : {}),
          ...(poster.reviewedBy.trim() ? { reviewedBy: poster.reviewedBy.trim() } : {}),
          ...(toIso(poster.reviewedAt) ? { reviewedAt: toIso(poster.reviewedAt) } : {}),
          ...(toIso(poster.expiresAt) ? { expiresAt: toIso(poster.expiresAt) } : {}),
        },
      };
    }
    return result;
  }, [review, poster]);
  const fingerprint = JSON.stringify({ payload, useAiIllustration: !poster.enabled && useAiIllustration });
  const activePreview = preview?.fingerprint === fingerprint ? preview : null;
  const canPublish = Boolean(activePreview?.publishable
    && humanReviewed
    && reviewer.trim().length >= 2
    && (!poster.enabled || rightsConfirmed)
    && (!activePreview.provenance.commercialTermsReviewRequired || aiTermsConfirmed));

  function updateReview<K extends keyof ReviewForm>(key: K, value: ReviewForm[K]) {
    setReview((current) => ({ ...current, [key]: value }));
  }

  function updatePoster<K extends keyof PosterForm>(key: K, value: PosterForm[K]) {
    setPoster((current) => ({ ...current, [key]: value }));
  }

  function toggleUse(use: EditorialAssetUse) {
    setPoster((current) => ({
      ...current,
      permittedUses: current.permittedUses.includes(use)
        ? current.permittedUses.filter((item) => item !== use)
        : [...current.permittedUses, use],
    }));
  }

  function toggleSymbol(symbol: DramaReviewSymbol) {
    setReview((current) => {
      if (current.symbols.includes(symbol)) return { ...current, symbols: current.symbols.filter((item) => item !== symbol) };
      if (current.symbols.length >= 3) return current;
      return { ...current, symbols: [...current.symbols, symbol] };
    });
  }

  async function requestApi(body: Record<string, unknown>): Promise<ApiResponse> {
    const response = await fetch("/api/admin/drama-review", {
      method: "POST",
      cache: "no-store",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({})) as ApiResponse;
    if (!response.ok) throw new Error(result.error || result.detail || `Permintaan gagal (HTTP ${response.status}).`);
    return result;
  }

  async function createPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schemaReady) {
      setMessage("Skema editorial belum siap. Jalankan migrasi yang ditampilkan di atas sebelum membuat draf.");
      return;
    }
    setBusy(true);
    setMessage("");
    setPreview(null);
    setHumanReviewed(false);
    setRightsConfirmed(false);
    setAiTermsConfirmed(false);
    try {
      const submittedFingerprint = fingerprint;
      const result = await requestApi({ action: "preview", review: payload, useAiIllustration: !poster.enabled && useAiIllustration });
      if (!result.draftId || !result.previewImages?.length) throw new Error("Server tidak mengembalikan pratinjau lengkap.");
      setPreview({
        draftId: result.draftId,
        expiresAt: result.expiresAt ?? "",
        title: result.title ?? review.title,
        ...(result.hookRewrite ? { hookRewrite: result.hookRewrite } : {}),
        images: result.previewImages,
        provenance: result.provenance ?? {},
        rights: result.rights ?? null,
        publishable: Boolean(result.publishable),
        fingerprint: submittedFingerprint,
      });
      setMessage(result.warning ?? "Pratinjau enam slide siap. Periksa fakta, sumber, poster, dan hak aset sebelum menerbitkan.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gagal membuat pratinjau review.");
    } finally {
      setBusy(false);
    }
  }

  async function publishPreview() {
    if (!activePreview || !canPublish) return;
    if (!window.confirm(`Terbitkan carousel review “${activePreview.title}” melalui jalur publikasi hiburan yang sudah diatur?`)) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await requestApi({
        action: "publish",
        draftId: activePreview.draftId,
        confirmHumanReviewed: true,
        ...(poster.enabled ? { confirmAssetRights: true } : {}),
        ...(activePreview.provenance.commercialTermsReviewRequired ? { confirmAiTerms: true } : {}),
        reviewer: reviewer.trim(),
      });
      setMessage(result.detail ?? `Review dikirim ke ${result.provider ?? "jalur publikasi"}${result.mediaFormat ? ` sebagai ${result.mediaFormat}` : ""}.`);
      setPreview(null);
      setHumanReviewed(false);
      setRightsConfirmed(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gagal menerbitkan review.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel drama-review-studio">
    <div className="panel-heading">
      <div>
        <h2>Drama Review · satu judul, enam slide</h2>
        <p className="muted small-note">Cover, info &amp; sinopsis, tiga highlight, analisis, verdict, lalu CTA komentar—dengan poster pada cover bila dipilih.</p>
      </div>
      <span className="status-tag">Review editorial</span>
    </div>

    <aside className="drama-review-notice">
      <strong>Mockup adalah acuan desain, bukan sumber fakta.</strong>
      <span>Semua sinopsis, rating, genre, episode, tanggal, dan opini diisi redaksi lalu harus dicek manusia. Tulis sinopsis dengan kata-kata sendiri; jangan salin teks atau adegan dari materi sumber. Poster dapat menjadi elemen cover, tetapi wajib dicatat sumber dan hak penggunaannya. Preview saja tidak meluluskan hak poster.</span>
    </aside>

    <form className="drama-review-form" onSubmit={(event) => void createPreview(event)}>
      <fieldset className="drama-review-section">
        <legend>01 · Identitas &amp; informasi drama</legend>
        <div className="form-grid">
          <label>Judul drama<input required minLength={2} maxLength={100} value={review.title} onChange={(event) => updateReview("title", event.target.value)} placeholder="Judul yang ditinjau" /></label>
          <label>Genre<input required minLength={2} maxLength={80} value={review.genre} onChange={(event) => updateReview("genre", event.target.value)} placeholder="Genre menurut sumber yang diperiksa" /></label>
          <label>Jumlah episode (opsional)<input type="number" min={1} max={500} step={1} value={review.episodeCount} onChange={(event) => updateReview("episodeCount", event.target.value)} placeholder="Tidak dicantumkan bila belum pasti" /></label>
          <label>Tanggal/label rilis (opsional)<input maxLength={48} value={review.releaseLabel} onChange={(event) => updateReview("releaseLabel", event.target.value)} placeholder="Contoh: tayang 2026 (verifikasi sumber)" /></label>
          <label className="full-field">Hook cover<input required minLength={8} maxLength={150} value={review.hook} onChange={(event) => updateReview("hook", event.target.value)} placeholder="Sudut pandang orisinal PopBeez, bukan slogan poster" /></label>
          <p className="muted small-note">Hook di atas {DRAMA_REVIEW_COVER_HOOK_MAX_CHARS} karakter akan dikirim terpisah ke model bahasa untuk usulan ringkasan. Versi asli dan usulan ditampilkan berdampingan; editor wajib memeriksa makna. Jika tak dapat diringkas aman, preview ditolak agar hook bisa diedit manual.</p>
          <label className="full-field">Sinopsis versi PopBeez<textarea required minLength={30} maxLength={360} rows={4} value={review.synopsis} onChange={(event) => updateReview("synopsis", event.target.value)} placeholder="Tulis ulang secara ringkas, akurat, dan dengan kata-kata sendiri." /></label>
          <label>Label sumber fakta<input required minLength={2} maxLength={100} value={review.factSourceLabel} onChange={(event) => updateReview("factSourceLabel", event.target.value)} placeholder="Nama penerbit/sumber resmi" /></label>
          <label>Tautan sumber fakta (HTTPS)<input required type="url" value={review.factSourceUrl} onChange={(event) => updateReview("factSourceUrl", event.target.value)} placeholder="https://..." /></label>
        </div>
      </fieldset>

      <fieldset className="drama-review-section">
        <legend>02 · Rating &amp; periode</legend>
        <div className="form-grid">
          <label>Jenis rating<select value={review.ratingType} onChange={(event) => updateReview("ratingType", event.target.value as ReviewForm["ratingType"])}><option value="editorial">Rating opini PopBeez</option><option value="external">Rating dari platform/sumber lain</option></select></label>
          <label>Nilai (0–10)<input type="number" required min={0} max={10} step="0.1" value={review.ratingValue} onChange={(event) => updateReview("ratingValue", event.target.value)} /></label>
          {review.ratingType === "external" && <>
            <label>Nama sumber rating<input required minLength={2} maxLength={100} value={review.ratingSourceLabel} onChange={(event) => updateReview("ratingSourceLabel", event.target.value)} placeholder="Nama platform atau lembaga" /></label>
            <label>Periode/tanggal rating<input required minLength={2} maxLength={40} value={review.ratingAsOf} onChange={(event) => updateReview("ratingAsOf", event.target.value)} placeholder="Tanggal atau periode data" /></label>
            <label className="full-field">Tautan sumber rating<input required type="url" value={review.ratingSourceUrl} onChange={(event) => updateReview("ratingSourceUrl", event.target.value)} placeholder="https://..." /></label>
          </>}
        </div>
        <p className="muted small-note">Rating PopBeez adalah penilaian redaksi, bukan angka eksternal. Rating eksternal wajib menyebut sumber dan periode; sistem tidak memverifikasi isi tautannya secara otomatis.</p>
      </fieldset>

      <fieldset className="drama-review-section">
        <legend>03 · Tiga alasan menonton</legend>
        <div className="drama-review-highlights">
          {review.highlights.map((item, index) => <fieldset className="drama-review-highlight" key={index}>
            <legend>Poin menarik {index + 1}</legend>
            <label>Judul singkat<input required minLength={3} maxLength={48} value={item.heading} onChange={(event) => setReview((current) => ({ ...current, highlights: current.highlights.map((highlight, highlightIndex) => highlightIndex === index ? { ...highlight, heading: event.target.value } : highlight) }))} /></label>
            <label>Uraian<input required minLength={8} maxLength={150} value={item.text} onChange={(event) => setReview((current) => ({ ...current, highlights: current.highlights.map((highlight, highlightIndex) => highlightIndex === index ? { ...highlight, text: event.target.value } : highlight) }))} /></label>
            <label>Simbol<select value={item.symbol} onChange={(event) => setReview((current) => ({ ...current, highlights: current.highlights.map((highlight, highlightIndex) => highlightIndex === index ? { ...highlight, symbol: event.target.value as DramaReviewSymbol } : highlight) }))}>{SYMBOLS.map((symbol) => <option value={symbol.value} key={symbol.value}>{symbol.label}</option>)}</select></label>
          </fieldset>)}
        </div>
      </fieldset>

      <fieldset className="drama-review-section">
        <legend>04 · Analisis &amp; penilaian</legend>
        <div className="form-grid">
          <label className="full-field">Analisis redaksi<textarea required minLength={25} maxLength={480} rows={4} value={review.analysis} onChange={(event) => updateReview("analysis", event.target.value)} placeholder="Argumen orisinal tentang kekuatan dan catatan; hindari klaim tanpa sumber." /></label>
          <label>Kekuatan utama<input required minLength={8} maxLength={190} value={review.strength} onChange={(event) => updateReview("strength", event.target.value)} /></label>
          <label>Catatan/kekurangan (opsional)<input maxLength={190} value={review.caveat} onChange={(event) => updateReview("caveat", event.target.value)} /></label>
          <label>Verdict<select value={review.verdict} onChange={(event) => updateReview("verdict", event.target.value as ReviewForm["verdict"])}><option value="recommended">Layak ditonton</option><option value="watchlist">Masuk watchlist</option><option value="skip">Lewati dulu</option></select></label>
          <label>Cocok untuk<input required minLength={5} maxLength={150} value={review.audienceFit} onChange={(event) => updateReview("audienceFit", event.target.value)} placeholder="Gambarkan selera penonton tanpa stereotip" /></label>
          <label className="full-field">Alasan verdict<textarea required minLength={15} maxLength={220} rows={3} value={review.verdictCopy} onChange={(event) => updateReview("verdictCopy", event.target.value)} /></label>
          <label className="full-field">Pertanyaan untuk kolom komentar<input required minLength={8} maxLength={180} value={review.question} onChange={(event) => updateReview("question", event.target.value)} placeholder="Pancing diskusi, bukan sekadar ajakan like" /></label>
        </div>
      </fieldset>

      <fieldset className="drama-review-section">
        <legend>05 · Gaya visual orisinal</legend>
        <div className="form-grid">
          <label>Suasana latar<select value={review.atmosphere} onChange={(event) => updateReview("atmosphere", event.target.value as ReviewForm["atmosphere"])}>{ATMOSPHERES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        </div>
        <div className="drama-review-symbols" aria-label="Pilih hingga tiga simbol visual">
          {SYMBOLS.map((item) => <label key={item.value}><input type="checkbox" checked={review.symbols.includes(item.value)} onChange={() => toggleSymbol(item.value)} disabled={!review.symbols.includes(item.value) && review.symbols.length >= 3} />{item.label}</label>)}
        </div>
        <label className="drama-review-toggle"><input type="checkbox" checked={useAiIllustration} disabled={poster.enabled || busy} onChange={(event) => { setUseAiIllustration(event.target.checked); setPreview(null); setAiTermsConfirmed(false); }} /><span><strong>Gunakan ilustrasi sinematik AI (opsional)</strong><small>Hanya visual asset yang dibuat. Prompt mengirim kategori genre dan suasana terkontrol—bukan judul, sinopsis, hook, rating, poster, atau nama aktor. Jika provider tidak tersedia, renderer memakai ilustrasi vektor orisinal. Opsi ini aktif saat poster cover dimatikan.</small></span></label>
        <p className="muted small-note">Slide informasi dan analisis memakai komposisi editorial PopBeez; tidak mengambil cuplikan episode. Ilustrasi bukan bukti atau representasi adegan asli dan selalu perlu diperiksa manusia.</p>
      </fieldset>

      <fieldset className="drama-review-section">
        <legend>06 · Poster cover (default aktif)</legend>
        <label className="drama-review-toggle"><input type="checkbox" checked={poster.enabled} onChange={(event) => updatePoster("enabled", event.target.checked)} /><span><strong>Gunakan poster pada cover</strong><small>Poster tampil sebagai elemen visual cover; slide lain memakai desain PopBeez. Cantumkan sumber/kredit dan buktikan cakupan hak sebelum publikasi.</small></span></label>
        {poster.enabled && <>
          <div className="form-grid drama-review-poster-fields">
            <label className="full-field">URL gambar poster (HTTPS)<input type="url" required value={poster.imageUrl} onChange={(event) => updatePoster("imageUrl", event.target.value)} placeholder="https://.../poster.jpg" /></label>
            <label>Tautan halaman sumber poster<input type="url" required value={poster.sourceUrl} onChange={(event) => updatePoster("sourceUrl", event.target.value)} placeholder="Halaman yang menerbitkan/melisensikan aset" /></label>
            <label>Kredit sesuai sumber/lisensi<input required minLength={2} maxLength={100} value={poster.credit} onChange={(event) => updatePoster("credit", event.target.value)} placeholder="Nama pemilik/penerbit/credit" /></label>
            <label>Status hak<select value={poster.rightsStatus} onChange={(event) => updatePoster("rightsStatus", event.target.value as EditorialRightsStatus)}><option value="unknown">Belum diketahui</option><option value="pending">Menunggu pemeriksaan</option><option value="cleared">Sudah mendapat izin</option><option value="denied">Ditolak</option><option value="expired">Kedaluwarsa</option></select></label>
            <label>Dasar hak<select value={poster.basis} onChange={(event) => updatePoster("basis", event.target.value as EditorialRightsBasis | "")}><option value="">Pilih setelah diperiksa</option>{RIGHTS_BASES.map((basis) => <option value={basis.value} key={basis.value}>{basis.label}</option>)}</select></label>
            <label className="full-field">Referensi bukti izin (catatan internal)<input maxLength={500} value={poster.proofReference} onChange={(event) => updatePoster("proofReference", event.target.value)} placeholder="ID dokumen/tiket internal; jangan tempel kontrak atau rahasia" /></label>
            <label>Editor yang meninjau hak<input maxLength={120} value={poster.reviewedBy} onChange={(event) => updatePoster("reviewedBy", event.target.value)} placeholder="Nama/ID editor" /></label>
            <label>Waktu pemeriksaan hak<input type="datetime-local" value={poster.reviewedAt} onChange={(event) => updatePoster("reviewedAt", event.target.value)} /></label>
            <label>Berlaku sampai (opsional)<input type="datetime-local" value={poster.expiresAt} onChange={(event) => updatePoster("expiresAt", event.target.value)} /></label>
          </div>
          <label className="drama-review-toggle"><input type="checkbox" checked={poster.commercialUseAllowed} onChange={(event) => updatePoster("commercialUseAllowed", event.target.checked)} /><span><strong>Izin komersial dinyatakan eksplisit</strong><small>Centang hanya bila bukti/lisensi benar-benar mencakup penggunaan tersebut.</small></span></label>
          <div className="drama-review-use-grid">{USE_OPTIONS.map((option) => <label key={option.value}><input type="checkbox" checked={poster.permittedUses.includes(option.value)} onChange={() => toggleUse(option.value)} />{option.label}</label>)}</div>
          <p className="muted small-note">Sistem memeriksa kelengkapan catatan dan cakupan penggunaan, tetapi tidak dapat mengautentikasi kontrak atau menyimpulkan poster bebas hak. Penyimpanan slide di Blob, turunan carousel, Facebook, dan Instagram harus tercakup.</p>
        </>}
      </fieldset>

      <div className="drama-review-actions">
        <button type="submit" className="secondary-button" disabled={busy || !schemaReady}>{busy ? "Menyusun enam slide…" : "Buat pratinjau enam slide"}</button>
        <span className="muted small-note">Pratinjau tersimpan sebagai draf editorial berumur 24 jam; tidak menerbitkan konten.</span>
      </div>
    </form>

    {message && <p className={`notice ${message.startsWith("Review dikirim") ? "success-notice" : ""}`}>{message}</p>}

    {activePreview && <div className="drama-review-preview">
      <div className="form-title"><strong>{activePreview.title} · pratinjau review</strong><span>Draf berlaku sampai {dateLabel(activePreview.expiresAt)}</span></div>
      {activePreview.hookRewrite && <aside className="drama-review-hook-review" role="note">
        <strong>Hook diringkas otomatis agar muat di cover. Periksa kesetaraan makna sebelum menyetujui.</strong>
        <p><span>Asli:</span> {activePreview.hookRewrite.original}</p>
        <p><span>Usulan:</span> {activePreview.hookRewrite.text}</p>
      </aside>}
      <div className="drama-review-preview-grid">{activePreview.images.map((image, index) => <figure key={`${activePreview.draftId}-${index}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={image} alt={`Pratinjau ${["cover", "informasi", "highlight", "analisis", "verdict", "CTA komentar"][index] ?? "slide"} review drama ${index + 1}`} /><figcaption>{index + 1}/6 · {["Cover", "Info & sinopsis", "Alasan menonton", "Analisis", "Verdict", "Komentar"][index]}</figcaption>
      </figure>)}</div>
      <p className="muted small-note">Visual cover: {activePreview.provenance.heroVisualSource === "poster" ? "poster terlampir" : activePreview.provenance.heroVisualSource === "ai_generated_illustration" ? `ilustrasi AI asset-only${activePreview.provenance.heroModel ? ` · ${activePreview.provenance.heroModel}` : ""}` : "ilustrasi sinematik vektor berbasis genre"}. Teks, logo, dan rating ditambahkan terpisah oleh renderer.</p>
      {activePreview.rights && <div className={activePreview.rights.allowed ? "drama-review-rights-ok" : "drama-review-rights-blocked"}>
        <strong>{activePreview.rights.allowed ? "Catatan hak poster lolos pemeriksaan struktur." : "Poster hanya untuk pratinjau—hak belum lolos."}</strong>
        {!activePreview.rights.allowed && <ul>{activePreview.rights.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
      </div>}
      {!activePreview.publishable && <p className="drama-review-rights-blocked">Publikasi dikunci sampai seluruh izin poster diverifikasi dan cakupan penggunaan dilengkapi. Tanpa poster, review vektor dapat diterbitkan setelah review manusia.</p>}
      <div className="drama-review-confirmations">
        <label><input type="checkbox" checked={humanReviewed} onChange={(event) => setHumanReviewed(event.target.checked)} />Saya sudah meninjau fakta, sumber, seluruh enam slide, dan memastikan ringkasan hook (jika ada) tidak mengubah makna.</label>
        {poster.enabled && <label><input type="checkbox" checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.target.checked)} />Saya sudah memeriksa bukti hak poster serta izinnya untuk kanal/cakupan yang dipilih.</label>}
        {activePreview.provenance.commercialTermsReviewRequired && <label><input type="checkbox" checked={aiTermsConfirmed} onChange={(event) => setAiTermsConfirmed(event.target.checked)} />Saya sudah meninjau ketentuan komersial provider AI dan memeriksa ilustrasi asset-only ini.</label>}
        <label>Nama/ID editor peninjau<input required minLength={2} maxLength={100} value={reviewer} onChange={(event) => setReviewer(event.target.value)} placeholder="Nama editor yang menyetujui review" /></label>
      </div>
      <button type="button" className="primary-button" disabled={busy || !canPublish} onClick={() => void publishPreview()}>{busy ? "Memproses…" : "Terbitkan review yang sudah ditinjau"}</button>
      <p className="muted small-note">Tombol ini memakai jalur publikasi hiburan yang sudah dikonfigurasi. Sistem tidak menghubungi Facebook/Instagram sampai tombol ditekan dan pemeriksaan server lolos.</p>
    </div>}
    {preview && !activePreview && <p className="notice">Isi berubah setelah pratinjau dibuat. Buat pratinjau baru agar yang diterbitkan sama dengan yang ditinjau.</p>}
  </section>;
}
