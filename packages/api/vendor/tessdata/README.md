# Tesseract models for the built-in engine (T-117c, D-438)

`eng.traineddata` (English) and `spa.traineddata` (Spanish) from
[tesseract-ocr/tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast)
(Apache-2.0, `LICENSE` here), the fast integer models. They are used only
where the server has no `tesseract` command (shared hosting): the background
job's OCR pass runs `tesseract.js-core` (Apache-2.0) in a worker thread and
gives it these files from this folder. Oculus never downloads a model.

Each file's SHA-256 is in `VENDORED.json`, checked by `npm run licenses`.
To add a language, put its `tessdata_fast` file here, list it in
`VENDORED.json`, and record the decision; each model adds a few megabytes to
every release.
