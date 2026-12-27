const API = "https://fahem-api.mohaedgom3a09p.workers.dev";
const PDF_CDN = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.min.mjs";
const PDF_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.worker.min.mjs";

const state = {
  text: "",
  fileName: "",
  explanation: "",
  questions: [],
  result: null,
};

const byId = (id) => document.getElementById(id);
let toastTimer = null;

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function toast(message, ms) {
  const node = byId("toast");
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("show"), ms || 3000);
}

function setStatus(text, mode) {
  const node = byId("status");
  node.textContent = text;
  node.className = `status ${mode || ""}`;
}

function setStep(active) {
  for (const index of [1, 2, 3]) {
    byId(`step${index}`).classList.toggle("active", index === active);
    byId(`step${index}`).classList.toggle("done", index < active);
  }
}

function markdown(text) {
  const lines = escapeHtml(text).split("\n");
  const out = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      closeList();
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      closeList();
      const level = Math.min(4, heading[1].length + 2);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    if (bullet) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      out.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  return out.join("");
}

function inline(text) {
  return text
    .replace(/([A-Za-z][A-Za-z0-9+/#._-]*)/g, "<bdi>$1</bdi>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.+?)`/g, "<code>$1</code>")
    .replace(/^\s*---+\s*$/, "");
}

function updateChars() {
  const length = byId("text").value.trim().length;
  byId("chars").textContent = `${length} حرف`;
  byId("explain").disabled = length < 40;
}

async function readPdf(file) {
  const pdfjs = await import(PDF_CDN);
  pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER;
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: buffer }).promise;
  const pages = [];
  for (let page = 1; page <= pdf.numPages; page += 1) {
    const content = await pdf.getPage(page);
    const textContent = await content.getTextContent();
    const line = textContent.items.map((item) => item.str).join(" ");
    pages.push(line);
  }
  return pages
    .join("\n\n")
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "");
}

async function handleFile(file) {
  if (!file) return;
  setStatus("بيقرا الملف", "");
  try {
    const text = file.name.toLowerCase().endsWith(".pdf") ? await readPdf(file) : await file.text();
    state.fileName = file.name;
    byId("text").value = text;
    byId("fileName").textContent = `${file.name}: ${text.trim().length} حرف اتقروا`;
    updateChars();
    setStatus("الملف جاهز", "done");
  } catch (error) {
    setStatus("مشكلة في الملف", "");
    toast("مش عارف أقرا الملف ده، جرّب PDF نصي أو الصق النص");
  }
}

async function post(path, body) {
  const response = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "حصلت مشكلة، جرّب تاني");
  return data;
}

async function explain() {
  const text = byId("text").value.trim();
  if (text.length < 40) {
    toast("النص قصير جدًا");
    return;
  }
  state.text = text;
  byId("explain").disabled = true;
  byId("explain").textContent = "بيفكر...";
  setStatus("بيشرح", "");
  try {
    const data = await post("/api/explain", { text });
    state.explanation = data.explanation;
    byId("explainBody").innerHTML = markdown(data.explanation);
    byId("explainModel").textContent = data.model || "";
    byId("explainView").hidden = false;
    byId("step2").disabled = false;
    setStep(1);
    setStatus("الشرح جاهز", "done");
    byId("explainView").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    toast(error.message, 4000);
    setStatus("جرّب تاني", "");
  } finally {
    byId("explain").disabled = false;
    byId("explain").textContent = "اشرحلي المحاضرة";
  }
}

