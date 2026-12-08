#!/usr/bin/env node
/**
 * check-forbidden-words — grep CI kata terlarang + banned-field (F-11, QA Gate 2).
 *
 * Sumber pola:
 *  - `docs/gate2/forbidden-words.txt` (A5): satu pola per baris, kategori
 *    dari judul seksi — HARD / CONTEXT = CI merah, REVIEW = peringatan.
 *  - `docs/gate2/banned-fields.md` §3.3 + §3.3b: regex banned-field (HARD).
 *
 * Ruang lingkup (banned-fields.md §3.2): `supabase/migrations/*.sql`,
 * `**\/*.ts`, `**\/*.tsx`, `**\/*.json` — di sini direktori app/,
 * components/, hooks/, lib/, modules/, supabase/migrations/ (docs/
 * tidak dipindai: kata CONTEXT seperti KPU/Bupati memang hanya boleh
 * di dokumen legal). `package-lock.json` dikecualikan (metadata dependensi).
 *
 * Komentar BUKAN pelanggaran (F-10, QA Gate 2): 9 hit QA atas
 * forbidden-words semuanya ada di komentar (`checkout`, `terverifikasi`
 * dalam konteks billing/verifikasi manual yang sah). Karena itu pola
 * HARD/CONTEXT/banned-field dicocokkan pada isi TANPA komentar; hit yang
 * hanya ada di komentar tetap dicetak sebagai PERINGATAN (terlihat, tidak
 * disembunyikan) supaya reviewer bisa meninjaunya. Pola REVIEW selalu
 * peringatan saja, di mana pun muncul.
 *
 * Keluar 1 bila ada hit HARD/CONTEXT/banned-field di luar komentar.
 * Dipakai `npm run check:forbidden-words` dan di CI tiap PR/rilis.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const FORBIDDEN_WORDS = join(ROOT, "docs/gate2/forbidden-words.txt");
const SCAN_DIRS = ["app", "components", "hooks", "lib", "modules", "supabase/migrations"];
const SCAN_EXT = /\.(ts|tsx|sql|json)$/;

/** Regex banned-field — disalin dari docs/gate2/banned-fields.md §3.3/§3.3b. */
const BANNED_FIELD_PATTERNS = [
  String.raw`political[_-]?preference|preferensi[_-]?politik`,
  String.raw`support[_-]?score|skor[_-]?dukungan`,
  String.raw`support[_-]?level|level[_-]?dukungan|tingkat[_-]?dukungan`,
  String.raw`voting[_-]?intention|vote[_-]?intention|intensi[_-]?memilih`,
  String.raw`political[_-]?leaning|kecenderungan[_-]?politik|leaning[_-]?politik`,
  String.raw`persuasion[_-]?score|skor[_-]?persuasi|persuadability`,
  String.raw`psychographic|psikografis`,
  String.raw`segment[_-]?politik|political[_-]?segment|campaign[_-]?segment|segmen[_-]?kampanye`,
  String.raw`political[_-]?opinion|opini[_-]?politik`,
  String.raw`turnout[_-]?likelihood|likely[_-]?voter|peluang[_-]?memilih`,
  String.raw`is[_-]?supporter|status[_-]?pendukung|support[_-]?status`,
  String.raw`vote[_-]?choice|chosen[_-]?candidate|pilihan[_-]?pemilih`,
  String.raw`voter[_-]?id|voter[_-]?status|voter[_-]?list|daftar[_-]?pemilih`,
  String.raw`\bnik\b|no[_-]?ktp|ktp[_-]?number`,
  String.raw`kk[_-]?number|no[_-]?kk`,
  String.raw`\bdpt\b|tps[_-]?id`,
  String.raw`religion|\bagama\b|ethnicity|\betnis\b|\bsuku\b`,
  String.raw`health[_-]?status|riwayat[_-]?kesehatan`,
  String.raw`sexual[_-]?orientation`,
  String.raw`"support_score"|"political_preference"|"voting_intention"`,
  String.raw`custom_fields.*support|metadata.*political`,
];
const BANNED_FIELD_REGEXES = BANNED_FIELD_PATTERNS.map((p) => new RegExp(p, "i"));

/**
 * Baca forbidden-words.txt: kelompokkan pola per kategori dari judul seksi
 * (`# --- A. ... (HARD) ---`). Baris `#` lain = komentar, dilewati.
 */
