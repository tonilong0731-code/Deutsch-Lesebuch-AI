# Third-party content attribution

## Klexikon articles

`klexikonArticles.json` contains excerpts from **Klexikon** (https://klexikon.zum.de), a German children's encyclopedia.

- License: **CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/)
- Each article record includes `attribution`, `license`, and `source_url`.
- The app displays attribution and license in the reader when a Klexikon article is opened.
- If you modify or redistribute these texts, keep the attribution and share adapted content under the same license.

The bundled excerpts were extracted from the Klexikon MediaWiki API by the project's author / the upstream Klexikon dataset (https://huggingface.co/datasets/dennlinger/klexikon) and lightly cleaned (removed wiki navigation lines).

## Verb + preposition lexicon

`verbPrepositions.js` is a curated A1–B2 subset of the verb + fixed-preposition table published in:

- **German Tutor — Grammar Correction & Conversation** (kessenma/gemma4-german-tutor-data)
- URL: https://huggingface.co/datasets/kessenma/gemma4-german-tutor-data
- License: **CC BY 4.0**

The upstream data also attributes Tatoeba (CC-BY 2.0 FR) for seed sentences and German Wiktionary (CC-BY-SA 3.0 / GFDL) for verb lists; those source datasets are not bundled here.

## Human pronunciation audio (dynamic, not bundled)

The app looks up German word pronunciations on demand from:

- **German Wiktionary** (https://de.wiktionary.org) — pronunciation templates on word pages.
- **Wikimedia Commons** (https://commons.wikimedia.org) — speaker recordings and their license/author metadata.

Audio files are not redistributed in this repository. Self-use mode streams MP3 (or original) files from Wikimedia at runtime and caches lookup metadata in SQLite (`pronunciation_cache`). Public mode additionally downloads the requested audio into a local runtime cache (`data-public/audio-cache/`, ignored by Git) and serves it through the app to avoid depending on Wikimedia being reachable from the visitor's network. In both modes the word card shows the recording author, license, and link to the file page. Licenses vary per file (commonly CC BY-SA 3.0 / 4.0); always keep the displayed attribution and source link, and respect the file's license when caching or redistributing audio.

## Prompt / methodology references (links only, no code copied)

- **Alif** — Arabic reading trainer using FSRS + LLM-generated materials; used as inspiration for diversity checks and generation validation (no license declared upstream, no code copied): https://github.com/houshuang/alif
- **Primer** — MediaWiki/Klexikon ingestion reference for license/attribution metadata (AGPL-3.0 code; not copied): https://github.com/hherb/primer/blob/main/data/ingest/README.md
- **Goethe-Institut** practice materials — used only as structural inspiration for task types and topic domains; no official exam texts are bundled.
- **Tatoeba** — CC-BY 2.0 FR; used as an evaluation/reference source only (no bulk content bundled).
