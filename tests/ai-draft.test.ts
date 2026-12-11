import assert from "node:assert/strict";
import test from "node:test";
import {
  extractJsonText,
  COHERE_DEFAULT_ROUNDUP_MAX_TOKENS,
  COHERE_DEFAULT_SINGLE_MAX_TOKENS,
  GROQ_DEFAULT_ROUNDUP_MAX_TOKENS,
  parseGroqOtpmSafeTokens,
  rankCohereModels,
  rankGeminiModels,
  rankGroqModels,
  rankOpenRouterFreeModels,
  OPENROUTER_DEFAULT_ROUNDUP_MAX_TOKENS,
  OPENROUTER_DEFAULT_SINGLE_MAX_TOKENS,
  validateAndRepairDraft,
} from "../src/lib/ai-draft";

test("Groq default roundup max_tokens fits under 1000 OTPM and OTPM parser downshifts safely", () => {
  assert.ok(GROQ_DEFAULT_ROUNDUP_MAX_TOKENS < 1_000);
  const productionError =
    "Request too large for model `qwen/qwen3.8-27b` in organization `org_01m7hf6bgaedp8rve4xp16vvn3` service tier `on_demand` on output tokens per minute (OTPM): Limit 1000, Requested 1600. The request's expected output tokens exceed the enforced limit";
  const safe = parseGroqOtpmSafeTokens(productionError);
  assert.equal(safe, 920);
  const productionRateLimit =
    "Rate limit reached on output tokens per minute (OTPM): Limit 1000, Used 244, Requested 850. Please try again in 5.64s.";
  assert.equal(parseGroqOtpmSafeTokens(productionRateLimit), 676);
  assert.equal(parseGroqOtpmSafeTokens("Rate limit reached for RPM"), null);
});

test("Cohere model ranking honors a valid preference, favors compact Command chat models, and excludes non-chat endpoints", () => {
  assert.equal(COHERE_DEFAULT_ROUNDUP_MAX_TOKENS, 1_300);
  assert.equal(COHERE_DEFAULT_SINGLE_MAX_TOKENS, 900);
  const ranked = rankCohereModels([
    "command-a-03-2025",
    "command-r-plus-08-2024",
    "command-r-08-2024",
    "command-r7b-12-2024",
    "embed-english-v3.0",
    "command-rerank-08-2024",
    "command-a-nightly",
  ], "command-a-03-2025");
  assert.deepEqual(ranked, [
    "command-a-03-2025",
    "command-r7b-12-2024",
    "command-r-plus-08-2024",
    "command-r-08-2024",
  ]);
  assert.deepEqual(rankCohereModels(["embed-english-v3.0", "rerank-english-v3.0"]), []);
});

test("rankGeminiModels prioritizes Gemini 3.x flash-lite/flash ahead of legacy 2.5 and drops 2.0/non-text models", () => {
  const ranked = rankGeminiModels([
    "models/gemini-2.0-flash",
    "models/gemini-2.5-flash",
    "models/gemini-2.5-flash-lite",
    "models/gemini-2.5-flash-image",
    "models/gemini-3.1-flash-lite",
    "models/gemini-3.5-flash-lite",
    "models/gemini-embedding-001",
  ]);
  assert.deepEqual(ranked, [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
  ]);
});

test("OpenRouter defaults stay bounded and model discovery only permits free models", () => {
  assert.equal(OPENROUTER_DEFAULT_ROUNDUP_MAX_TOKENS, 1_100);
  assert.equal(OPENROUTER_DEFAULT_SINGLE_MAX_TOKENS, 850);
  const available = [
    "openai/gpt-4o",
    "meta-llama/llama-3.3-70b-instruct:free",
    "google/gemma-3-27b-it:free",
    "deepseek/deepseek-r1:free",
    "qwen/qwen-2.5-coder-32b-instruct:free",
    "openrouter/free",
  ];
  const ranked = rankOpenRouterFreeModels(available, "openai/gpt-4o");
  assert.deepEqual(ranked, [
    "meta-llama/llama-3.3-70b-instruct:free",
    "google/gemma-3-27b-it:free",
    "openrouter/free",
    "deepseek/deepseek-r1:free",
  ]);
  assert.equal(ranked.some((model) => !model.endsWith(":free") && model !== "openrouter/free"), false);
});