function parseForbiddenWords() {
  const lines = readFileSync(FORBIDDEN_WORDS, "utf8").split("\n");
  const groups = { HARD: [], REVIEW: [], CONTEXT: [] };
  let current = null;
  for (const raw of lines) {
    const line = raw.trim();
    const header = line.match(/^#\s*---.*\b(HARD|REVIEW|CONTEXT)\b/);
    if (header) {
      current = header[1];
      continue;
    }
    if (!line || line.startsWith("#")) continue;
    if (current && groups[current]) groups[current].push(line);
  }
  return groups;
}

/**
 * Hapus komentar dari isi file, dengan jumlah baris dipertahankan (karakter
 * komentar diganti spasi, newline dipertahankan) supaya nomor baris laporan
 * tetap cocok dengan file asli. Quote-aware sederhana: `//`/`--` di dalam
 * string tidak dianggap komentar. Regex literal (`/.../`) tidak ditangani —
 * batasan yang didokumentasikan; pola yang dicari bukan pola regex.
 */
function stripComments(text, ext) {
  const out = text.split("");
  const isSql = ext === ".sql";
  let i = 0;
  let quote = null; // "'", '"', atau "`" (hanya .ts/.tsx)
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1] ?? "";
    if (quote) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (!isSql && (ch === "'" || ch === '"' || ch === "`")) {
      quote = ch;
      i += 1;
      continue;
    }
    if (isSql && ch === "'") {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      // Komentar blok: ganti isi dengan spasi, pertahankan newline.
      let j = i;
      while (j < text.length && !(text[j] === "*" && text[j + 1] === "/")) {
        if (text[j] !== "\n") out[j] = " ";
        j += 1;
      }
      if (j < text.length) {
        out[j] = " ";
        out[j + 1] = " ";
        j += 2;
      }
      i = j;
      continue;
    }
    if (!isSql && ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") {
        out[i] = " ";
        i += 1;
      }
      continue;
    }
    if (isSql && ch === "-" && next === "-") {
      while (i < text.length && text[i] !== "\n") {
        out[i] = " ";
        i += 1;
      }
      continue;
    }
    i += 1;
  }
  return out.join("");
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walk(p));
    else if (SCAN_EXT.test(entry) && entry !== "package-lock.json") out.push(p);
  }
  return out;
}

const { HARD, REVIEW, CONTEXT } = parseForbiddenWords();
const hardWords = [...HARD, ...CONTEXT];
const errors = [];
const warnings = [];

for (const dir of SCAN_DIRS) {
  for (const file of walk(join(ROOT, dir))) {
    const rel = relative(ROOT, file).replaceAll("\\", "/");
    const ext = file.endsWith(".sql") ? ".sql" : file.endsWith(".json") ? ".json" : ".ts";
    const raw = readFileSync(file, "utf8");
    const stripped = ext === ".json" ? raw : stripComments(raw, ext);
    const rawLines = raw.split("\n");
    const strippedLines = stripped.split("\n");
    strippedLines.forEach((line, idx) => {
      const lower = line.toLowerCase();
      for (const word of hardWords) {
        if (lower.includes(word.toLowerCase())) {
          errors.push(`${rel}:${idx + 1}: kata HARD/CONTEXT "${word}" — ${line.trim()}`);
        }
      }
      for (const re of BANNED_FIELD_REGEXES) {
        if (re.test(line)) {
          errors.push(`${rel}:${idx + 1}: banned-field /${re.source}/ — ${line.trim()}`);
        }
      }
      for (const word of REVIEW) {
        if (lower.includes(word.toLowerCase())) {
          warnings.push(`${rel}:${idx + 1}: kata REVIEW "${word}" — ${line.trim()}`);
        }
      }
    });
    // Hit yang hanya ada di komentar: peringatan (F-10), bukan error.
    // Berlaku untuk kata HARD/CONTEXT maupun REVIEW (mis. "checkout").
    rawLines.forEach((line, idx) => {
      if (line === strippedLines[idx]) return;
      const lower = line.toLowerCase();
      for (const word of [...hardWords, ...REVIEW]) {
        if (
          lower.includes(word.toLowerCase()) &&
          !strippedLines[idx].toLowerCase().includes(word.toLowerCase())
        ) {
          warnings.push(`${rel}:${idx + 1}: kata "${word}" hanya di komentar — ${line.trim()}`);
        }
      }
    });
  }
}

for (const w of warnings) console.log(`PERINGATAN: ${w}`);
if (errors.length > 0) {
  for (const e of errors) console.error(`GALAT: ${e}`);
  console.error(
    `\ncheck-forbidden-words GAGAL: ${errors.length} hit HARD/CONTEXT/banned-field di luar komentar.`,
  );
  process.exit(1);
}
console.log(
  `check-forbidden-words OK: 0 hit HARD/CONTEXT/banned-field di luar komentar` +
    (warnings.length > 0 ? ` (${warnings.length} peringatan ditinjau di atas).` : "."),
);