function renderQuestions(questions) {
  state.questions = questions;
  byId("questionForm").innerHTML = questions
    .map((question, index) => {
      if (question.type === "mcq" && Array.isArray(question.options)) {
        return `
        <div class="question" data-id="${question.id}">
          <p class="q"><b>${index + 1}.</b> ${escapeHtml(question.question)}</p>
          <div class="options">
            ${question.options
              .map(
                (option, optionIndex) => `
              <label class="option">
                <input type="radio" name="q${question.id}" value="${escapeHtml(option)}">
                <span>${escapeHtml(option)}</span>
              </label>`
              )
              .join("")}
          </div>
        </div>`;
      }
      return `
      <div class="question" data-id="${question.id}">
        <p class="q"><b>${index + 1}.</b> ${escapeHtml(question.question)}</p>
        <textarea class="short" rows="3" placeholder="اكتب إجابتك"></textarea>
      </div>`;
    })
    .join("");
  byId("questionsView").hidden = false;
  byId("step3").disabled = false;
  setStep(2);
  byId("questionsView").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function makeQuestions() {
  byId("makeQuestions").disabled = true;
  byId("makeQuestions").textContent = "بيجهز الأسئلة...";
  setStatus("بيجهز أسئلة", "");
  try {
    const data = await post("/api/questions", { text: state.text, count: 8 });
    if (!Array.isArray(data.questions) || data.questions.length === 0) throw new Error("مفيش أسئلة رجعت، جرّب تاني");
    byId("questionModel").textContent = data.model || "";
    renderQuestions(data.questions);
    setStatus("الأسئلة جاهزة", "done");
  } catch (error) {
    toast(error.message, 4000);
    setStatus("جرّب تاني", "");
  } finally {
    byId("makeQuestions").disabled = false;
    byId("makeQuestions").textContent = "هات أسئلة على الكلام ده";
  }
}

function collectAnswers() {
  return state.questions.map((question) => {
    const block = document.querySelector(`.question[data-id="${question.id}"]`);
    if (question.type === "mcq") {
      const picked = block ? block.querySelector("input[type=radio]:checked") : null;
      return { id: question.id, answer: picked ? picked.value : "" };
    }
    const area = block ? block.querySelector("textarea") : null;
    return { id: question.id, answer: area ? area.value.trim() : "" };
  });
}

async function grade() {
  const answers = collectAnswers();
  const empty = answers.filter((entry) => !entry.answer).length;
  if (empty === answers.length) {
    toast("جاوب على سؤال واحد على الأقل");
    return;
  }
  byId("grade").disabled = true;
  byId("grade").textContent = "بيصحح...";
  setStatus("بيصحح", "");
  try {
    const data = await post("/api/grade", { text: state.text, questions: state.questions, answers });
    state.result = data;
    renderResult(data, answers);
    setStep(3);
    setStatus("التصحيح جاهز", "done");
    byId("resultView").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    toast(error.message, 4000);
    setStatus("جرّب تاني", "");
  } finally {
    byId("grade").disabled = false;
    byId("grade").textContent = "صحّح إجاباتي";
  }
}

function renderResult(data, answers) {
  const score = Math.max(0, Math.min(100, Number(data.score) || 0));
  const tone = score >= 80 ? "good" : score >= 50 ? "warn" : "bad";
  byId("score").innerHTML = `<b class="${tone}">${score}%</b><span>${score >= 80 ? "ممتاز، فهمت المحاضرة" : score >= 50 ? "نص الطريق، راجع اللي تحت" : "محتاج ترجع للمحاضرة تاني"}</span>`;
  byId("resultModel").textContent = data.model || "";

  const byIdMap = new Map((data.results || []).map((entry) => [String(entry.id), entry]));
  byId("results").innerHTML = state.questions
    .map((question, index) => {
      const entry = byIdMap.get(String(question.id)) || {};
      const verdict = String(entry.verdict || "");
      const good = /صح|صحيح|correct/i.test(verdict);
      const answer = answers.find((item) => String(item.id) === String(question.id));
      return `
      <div class="grade ${good ? "good" : "bad"}">
        <div class="grade-head">
          <span><b>${index + 1}.</b> ${escapeHtml(question.question)}</span>
          <span class="badge">${escapeHtml(verdict || "بدون تصحيح")}${entry.score !== undefined ? ` · ${entry.score}/10` : ""}</span>
        </div>
        <p class="yours">إجابتك: ${escapeHtml(answer ? answer.answer : "مفيش")}</p>
        ${entry.feedback ? `<p class="why">${escapeHtml(entry.feedback)}</p>` : ""}
        ${!good && question.answer ? `<p class="model">الإجابة الصح: ${escapeHtml(question.answer)}</p>` : ""}
      </div>`;
    })
    .join("");

  const review = Array.isArray(data.review) ? data.review : [];
  byId("review").innerHTML = review.length
    ? review.map((item) => `<div class="review-item">${escapeHtml(item)}</div>`).join("")
    : `<div class="review-item">مفيش نقاط محددة، كرر المحاولة لو حابب.</div>`;
  byId("resultView").hidden = false;
}

function reset() {
  state.text = "";
  state.questions = [];
  state.result = null;
  byId("text").value = "";
  byId("explainBody").innerHTML = "";
  byId("questionForm").innerHTML = "";
  byId("results").innerHTML = "";
  byId("review").innerHTML = "";
  byId("explainView").hidden = true;
  byId("questionsView").hidden = true;
  byId("resultView").hidden = true;
  byId("step2").disabled = true;
  byId("step3").disabled = true;
  byId("fileName").textContent = "الملف بيتقرأ جوه المتصفح، وبس النص هو اللي بيتبعت للشرح.";
  setStep(1);
  setStatus("جاهز", "");
  updateChars();
  byId("source").scrollIntoView({ behavior: "smooth", block: "start" });
}

const DEMO_TEXT = `الشبكات المحلية هي مجموعة من الأجهزة المتصلة في مساحة محدودة مثل مبنى أو كلية. كل جهاز له عنوان IP خاص به، والعنوان ينقسم إلى جزء للشبكة وجزء للجهاز. القناع Subnet Mask بيحدد عدد الأجهزة اللي ممكن تكون في نفس الشبكة، وبيتحسب بالطريقة اللي بتحدد كام جهاز يقدر يستخدم الشبكة وكام واحد محجوز لعنوان الشبكة والبث. البروتوكول هو القواعد اللي بتنظم تبادل البيانات بين الأجهزة، ومن أشهرها TCP/IP. بروتوكول TCP بيضمن إن البيانات توصل كاملة وبالترتيب، ولو حصل فقد في حزمة بيرسلها تاني، لكن UDP مش بيضمن الترتيب ولا الوصول وبيستخدم في الفيديو والألعاب لأنه أسرع. في شبكة الكلية بنستخدم Switch بيوصل الأجهزة ببعض جوه الشبكة المحلية وبيشتغل بعنوان MAC، وRouter بيوصل شبكة الكلية بالإنترنت وبيشتغل بعنوان IP.`;

function wire() {
  byId("pick").addEventListener("click", () => byId("file").click());
  byId("file").addEventListener("change", (event) => handleFile(event.target.files[0]));
  byId("text").addEventListener("input", updateChars);
  byId("explain").addEventListener("click", explain);
  byId("makeQuestions").addEventListener("click", makeQuestions);
  byId("grade").addEventListener("click", grade);
  byId("restart").addEventListener("click", reset);
  byId("print").addEventListener("click", () => window.print());
  byId("demo").addEventListener("click", () => {
    byId("text").value = DEMO_TEXT;
    byId("fileName").textContent = "محاضرة تجريبية عن الشبكات المحلية";
    updateChars();
    setStatus("المحاضرة جاهزة", "done");
  });

  const drop = byId("drop");
  for (const event of ["dragover", "dragenter"]) {
    drop.addEventListener(event, (e) => {
      e.preventDefault();
      drop.classList.add("hot");
    });
  }
  for (const event of ["dragleave", "drop"]) {
    drop.addEventListener(event, (e) => {
      e.preventDefault();
      drop.classList.remove("hot");
    });
  }
  drop.addEventListener("drop", (event) => {
    const file = event.dataTransfer && event.dataTransfer.files[0];
    if (file) handleFile(file);
  });
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("./sw.js", { scope: "./" });
  } catch (error) {
    toast("بيشتغل عادي، بس مش هيتحفظ للاستخدام أوفلاين");
  }
}

function boot() {
  wire();
  updateChars();
  registerServiceWorker();
}

boot();