test("rankGeminiModels refuses non-Flash/paid preferences so the free-tier router cannot be forced to a Pro model", () => {
  const ranked = rankGeminiModels(
    ["models/gemini-3-pro", "models/gemini-3.1-flash-lite"],
    "gemini-3-pro",
  );
  assert.deepEqual(ranked, ["gemini-3.1-flash-lite"]);
});

test("rankGroqModels does not misclassify 27b as 7b and excludes guard/whisper models", () => {
  const ranked = rankGroqModels([
    "whisper-large-v3",
    "meta-llama/llama-guard-4-12b",
    "qwen/qwen3.8-27b",
    "llama-3.3-70b-versatile",
    "gemma2-9b-it",
  ]);
  assert.equal(ranked[0], "llama-3.3-70b-versatile");
  assert.ok(ranked.indexOf("gemma2-9b-it") < ranked.indexOf("qwen/qwen3.8-27b"));
  assert.equal(ranked.includes("whisper-large-v3"), false);
});

test("validateAndRepairDraft accepts lean roundup JSON without paragraphs/slidePoints, strips <think>, and repairs minor length/hashtag drift", () => {
  const rawWithThinking = `<think>Mari kita susun 4 berita Bahasa Indonesia dengan rapi.</think>
\`\`\`json
{
  "title": "**Rangkuman Hiburan: Mini Album Luma hingga Panggung Baru PopWave**",
  "context": "Empat pengumuman ini bergerak dari proyek musik hingga panggung festival, jadi tiap detail memberi gambaran berbeda tentang rencana hiburan mendatang.",
  "roundupTitles": [
    "Grup Fiktif Luma Umumkan Mini Album Lima Lagu",
    "Aktor Raka Perankan Tokoh Utama Serial Misteri Enam Episode",
    "Webtoon Nara Resmi Diadaptasi Jadi Tayangan Animasi",
    "Tiket Ludes, Festival Musik PopWave Siapkan Panggung Tambahan"
  ],
  "roundupSummaries": [
    "Grup Luma memastikan proses rekaman mini album berisi lima lagu telah rampung menjelang perilisan bulan depan.",
    "Aktor Raka memerankan tokoh utama serial misteri enam episode yang melakukan proses syuting di tiga kota berbeda.",
    "Penerbit webtoon populer Nara resmi mengumumkan adaptasi animasi setelah komik tersebut berjalan empat tahun.",
    "${"Panitia festival musik PopWave menambah satu panggung baru setelah tiket awal habis terjual dan akan merilis daftar penampil tambahan pekan depan. ".repeat(2)}"
  ],
  "take": "Menurut PopBeez sih, empat pengumuman ini menarik karena industri musik dan adaptasi komik sama-sama agresif membuka proyek baru.",
  "question": "Beezers, dari keempat pengumuman proyek musik, drama misteri, adaptasi webtoon, sampai festival panggung baru ini, mana yang paling bikin kamu penasaran banget?",
  "narration": "Pendek.",
  "hashtags": ["Luma", "Raka", "WebtoonNara", "PopWave"]
}
\`\`\``;

  assert.ok(extractJsonText(rawWithThinking).startsWith("{"));
  const result = validateAndRepairDraft(rawWithThinking, {
    roundupCount: 4,
    category: "KPOP",
    originalTitles: [
      "Fictional group Luma announces five-track mini album",
      "Actor Raka stars in six-episode mystery series",
      "Webtoon Nara gets anime adaptation",
      "PopWave music festival adds new stage after sellout",
    ],
  });

  assert.equal(result.caption.includes("*"), false);
  assert.equal(result.roundupTitles?.length, 4);
  assert.equal(result.roundupSummaries?.length, 4);
  assert.ok((result.roundupSummaries?.[3]?.length ?? 0) <= 360);
  assert.ok((result.roundupSummaries?.[3]?.length ?? 0) > 240, "ringkasan informatif yang valid tidak lagi dipotong pada batas lama 240 karakter");
  assert.ok(result.caption.includes(result.take), "sudut editorial roundup ikut muncul di caption, bukan hanya disimpan untuk Reel");
  assert.ok(result.caption.includes("Empat pengumuman ini bergerak"));
  assert.ok(result.caption.indexOf("Empat pengumuman ini bergerak") < result.caption.indexOf("1. "));
  assert.ok(result.caption.indexOf(result.take) > result.caption.indexOf("4. "));
  const roundupTags = result.caption.split(/\n\s*\n/).at(-1)?.split(/\s+/) ?? [];
  assert.ok(roundupTags.length <= 3);
  assert.equal(roundupTags[0], "#PopBeezRoundup");
  assert.doesNotMatch(result.caption, /Beezers, ada 4 kabar panas/);
  assert.ok(result.question.length <= 120);
  assert.ok(result.question.endsWith("?"));
  assert.ok(result.narration.length >= 70);
  assert.ok(result.caption.includes("#PopBeezRoundup"));
});

