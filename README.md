# fahem

فاهم — ارفع محاضرة، يشرحهالك بالعربي البسيط، ويسألك ويصححلك.

Upload a lecture PDF. Get a plain Egyptian Arabic explanation of it, then questions on that same content, then a grade with what you missed. The PDF is parsed in your browser; only the text is sent.

**Live:** https://mohaedgom3a09p-art.github.io/fahem/

![The explanation of a real lecture PDF](screenshots/explain.png)

## The problem

Studying from a lecture PDF is passive. You read it, you feel like you understood it, and the exam shows you did not. Making your own questions takes longer than reading, and there is nobody to mark them.

fahem closes that loop in three steps: explain, test, mark.

## How it works

1. **Parse.** The PDF is read in the browser with pdf.js, page by page. The file never leaves the device; only the extracted text goes to the server.
2. **Explain.** The text goes to a small Cloudflare Worker, which calls Gemini with a prompt that pins it to the source: plain Egyptian Arabic, key ideas, a common confusion, an example, and an instruction to say when the text is missing something instead of inventing it.
3. **Questions.** A second call asks for a mix of multiple-choice and short-answer questions, as JSON, answerable only from the text.
4. **Grade.** A third call sends the questions, the model answers and the student's answers, and returns a verdict, a score out of 10 and one line of feedback per question, plus the three things to review.

![Grading, with what was missed](screenshots/grade.png)

The API key lives as a Worker secret. It is never in the page, never in this repo, and the browser never talks to Google directly.

### Model fallback

`gemini-3.8-flash`, then `gemini-3.6-flash`, then `gemini-3.5-flash-lite`. If a model answers 429, 500, 502 or 503, the Worker moves to the next one and the page shows which model answered. During the first live test the newest Flash was returning 503 under load and the request was served by the fallback, which is exactly the case this exists for.

## The Worker API

| Endpoint | Method | Body | Returns |
| --- | --- | --- | --- |
| `/api/health` | GET | none | `{"ok": true, "models": [...], "key": true}` |
| `/api/explain` | POST | `{"text": "..."}` | `{"explanation": "...", "model": "..."}` |
| `/api/questions` | POST | `{"text": "...", "count": 8}` | `{"questions": [...], "model": "..."}` |
| `/api/grade` | POST | `{"text": "...", "questions": [...], "answers": [...]}` | `{"results": [...], "score": 75, "review": [...], "model": "..."}` |
| `/api/polish` | POST | `{"summary": ["..."], "terms": ["..."]}` | `{"summary": "- ...\n- ...", "model": "..."}` |

`/api/polish` rewrites a summary that was already produced locally, for the lecture recorder at https://mohaedgom3a09p-art.github.io/mudhakkira/ . It exists so that project can offer a model-written version at the cost of one request instead of a whole session.

CORS is restricted to the Pages origin plus localhost. Requests are capped at 60,000 characters.

## Hosting

- **The page:** static, GitHub Pages, no build step.
- **The Worker:** Cloudflare Workers, one secret (`GEMINI_API_KEY`), no KV, no database, no other state. `npx wrangler deploy` from `worker/`.
- **The model:** Gemini free tier. No card, no billing account. Egypt is on Google's supported-region list.

Free-tier limits: roughly 5 requests a minute and 20 a day on Flash, 15 a minute and 500 a day on Flash-Lite, per project. One study session is three requests, so about six documents a day on Flash before the fallback takes over.

On the free tier Google's own pricing table says the data is used to improve their products. For coursework that is usually acceptable; it is stated here so it is a choice, not a surprise.

## Known limits

- **Scanned PDFs produce no text.** A photograph of a page needs OCR first; this reads the text layer only. baheth does the OCR, and wiring the two together is the obvious next step.
- **Long lectures are cut at 60,000 characters.** A 200-page book will not fit.
- **The grade is a language model's judgement**, not an answer key. It is good at "did this answer cover the idea" and can be generous with a vague answer that sounds right.
- **Arabic PDFs with broken text order** (some exported files put every letter in its own position) come out scrambled, and the explanation will be poor. The page shows the extracted text so you can see that before you blame the model.
- **Three requests per session** is what the free tier allows; the page does not batch or cache across sessions.

## Licence

MIT. See [LICENSE](LICENSE).