test("editorial single-post draft uses the requested Indonesian caption structure and caps relevant hashtags", () => {
  const result = validateAndRepairDraft(JSON.stringify({
    title: "Aktor Nara Masuk Serial Misteri Baru",
    hook: "Kabar casting ini membuka babak baru bagi Nara di layar kecil.",
    context: "Serialnya mengikuti penyelidikan yang menghubungkan dua keluarga di sebuah kota pesisir.",
    keyInformation: "Nara telah dikonfirmasi memerankan tokoh utama dalam serial delapan episode yang mulai tayang pada 12 Juni.",
    editorialInsight: "Menurut PopBeez, pilihan cerita dengan dua keluarga memberi ruang untuk membangun konflik lewat hubungan antartokoh, bukan hanya teka-teki kasus.",
    cta: "Beezers, hubungan karakter seperti apa yang paling menarik buat kamu ikuti?",
    narration: "Beezers, Nara akan memerankan tokoh utama dalam serial misteri delapan episode yang mulai tayang 12 Juni. Cerita ini mempertemukan dua keluarga dan membawa penyelidikan ke pusat konflik.",
    hashtags: ["#AktorNara", "#SerialMisteri", "#PopBeez", "#HashtagSpam", "#KabarHiburan"],
  }), { category: "Drama" });

  const blocks = result.caption.split("\n\n");
  assert.equal(blocks.length, 6);
  assert.match(blocks[0]!, /^Kabar casting/);
  assert.match(blocks[1]!, /^Serialnya/);
  assert.match(blocks[2]!, /^Nara telah/);
  assert.match(blocks[3]!, /^Menurut PopBeez/);
  assert.match(blocks[4]!, /^Beezers,/);
  assert.doesNotMatch(result.caption, /(?:HOOK|KONTEKS|INFORMASI UTAMA|EDITORIAL INSIGHT|CTA):/i);
  assert.equal(blocks[5], "#PopBeez #AktorNara #SerialMisteri");
  assert.equal(result.take, "Menurut PopBeez, pilihan cerita dengan dua keluarga memberi ruang untuk membangun konflik lewat hubungan antartokoh, bukan hanya teka-teki kasus.");
  assert.equal(result.question, "Beezers, hubungan karakter seperti apa yang paling menarik buat kamu ikuti?");
  assert.deepEqual(result.carouselSlides, ["Nara telah dikonfirmasi memerankan tokoh utama dalam serial delapan episode yang mulai tayang pada 12 Juni."]);
});

test("editorial single-post draft rejects neutral analysis without an explicit editorial opinion", () => {
  assert.throws(() => validateAndRepairDraft(JSON.stringify({
    title: "Judul Berita Hiburan Baru",
    hook: "Pembukaan menarik yang menjelaskan inti kabar secara langsung.",
    context: "Latar berita yang cukup untuk membantu pembaca memahami pengumuman ini.",
    keyInformation: "Informasi utama yang memuat siapa melakukan apa dengan detail konkret.",
    editorialInsight: "Pilihan ini memberi ruang untuk melihat dampak pada penonton, bukan hanya perubahan jadwal produksi.",
    cta: "Beezers, bagian mana yang paling ingin kamu ikuti?",
    narration: "Beezers, detail kabar ini memberi konteks mengenai cerita baru yang diumumkan dan bagaimana informasi utama itu dapat memengaruhi proyek berikutnya.",
    hashtags: ["#Drama", "#PopBeez"],
  }), { captionFormat: "editorial_single_post" }), /opini redaksi yang jelas/);
});

test("standard single-story draft also rejects an unmarked editorial take", () => {
  assert.throws(() => validateAndRepairDraft(JSON.stringify({
    title: "Kabar Hiburan Baru",
    paragraphs: ["Satu fakta utama tersedia dalam bahan yang sudah dipilih redaksi.", "Konteksnya membantu pembaca memahami perkembangan proyek ini."],
    take: "Perkembangan ini memberi ruang bagi penonton untuk memahami arah proyek dan kemungkinan dampaknya pada cerita berikutnya.",
    narration: "Beezers, perkembangan ini memberi ruang bagi penonton untuk memahami arah proyek dan kemungkinan dampaknya pada cerita berikutnya.",
    question: "Beezers, bagian mana yang paling ingin kamu ikuti?",
    slidePoints: ["Fakta inti dari sumber yang telah diperiksa.", "Konteks tambahan untuk pembaca PopBeez."],
    hashtags: ["#Drama", "#PopBeez", "#Hiburan"],
  }), { captionFormat: "standard" }), /take harus menyatakan opini redaksi secara eksplisit/);
});

test("editorial single-post draft rejects missing relevant topic hashtags", () => {
  assert.throws(() => validateAndRepairDraft(JSON.stringify({
    title: "Judul Berita Hiburan Baru",
    hook: "Pembukaan menarik yang menjelaskan inti kabar secara langsung.",
    context: "Latar berita yang cukup untuk membantu pembaca memahami pengumuman ini.",
    keyInformation: "Informasi utama yang memuat siapa melakukan apa dengan detail konkret.",
    editorialInsight: "Menurut PopBeez, perspektif ini layak dibahas karena terhubung dengan fakta dan memberi analisis baru.",
    cta: "Beezers, bagian mana yang paling ingin kamu ikuti?",
    narration: "Beezers, detail kabar ini memberi konteks mengenai cerita baru yang diumumkan dan bagaimana informasi utama itu dapat memengaruhi proyek berikutnya.",
    hashtags: ["#PopBeez"],
  }), { captionFormat: "editorial_single_post" }), /setidaknya satu hashtag topik yang relevan/);
});

test("validateAndRepairDraft trims one trailing extra roundup summary but rejects larger count drift", () => {
  const summaries = [
    "Grup Luma menyiapkan album mini berisi lima lagu yang dijadwalkan rilis bulan depan.",
    "Aktor Raka membintangi serial misteri enam episode yang menjalani syuting di tiga kota berbeda.",
    "Penerbit mengumumkan adaptasi animasi Webtoon Nara setelah komik itu berjalan selama empat tahun.",
    "Festival PopWave menambah satu panggung setelah tiket awal habis terjual dan menjanjikan daftar penampil tambahan pekan depan.",
  ];
  const draft = {
    title: "Album Mini, Serial Misteri, dan Panggung Festival Baru",
    context: "Empat berita ini datang dari proyek musik, serial, adaptasi, dan festival dengan perkembangan berbeda.",
    roundupTitles: [
      "Grup Luma Siapkan Album Mini Lima Lagu",
      "Aktor Raka Bintangi Serial Misteri Enam Episode",
      "Komik Nara Diadaptasi Menjadi Serial Animasi",
      "Festival PopWave Tambah Panggung Setelah Tiket Ludes",
    ],
    take: "PopBeez rasa empat kabar ini paling menarik karena semuanya menunjukkan langkah konkret menuju proyek hiburan berikutnya.",
    question: "Beezers paling menanti kabar dari Luma atau PopWave?",
    narration: "Beezers, Luma menyiapkan album lima lagu, Raka membintangi serial misteri, Nara menuju animasi, dan PopWave menambah panggung baru.",
    hashtags: ["#PopBeezRoundup", "#Luma", "#Raka", "#Nara", "#PopWave", "#Musik"],
  };
  const extraSummary = "Catatan kelima ini tidak termasuk berita roundup dan harus dibuang agar jumlahnya tetap empat.";
  const input = { roundupCount: 4 };
  const result = validateAndRepairDraft(JSON.stringify({ ...draft, roundupSummaries: [...summaries, extraSummary] }), input);

  assert.deepEqual(result.roundupSummaries, summaries);
  assert.deepEqual(result.carouselSlides, summaries);
  assert.doesNotMatch(result.caption, /Catatan kelima/);
  assert.throws(
    () => validateAndRepairDraft(JSON.stringify({ ...draft, roundupSummaries: [...summaries, extraSummary, extraSummary] }), input),
    /roundupSummaries berisi 6 dari 4 item/,
  );
  assert.throws(
    () => validateAndRepairDraft(JSON.stringify({ ...draft, roundupSummaries: summaries.slice(0, 3) }), input),
    /roundupSummaries berisi 3 dari 4 item/,
  );
});

test("validateAndRepairDraft accepts Indonesian roundup titles with English proper nouns and borrowed terms", () => {
  const roundupTitles = [
    "Klub Live Hongdae Dikejar Inspeksi Ketat Regulasi",
    "Drama Final Table Selesai, Saatnya Beezers Beri Rating",
    "Penyanyi Nara Siapkan Album Baru Minggu Depan",
    "Festival Musik Tambah Panggung Usai Tiket Ludes",
  ];
  const raw = JSON.stringify({
    title: "Kabar Hiburan dan Musik Pekan Ini",
    context: "Empat kabar ini mengajak pembaca melihat perkembangan yang berbeda, dari regulasi tempat hiburan sampai rilisan dan festival musik.",
    roundupTitles,
    roundupSummaries: [
      "Petugas menyasar klub live di Hongdae dalam pemeriksaan yang menyoroti kepatuhan terhadap aturan operasional.",
      "Drama Final Table menutup penayangan dan membuka ruang bagi Beezers untuk memberi penilaian atas cerita akhirnya.",
      "Nara menyiapkan album baru yang akan hadir pekan depan, menambah satu proyek musik dalam jadwal terdekat.",
      "Festival musik menambah satu panggung setelah tiket gelombang awal habis terjual, sementara daftar penampil berikutnya masih dinanti.",
    ],
    take: "Menurut PopBeez, dua kabar ini menarik karena sama-sama mengajak penonton menilai karya dan persiapan acara, meski konteksnya berbeda.",
    question: "Beezers, kabar mana yang paling ingin kamu ikuti perkembangannya?",
    narration: "Beezers, klub di Hongdae menghadapi pemeriksaan regulasi, sementara drama Final Table menutup ceritanya dan mengundang penonton memberi rating. Di sisi musik, Nara bersiap merilis album dan sebuah festival menambah panggung setelah tiket awal ludes.",
    hashtags: ["#PopBeezRoundup", "#Hongdae", "#FinalTable", "#Nara", "#Musik", "#Festival"],
  });

  const result = validateAndRepairDraft(raw, {
    roundupCount: 4,
    category: "Hiburan",
    originalTitles: [
      "Hongdae live club faces strict regulatory inspection",
      "Final Table drama ends, time for Beezers to rate it",
      "Singer Nara prepares new album next week",
      "Music festival adds another stage after tickets sell out",
    ],
  });

  assert.deepEqual(result.roundupTitles, roundupTitles);
});

test("validateAndRepairDraft pinpoints English roundup headlines with an explicit field error", () => {
  const raw = JSON.stringify({
    title: "Kabar Hiburan Pekan Ini",
    roundupTitles: [
      "Grup Luma Umumkan Mini Album Baru Bulan Depan",
      "NCT DREAM Takes 3rd Win For Boogie Woogie On Music Core",
      "Webtoon Nara Diadaptasi Jadi Serial Animasi",
      "Festival PopWave Tambah Panggung Baru",
    ],
    roundupSummaries: [
      "Grup Luma menyiapkan mini album berisi lima lagu baru.",
      "NCT DREAM meraih piala ketiga lewat penampilan panggung terbaru.",
      "Webtoon Nara resmi mendapatkan adaptasi animasi baru.",
      "Festival musik PopWave menambah satu panggung tambahan.",
    ],
    take: "Menurut PopBeez sih, kabar ini seru karena jadwal rilisnya padat.",
    question: "Dari 4 kabar ini mana favoritmu?",
    narration: "Beezers, empat kabar hiburan pekan ini hadir mulai dari Luma sampai festival PopWave.",
    hashtags: ["#PopBeezRoundup", "#Luma", "#NCTDream", "#Nara", "#PopWave", "#Musik"],
  });

  assert.throws(
    () => validateAndRepairDraft(raw, { roundupCount: 4 }),
    /roundupTitles\[2\] belum berbahasa Indonesia/,
  );
});
